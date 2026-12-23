"""Train-only verifier regression tests."""
import unittest
from unittest.mock import Mock
import numpy as np

from beauty.core import CLASSES
from beauty_oof.evidence import overlap
from beauty_span import verifier as v
from beauty_span.train import check


class SpanTests(unittest.TestCase):
    def setUp(self):
        self.rs = [dict(group="skin",text="Thơm nhưng hắc",tags=[
            dict(aspect="scent",sent="pos",start=0,end=4),
            dict(aspect="scent",sent="neg",start=11,end=14)]),
            dict(group="skin",text="Không gây kích ứng",tags=[
                dict(aspect="reaction",sent="pos",start=0,end=18)])]
        self.x = np.ones((2,57,37),dtype="f")
        self.ab = np.zeros((2,57,2,2),int)
        self.ab[0,3:5] = [(0,4),(11,14)]
        self.ab[1,12:14,0] = (6,18)

    def test_wrong_sentiment_and_region(self):
        ix,_ = v.proposals(self.rs,self.x,self.ab)
        target,aligned = v.supervised(self.rs,[0],ix)
        self.assertEqual(list(target),[1,0,0,1,-1,-1])
        self.assertEqual(aligned,{0:(0,4),3:(11,14)})
        self.assertGreater(overlap((0,18),(6,18)),.35)

    def test_no_label_feature(self):
        raw = [dict(group=r["group"],text=r["text"]) for r in self.rs]
        ix,f = v.proposals(raw,self.x,self.ab)
        iy,g = v.proposals(self.rs,self.x,self.ab)
        np.testing.assert_array_equal(ix,iy)
        self.assertEqual((f!=g).nnz,0)
        bad = [self.rs[0],{}]
        self.assertEqual(list(v.supervised(bad,[0],ix)[0]),[1,0,0,1,-1,-1])

    def test_invalid_category(self):
        self.ab[0,CLASSES.index(("color","pos")),0] = (0,4)
        ix,_ = v.proposals(self.rs,self.x,self.ab)
        self.assertEqual(len(ix),6)

    def test_pick_second_and_zero(self):
        ix,f = v.proposals(self.rs,self.x,self.ab)
        m = Mock()
        m.predict_proba.return_value = np.array([[.1,.9],[.95,.05],[.8,.2],[.2,.8]])
        p,chosen = v.rank(m,f,ix,[0],2)
        self.assertEqual(chosen,{(0,3):0,(0,4):3})
        self.assertFalse(p[1].any())
        p,chosen = v.rank(m,f,ix,[],2)
        self.assertEqual(chosen,{})
        self.assertFalse(p.any())

    def test_edge_boundaries(self):
        self.assertEqual(self.rs[1]["text"][6:18],"gây kích ứng")
        e = list(v.edge_options(self.rs[1]["text"],6,18,"reaction","pos"))
        self.assertIn(0,[z[1] for z in e if z[0]==0])
        e = list(v.edge_options(self.rs[0]["text"],11,14,"scent","neg"))
        self.assertNotIn(0,[z[1] for z in e if z[0]==0])

    def test_empty_mask(self):
        ix,f = v.proposals(self.rs,self.x,self.ab)
        targets,_ = v.supervised(self.rs,[0],ix)
        with self.assertRaises(ValueError):
            v.fit(f,targets,ix,[0,1])

    def test_family_leak(self):
        with self.assertRaises(ValueError):
            check([dict(family=k) for k in "ABB"],
                  (42,0,"out",np.array([0]),np.array([1]),np.array([2])))

    def test_learned_edges(self):
        ix,f = v.proposals(self.rs,self.x,self.ab)
        target,aligned = v.supervised(self.rs,[0,1],ix)
        model = v.fit(f,target,ix,[0,1])
        p,chosen = v.rank(model,f,ix,[0,1],2)
        edge = v.fit_edges(self.rs,ix,aligned)
        loc = v.refine(edge,self.rs,ix,chosen)
        self.assertGreater(p[1,12],p[1,13])
        for (i,j),(a,b) in loc.items():
            self.assertTrue(0<=a<b<=len(self.rs[i]["text"]))


if __name__=="__main__":
    unittest.main()
