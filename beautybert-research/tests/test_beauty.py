import tempfile
import unittest
from pathlib import Path
import numpy as np
import torch
from sklearn.metrics import f1_score
from beauty.core import CLASSES,ASPECTS,DATA,OUT,base,load,read,sha,mask,truth,metrics,folds,subset
from beauty.data import validate,apply,scope,source
from beauty.cv import eligible,tune
from beauty.net import Beauty,Bank,predict,DEVICE
from beauty.report import interval
from beauty.final import choose
from beauty.infer import explain_row,infer,conflicts
from evaluation.context import offsets


class PipelineTests(unittest.TestCase):
    def test_unicode_and_mixed(self):
        r={"text":"🥰 thơm, cuối ngày hắc","group":"fragrance","id":"sample"}
        v=apply(r,"s+0:thơm s-1:hắc")
        y=truth([v])
        self.assertEqual(y.sum(),2)
        self.assertEqual(len(CLASSES),57)
        self.assertEqual(len(ASPECTS),19)
        valid=mask([r])[0]
        self.assertFalse(valid[CLASSES.index(("absorb","pos"))])
        self.assertTrue(valid[CLASSES.index(("projection","neu"))])
        b=np.array(list(offsets(r["text"],"🥰 thơm , cuối_ngày hắc")))
        score=np.zeros((len(b),57))
        score[1,CLASSES.index(("scent","pos"))]=1
        score[-1,CLASSES.index(("scent","neg"))]=1
        result=explain_row(r["text"],y[0],y[0].astype(float),score,b)
        self.assertEqual([item["evidence"] for item in result],["thơm","hắc"])
        self.assertEqual(conflicts(result),[])
        self.assertEqual(conflicts(result+[dict(result[0],sentiment="neg")]),["scent"])
        for t in result:
            self.assertEqual(t["evidence"],r["text"][t["start"]:t["end"]])

    def test_metrics(self):
        gen=np.random.default_rng(137)
        a,b=gen.random((2,40,57))>.92
        m=metrics(a,b)
        self.assertAlmostEqual(m["micro"],f1_score(a,b,average="micro"))
        self.assertAlmostEqual(m["macro_sent"],f1_score(a.reshape(-1,3),b.reshape(-1,3),average="macro"))
        self.assertAlmostEqual(m["macro_aspect"],f1_score(a.reshape(40,19,3).any(2),b.reshape(40,19,3).any(2),average="macro"))
        self.assertTrue(np.all(tune(a,b.astype(float),"pair")>0))
        self.assertEqual(interval([dict(family=i//3) for i in range(40)],a,a),[1.,1.])
        self.assertEqual(choose({"a":dict(micro=.87,neg=.5,neu=.4,size=1),
                                 "b":dict(micro=.866,neg=.51,neu=.45,size=2),
                                 "c":dict(micro=.86,neg=.8,neu=.9,size=1)}),"b")

    def test_replay(self):
        rs=[dict(group=g,text="thơm") for g in ("hair","skin","makeup","fragrance","body")]
        bank=Bank(rs,[(np.array([[0,4]]),np.ones((1,3,768))) for _ in rs])
        a=Beauty().to(DEVICE)
        first=predict(a,bank,np.arange(5))
        self.assertFalse(first[~mask(rs)].any())
        with tempfile.TemporaryDirectory() as td:
            f=Path(td)/"check.pt"
            torch.save(a.state_dict(),f)
            b=Beauty().to(DEVICE)
            b.load_state_dict(torch.load(f,weights_only=True,map_location=DEVICE))
            np.testing.assert_array_equal(first,predict(b,bank,np.arange(5)))

    @unittest.skipUnless((DATA/"train3.jsonl").exists(),"private release")
    def test_private(self):
        for k,h in read(DATA/"lock.json").items():
            self.assertEqual(sha(DATA/(k+".jsonl")),h)
        train,dev,expanded=base(),load("dev"),load("train3")
        self.assertEqual((len(train),len(dev),len(expanded)),(3498,494,4088))
        self.assertEqual(expanded[:len(train)],train)
        self.assertEqual(len(load("blind")),399)
        self.assertEqual(len(load("overlay")),760)
        self.assertEqual(scope()["skin"],{"clean","oil_control","uv","finish"})
        self.assertEqual(sum(a!=b for a,b in zip(train,load("normalized"))),8)
        self.assertEqual(len(set(r["id"] for r in expanded+dev)),len(expanded+dev))
        self.assertTrue(all(r["split"]=="train" for r in expanded))
        self.assertTrue(all(r["split"]=="dev" for r in dev))
        self.assertFalse({r["family"] for r in expanded}&{r["family"] for r in dev})
        for r in expanded+dev:
            validate(r)
        for i in range(1,4):
            wave=load(f"wave{i}")
            self.assertLessEqual(len(wave),200)
            self.assertFalse(any(r["group"]=="makeup" for r in wave))
            self.assertEqual([r["id"] for r in wave],[r["id"] for r in load(f"wave{i}_queue")])
        extra=np.arange(len(train),len(expanded))
        for seed in (42,137):
            used=[]
            for t,v in folds(train,seed):
                used.extend(v)
                add=eligible(expanded,extra,v)
                learn=subset(expanded,np.r_[t,add])
                self.assertFalse({r["family"] for r in learn}&{train[i]["family"] for i in v})
                for a,b in folds(subset(train,t),61):
                    ids=np.r_[t[a],eligible(expanded,add,t[b])]
                    self.assertFalse({expanded[i]["family"] for i in ids}&{train[i]["family"] for i in t[b]})
            self.assertEqual(sorted(used),list(range(len(train))))

    @unittest.skipUnless((OUT/"selected.json").exists(),"trained bundle")
    def test_locked(self):
        selected=read(OUT/"selected.json")
        self.assertLessEqual(len(selected["results"]),3)
        folder=OUT/selected["winner"]
        cfg=read(folder/"config.json")
        self.assertEqual(sha(folder/"config.json"),selected["results"][folder.name]["config_sha"])
        for name,digest in cfg["sha256"].items():
            self.assertEqual(sha(folder/name),digest)
        raw=[dict(group="skin",text="🥰 Kem thấm nhanh, thơm nhưng gây kích ứng")]
        pred,proba,ex=infer(folder,raw)
        after=infer(folder,raw)
        np.testing.assert_array_equal(pred,after[0])
        np.testing.assert_allclose(proba,after[1],atol=1e-6)
        self.assertEqual(ex,after[2])
        self.assertFalse(pred[~mask(raw)].any())
