"""Local CLI. Evidence uses original NFC word boundaries, never decoded BPE."""
import argparse
import json
import unicodedata

import joblib
import numpy as np
import torch
from beauty.core import CLASSES, GROUPS, OUT, inherited, mask
from beauty.cv import combine
from beauty.features import encode
from beauty.net import Bank, Beauty, DEVICE, predict


def infer(bundle,rs,bank=None,explain=True):
    if bank is None:
        bank=Bank(rs,encode([r["text"] for r in rs],bundle/"phobert"))
    cfg=json.loads((bundle/"config.json").read_text())
    assert [tuple(c) for c in cfg["classes"]]==CLASSES
    ids=np.arange(len(rs))
    levels=[]
    evidence={}
    for path in cfg["checkpoints"]:
        model=Beauty(**cfg["net"])
        model.load_state_dict(torch.load(bundle/path,weights_only=True,map_location="cpu"))
        model.to(DEVICE)
        if explain:
            p,t=predict(model,bank,ids,True)
            for k,v in t.items():
                evidence[k]=evidence.get(k,0)+v/len(cfg["checkpoints"])
        else:
            p=predict(model,bank,ids)
        levels.append(p)
    probabilities=np.mean(levels,axis=0)
    if cfg["stack"]:
        lex,meta,phrases=joblib.load(bundle/"stack.joblib")
        q=lex.predict(rs)
        if phrases is not None:
            from beauty.phrases import stack_predict
            probabilities=stack_predict(meta,probabilities,q,phrases.predict(rs),mask(rs))
        else:
            probabilities=combine(meta,probabilities,q,mask(rs))
    if cfg["rules"]:
        probabilities=inherited(rs,probabilities)
    pred=(probabilities>=np.array(cfg["thresholds"]))&mask(rs)
    examples=[]
    if explain:
        for i,r in enumerate(rs):
            examples.append(explain_row(r["text"],pred[i],probabilities[i],evidence[i],bank.bounds[i]))
    return pred,probabilities,examples


def explain_row(text,pred,probabilities,scores,bounds):
    items=[]
    for j in np.flatnonzero(pred):
        a,s=CLASSES[j]
        t=scores[:,j]
        peak=int(t.argmax())
        left=right=peak
        def continuous(i):
            gap=text[bounds[i,1]:bounds[i+1,0]]
            return not gap.strip() and len(gap)<4
        while left and t[left-1]>=.4*t[peak] and continuous(left-1):
            left-=1
        while right+1<len(t) and t[right+1]>=.4*t[peak] and continuous(right):
            right+=1
        start,end=int(bounds[left,0]),int(bounds[right,1])
        items.append(dict(aspect=a,sentiment=s,score=round(float(probabilities[j]),5),
                          evidence=text[start:end],start=start,end=end))
    return items


def conflicts(items):
    """Flag overlapping opposite spans without changing any label or score."""
    return sorted({a["aspect"] for a in items for b in items
                   if a["aspect"]==b["aspect"] and a["sentiment"]=="pos"
                   and b["sentiment"]=="neg"
                   and max(a["start"],b["start"])<min(a["end"],b["end"])})


def main():
    p=argparse.ArgumentParser()
    p.add_argument("group",choices=GROUPS)
    p.add_argument("text")
    args=p.parse_args()
    text=unicodedata.normalize("NFC",args.text.strip())
    if not text:
        p.error("Cần nhập bình luận")
    target=json.loads((OUT/"selected.json").read_text())["winner"]
    _,_,pairs=infer(OUT/target,[dict(group=args.group,text=text)])
    print(json.dumps(dict(text=text,group=args.group,pairs=pairs[0],
                          conflicting_evidence=conflicts(pairs[0])),ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
