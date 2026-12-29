"""Replay saved CV probabilities with an additional lexical evidence feature."""
import json
import sys
import numpy as np
from beauty.core import OUT,base,load,truth,mask,subset,folds,metrics,inherited
from beauty.cv import eligible,tune
from beauty.phrases import Phrases,stack_fit,stack_predict


def replay(rs,tr,te,extra,prefix):
    def one(a,b,j):
        prob=[]
        for name in ("asl","lex"):
            with np.load(OUT/(prefix+name+"-"+j+".npz")) as z:
                assert np.array_equal(a,z["tr"]) and np.array_equal(b,z["te"])
                prob.append(z["prob"])
        ext=eligible(rs,extra,b)
        z=Phrases().fit(subset(rs,np.r_[a,ext])).predict(subset(rs,b))
        return np.stack(prob+[z])
    outer=one(tr,te,"out")
    inner=np.zeros((3,len(tr),outer.shape[-1]))
    for j,(a,b) in enumerate(folds(subset(rs,tr),61)):
        inner[:,b]=one(tr[a],tr[b],f"in{j}")
    return inner,outer


def run(stage):
    original=base()
    rs=load("train"+stage) if stage!="0" else original
    y,m=truth(original),mask(original)
    extra=np.arange(len(original),len(rs))
    result={}
    for seed in (42,137):
        pred={k:np.zeros_like(y) for k in ["phrase_global","phrase_sent","phrase_rules"]}
        scores=np.zeros((3,*y.shape))
        for k,(tr,te) in enumerate(folds(original,seed)):
            inner,outer=replay(rs,tr,te,eligible(rs,extra,te),f"cv{stage}-{seed}-{k}-")
            scores[:,te]=outer
            heads=stack_fit(y[tr],m[tr],*inner)
            u=stack_predict(heads,*inner,m[tr])
            v=stack_predict(heads,*outer,m[te])
            for choice in ("global","sent"):
                pred["phrase_"+choice][te]=v>=tune(y[tr],u,choice)
            pred["phrase_rules"][te]=inherited(subset(rs,te),v)>=tune(
                y[tr],inherited(subset(rs,tr),u),"sent")
        result[str(seed)]={n:metrics(y,z) for n,z in pred.items()}
        np.savez(OUT/f"aug-{stage}-{seed}.npz",scores=scores,**pred)
        print(stage,seed,{k:round(v["micro"],4) for k,v in result[str(seed)].items()},flush=True)
    (OUT/f"aug{stage}.json").write_text(json.dumps(result,indent=2))


if __name__=="__main__":
    for stage in sys.argv[1:]:
        if stage not in list("0123"):
            raise ValueError(stage)
        run(stage)
