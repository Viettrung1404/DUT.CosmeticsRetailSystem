import re
from collections import Counter
import numpy as np
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion
from sklearn.preprocessing import normalize
from beauty.data import TAX, DATA, pairs, read, sha, load

GROUPS=("skin","hair","makeup","body","fragrance")
ASPECTS=list(dict.fromkeys(TAX["common"]+sum([TAX[g] for g in GROUPS],[])))
SENTS=("pos","neg","neu")
CLASSES=[(a,s) for a in ASPECTS for s in SENTS]
OUT=DATA.parents[1]/"experiments/beauty-v1"
OUT.mkdir(exist_ok=True,parents=True)


def base():
    assert sha(DATA/"base.jsonl")==read(DATA/"lock.json")["base"]
    return load("base")


def mask(rs):
    return np.array([[a in TAX["common"]+TAX[r["group"]] for a,s in CLASSES] for r in rs])


def truth(rs):
    return np.array([[c in tags for c in CLASSES] for tags in map(pairs,rs)])


def folds(rs,seed,n=3):
    families=np.array([r["family"] for r in rs])
    strata=[r["group"]+r["source"] for r in rs]
    for t,v in StratifiedGroupKFold(n,shuffle=True,random_state=seed).split(strata,strata,families):
        assert not set(families[t]) & set(families[v])
        yield t,v


def subset(rs,ids):
    return [rs[i] for i in ids]


def docs(rs):
    return [r["group"]+" "+re.sub(r"\s+"," ",r["text"].lower()) for r in rs]


class Lex:
    def __init__(self,view="both"):
        self.vec=FeatureUnion([(k,TfidfVectorizer(analyzer=k,ngram_range=ng,min_df=2,
            max_features=60000,sublinear_tf=True,token_pattern=r"(?u)\b\w+\b" if k=="word" else None))
            for k,ng in [("word",(1,2)),("char",(3,5))] if view in ("both",k)])

    def fit(self,rs):
        x=normalize(self.vec.fit_transform(docs(rs)))
        y,m=truth(rs),mask(rs)
        self.heads=[]
        for i,z in enumerate(y.T):
            idx=m[:,i]
            if len(np.unique(z[idx]))<2:
                self.heads.append(float(z[idx].any()))
            else:
                self.heads.append(LogisticRegression(C=15,solver="liblinear",random_state=42,
                    class_weight={0:1,1:3},max_iter=150).fit(x[idx],z[idx]))
        return self

    def predict(self,rs):
        x=normalize(self.vec.transform(docs(rs)))
        return np.stack([np.full(len(rs),h) if isinstance(h,float) else h.predict_proba(x)[:,1]
                         for h in self.heads],1)*mask(rs)


def f1(y,p,axis=None):
    return 2*(y&p).sum(axis=axis)/np.maximum(1,y.sum(axis=axis)+p.sum(axis=axis))


def metrics(y,p):
    s=f1(y.reshape(-1,3),p.reshape(-1,3),0)
    a=y.reshape(-1,len(ASPECTS),3).any(-1)
    b=p.reshape(a.shape+(3,)).any(-1)
    return dict(micro=float(f1(y,p)),macro_aspect=float(f1(a,b,0).mean()),macro_sent=float(s.mean()),
                **dict(zip(SENTS,map(float,s))),n=len(y),tp=int((y&p).sum()),fp=int((p&~y).sum()),fn=int((y&~p).sum()))


def inherited(rs,proba):
    from evaluation.g41b_final import language, CLASSES as old
    rows=[i for i,r in enumerate(rs) if r["group"] in GROUPS[:3]]
    out=proba.copy()
    if rows:
        idx=np.ix_(rows,[CLASSES.index(c) for c in old])
        out[idx]=language(subset(rs,rows),out[idx])
    return out*mask(rs)
