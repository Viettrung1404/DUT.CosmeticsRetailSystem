"""OOF stacking with local phrases learned only on eligible training families."""
import re
from collections import Counter,defaultdict
from functools import lru_cache
import numpy as np
from sklearn.linear_model import LogisticRegression
from beauty.core import CLASSES, mask
from beauty.cv import design


@lru_cache(maxsize=40000)
def grams(text):
    words=re.findall(r"\w+",text.casefold())
    return tuple(sorted({" ".join(words[j:j+n]) for n in range(1,5)
                         for j in range(len(words)-n+1)}))


class Phrases:
    def fit(self,rs):
        totals=Counter()
        counts=defaultdict(Counter)
        for r in rs:
            totals.update(grams(r["text"]))
            hits=set()
            for t in r["tags"]:
                j=CLASSES.index((t["aspect"],t["sent"]))
                hits.update((g,j) for g in grams(r["text"][t["start"]:t["end"]]))
            for g,j in hits:
                counts[g][j]+=1
        self.lookup={g:[(j,n/(totals[g]+2)) for j,n in counter.items() if n>=2]
                     for g,counter in counts.items() if sum(counter.values())>=2}
        return self

    def predict(self,rs):
        scores=np.zeros((len(rs),len(CLASSES)))
        for i,r in enumerate(rs):
            for g in grams(r["text"]):
                for j,z in self.lookup.get(g,()):
                    if z>scores[i,j]:
                        scores[i,j]=z
        return scores*mask(rs)


def xdata(p,q,z):
    return np.concatenate([design(p,q),design(p,z)[:,:,3:],(q*z)[:,:,None]],2)


def stack_fit(y,m,p,q,z):
    x=xdata(p,q,z)
    heads=[]
    for s in range(3):
        use=m[:,s::3]
        heads.append(LogisticRegression(C=5,max_iter=300).fit(x[:,s::3][use],y[:,s::3][use]))
    return heads


def stack_predict(heads,p,q,z,m):
    x=xdata(p,q,z)
    pred=np.zeros_like(p)
    for s,h in enumerate(heads):
        pred[:,s::3]=h.predict_proba(x[:,s::3].reshape(-1,x.shape[-1]))[:,1].reshape(len(x),-1)
    return pred*m
