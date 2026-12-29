"""Synthetic tests only. Never load a release or a holdout."""
import io
import itertools
import unittest

import numpy as np
import torch

from beauty.core import CLASSES,mask,truth
from beauty.cv import eligible
from beauty.net import Beauty
from beauty.phrases import grams as legacy_grams
from beauty_oof.audit_v1 import breakdown,paired
from beauty_oof.local import grams,safe_rules,shared_mask,candidates
from beauty_oof.net import PairBeauty,objective
from beauty_oof.evidence import measure


class OOFTests(unittest.TestCase):
    def test_optional_language(self):
        from beauty_oof.context import decisions
        for text,key in [("Không gây kích ứng","pos"),("gây kích ứng","neg")]:
            self.assertEqual(list(decisions(text,"skin")["reaction"]),[key])
        self.assertEqual(decisions("Chưa biết có kích ứng không","skin")["reaction"],{})
        self.assertEqual(set(decisions("Ban đầu thơm, về sau hắc","fragrance")["scent"]),{"pos","neg"})

    def test_conflict(self):
        from beauty_oof.conflicts import filter_row
        p = np.zeros(57,bool)
        p[3:5] = True
        b = np.array([(0,4),(5,8)])
        t = np.zeros((2,57))
        t[0,3] = .9
        t[1,4] = .8
        np.testing.assert_array_equal(filter_row("thơm hắc",p,b,t),p)
        t[0,4],t[1,4] = .7,.1
        self.assertFalse(filter_row("thơm hắc",p,b,t)[4])

    def test_legacy(self):
        rs = [dict(group=g,text="Rửa sạch") for g in ("skin","hair","body")]
        x = np.zeros((3,57))
        j = CLASSES.index(("clean","pos"))
        x[:,j] = .95
        np.testing.assert_array_equal(shared_mask(rs)[:,j],[False,True,False])
        np.testing.assert_array_equal(safe_rules(rs,x)[:,j],x[:,j])
        r = [dict(text="Kiềm dầu tốt",group="skin")]
        self.assertEqual(safe_rules(r,x[:1])[0,CLASSES.index(("effect","pos"))],0)
        self.assertFalse(safe_rules(rs,x)[~mask(rs)].any())

    def test_phrases(self):
        self.assertIn("không thơm",legacy_grams("không. Thơm"))
        for sep in (". ",", "," nhưng ","\n"," tuy nhiên "):
            self.assertNotIn("không thơm",grams("không"+sep+"Thơm"))
        self.assertIn("không gây kích ứng",grams("Không gây kích ứng"))
        self.assertNotIn("kỹ vòi",grams("Shop bọc kỹ nhưng vòi bơm bị kẹt"))
        self.assertIn("màu đỏ đất đẹp",grams("Màu đỏ đất đẹp"))

    def test_accounting(self):
        for sides in itertools.product((0,1),repeat=6):
            y,p = np.array(sides,bool).reshape(2,1,1,3)
            s = breakdown(y,p)
            self.assertEqual(s["fp"]+s["fn"],sum(a!=b for a,b in zip(sides[:3],sides[3:])))
        self.assertEqual(paired(y,p,p,[dict(family="a")])["ci95_pp"],[0,0])

    def test_extra(self):
        rs = [dict(family=f) for f in ("A","B","C","A","B","C")]
        keep = eligible(rs,eligible(rs,np.arange(3,6),[0]),[1])
        np.testing.assert_array_equal(keep,[5])

    def test_mixed_and_offsets(self):
        text = "Ban đầu thơm, về sau hắc"
        b = np.array([(0,3),(4,7),(8,12),(8,12),(12,13),(14,16),(17,20),(21,24)])
        tok = np.zeros((len(b),57))
        pos,neg = [CLASSES.index(("scent",s)) for s in ("pos","neg")]
        tok[2:4,pos] = .9
        tok[-1,neg] = .8
        _,spans = candidates(text,b,tok)
        self.assertEqual(spans,{pos:[(8,12)],neg:[(21,24)]})
        rows = [dict(text=text,tags=[dict(aspect="scent",sent=s,start=a,end=e)
                                      for s,a,e in (("pos",8,12),("neg",21,24))])]
        y = truth(rows)
        p = y.copy()
        p[0,neg] = False
        v = measure(rows,y,p,{0:spans})
        self.assertEqual(v["conditional"]["char_f1"],1.)
        self.assertAlmostEqual(v["end_to_end"]["exact_f1"],2/3)
        rows[0]["tags"].append(dict(aspect="scent",sent="pos",start=8,end=13))
        self.assertAlmostEqual(measure(rows,y,y,{0:spans})["candidate_span_recall"],2/3)

    def test_queries(self):
        torch.manual_seed(1)
        h = torch.randn(2,5,768)
        valid = torch.tensor([[1,1,1,0,0],[1,1,1,1,1]],dtype=torch.bool)
        g = torch.tensor([0,1])
        self.assertEqual(Beauty().eval()(h,valid,g)[3].size(-1),19)
        for mode in ("union","pair"):
            model = PairBeauty(mode).eval()
            out = model(h,valid,g)
            att = out[3]
            self.assertEqual(att.shape,(2,5,57))
            torch.testing.assert_close(att.sum(1),torch.ones(2,57))
            self.assertFalse(att[~valid].any())
            stream = io.BytesIO()
            torch.save(model.state_dict(),stream)
            stream.seek(0)
            other = PairBeauty(mode).eval()
            other.load_state_dict(torch.load(stream,weights_only=True))
            torch.testing.assert_close(out[0],other(h,valid,g)[0],rtol=0,atol=0)

    def test_pair_alignment(self):
        h = torch.randn(1,2,768)
        g = torch.tensor([0])
        valid = torch.ones(1,2,dtype=torch.bool)
        ev = torch.zeros(1,2,57,dtype=torch.bool)
        ev[0,0,0] = ev[0,1,1] = True
        batch = (h,valid,g,ev,ev.any(1).float(),torch.ones(1,57,dtype=torch.bool),g)
        for mode in ("union","pair"):
            model = PairBeauty(mode).eval()
            out = list(model(h,valid,g))
            out[3] = torch.full_like(out[3],.5)
            out[3][0,:,0] = torch.tensor([.9,.1])
            out[3][0,:,1] = torch.tensor([.1,.9])
            good = objective(model,out,batch)
            out[3] = out[3].flip(1)
            bad = objective(model,out,batch)
            if mode=="pair":
                self.assertLess(good,bad)
            else:
                torch.testing.assert_close(good,bad)
            ev_copy = torch.zeros_like(ev)
            self.assertTrue(torch.isfinite(objective(model,out,(*batch[:3],ev_copy,*batch[4:]))))


if __name__=="__main__":
    unittest.main()
