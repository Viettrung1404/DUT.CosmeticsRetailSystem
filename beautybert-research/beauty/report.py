"""Cluster bootstrap and slices. No raw review text in exported reports."""
from collections import Counter
import re
import numpy as np
from beauty.core import ASPECTS,CLASSES,f1,metrics
from corpus.release import signatures


def interval(rs,y,p):
    _,index=np.unique([r["family"] for r in rs],return_inverse=True)
    n=index.max()+1
    matrix=np.stack([np.bincount(index,weights=z.sum(1),minlength=n)
                     for z in (y&p,y,p)],axis=1)
    draws=np.random.default_rng(137).multinomial(n,np.ones(n)/n,size=2000)
    counts=draws@matrix
    values=2*counts[:,0]/np.maximum(1,counts[:,1]+counts[:,2])
    return list(map(float,np.percentile(values,[2.5,97.5])))


def slices(rs,y,p,shared):
    table={}
    def add(name,ids):
        if len(ids):
            table[name]=dict(metrics(y[ids],p[ids]),families=len({rs[i]["family"] for i in ids}))
    for field in ["source","group"]:
        for value in sorted({r[field] for r in rs}):
            add(value,[i for i,r in enumerate(rs) if r[field]==value])
    add("novel",[i for i,r in enumerate(rs) if not signatures(r)&shared])
    add("repeated",[i for i,r in enumerate(rs) if signatures(r)&shared])
    add("negation",[i for i,r in enumerate(rs) if re.search(
        r"\b(k|ko|không|khong|chưa|chẳng|khg|kêu không)\b",r["text"].lower())])
    add("long",[i for i,r in enumerate(rs) if len(r["text"].split())>=40])
    add("multi_sent",np.flatnonzero(y.reshape(len(y),-1,3).any(1).sum(1)>1))
    add("opposite",np.flatnonzero((y[:,::3]&y[:,1::3]).any(1)))
    add("service",[i for i,r in enumerate(rs) if r["kind"]=="service"])
    add("none",[i for i,r in enumerate(rs) if r["kind"]=="none"])
    aspect={}
    for j,a in enumerate(ASPECTS):
        z=slice(j*3,j*3+3)
        yt,pt=y[:,z],p[:,z]
        aspect[a]=dict(support=int(yt.sum()),fp=int((pt&~yt).sum()),fn=int((yt&~pt).sum()),
                       pair=float(f1(yt,pt)),detect=float(f1(yt.any(1),pt.any(1))))
    return dict(overall=metrics(y,p),interval=interval(rs,y,p),slices=table,aspect=aspect,
                errors={a+"-"+s:dict(fp=int((~y[:,j]&p[:,j]).sum()),fn=int((y[:,j]&~p[:,j]).sum()))
                        for j,(a,s) in enumerate(CLASSES)})


def repetition(rs):
    counts=Counter(c for r in rs for c in signatures(r))
    return {c for c,n in counts.items() if n>1}
