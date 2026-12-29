"""Nested group CV. Cache inner predictions, never fit with outer validation families."""
import json
import sys
import time
import numpy as np
from sklearn.linear_model import LogisticRegression
from beauty.core import (Lex,base,OUT,CLASSES,ASPECTS,truth,mask,folds,subset,
                         f1,metrics,inherited,load)
from beauty.net import Bank,predict,train
from beauty.features import cache
from beauty.screen import CONFIGS


def eligible(rs,extra,val):
    blocked={rs[i]["family"] for i in val}
    return np.array([i for i in extra if rs[i]["family"] not in blocked],int)


def tune(y,p,kind):
    grid=np.arange(.04,.96,.02)
    def best(a,b):
        scores=np.array([f1(a,b>=q) for q in grid])
        return grid[np.argmin(abs(grid-.45)+10000*(scores.max()-scores))]
    t=np.full(len(CLASSES),best(y,p))
    if kind!="global":
        for j in range(3):
            t[j::3]=best(y[:,j::3],p[:,j::3])
    if kind=="pair":
        for j in np.flatnonzero(y.sum(0)>=40):
            t[j]=.5*t[j]+.5*best(y[:,j],p[:,j])
    return t


def design(p,q):
    def view(x):
        a=x.reshape(-1,len(ASPECTS),3)
        return [x,np.repeat(a.max(2),3,axis=1),
                np.maximum(np.roll(a,1,2),np.roll(a,2,2)).reshape(x.shape)]
    return np.stack(view(p)+view(q)+[p*q,np.sqrt(p*q)],2)


def meta(y,m,p,q):
    x=design(p,q)
    out=[]
    for s in range(3):
        use=m[:,s::3]
        out.append(LogisticRegression(C=5,max_iter=300).fit(x[:,s::3][use],y[:,s::3][use]))
    return out


def combine(heads,p,q,m):
    x=design(p,q)
    pred=np.zeros_like(p)
    for s,h in enumerate(heads):
        pred[:,s::3]=h.predict_proba(x[:,s::3].reshape(-1,x.shape[-1]))[:,1].reshape(len(x),-1)
    return pred*m


def block(bank,tr,te,extra,cfg,seed,name,lex=False):
    rs=bank.rs
    path=OUT/(name+".npz")
    if path.exists():
        with np.load(path) as d:
            assert np.array_equal(d["te"],te) and np.array_equal(d["tr"],tr)
            return d["prob"]
    start=time.perf_counter()
    if lex:
        p=Lex().fit(subset(rs,np.r_[tr,extra])).predict(subset(rs,te))
        log={}
    else:
        a,b=next(folds(subset(rs,tr),seed+7,7))
        valid=tr[b]
        fit=np.r_[tr[a],eligible(rs,extra,valid)]
        model,log=train(bank,fit,valid,cfg,seed)
        p=predict(model,bank,te)
    log.update(elapsed=time.perf_counter()-start,n_extra=len(extra))
    path.with_suffix(".json").write_text(json.dumps(log))
    np.savez(path,prob=p,te=te,tr=tr)
    return p


def nested(bank,tr,te,extra,model,seed,prefix):
    pred=np.empty((len(tr),len(CLASSES)))
    cfg=CONFIGS.get(model,{})
    for j,(a,b) in enumerate(folds(subset(bank.rs,tr),seed+19)):
        pred[b]=block(bank,tr[a],tr[b],eligible(bank.rs,extra,tr[b]),cfg,seed,
                      prefix+model+"-in"+str(j),model=="lex")
    return pred,block(bank,tr,te,extra,cfg,seed,prefix+model+"-out",model=="lex")


def language_full(rs,p):
    from evaluation.g41b_final import CLASSES as old
    from evaluation.g41_refine import levels
    from evaluation.g41_precision import adjust
    out=p.copy()
    cols=[CLASSES.index(c) for c in old]
    out[:,cols]=adjust(out[:,cols],levels(rs))
    return inherited(rs,out)


def run(stage):
    original=base()
    rs=load("train"+stage) if stage!="0" else original
    assert rs[:len(original)]==original and all(r["split"]=="train" for r in rs)
    cache(rs)
    bank=Bank(rs)
    y,m=truth(original),mask(original)
    extra=np.arange(len(original),len(rs))
    results={}
    for seed in (42,137):
        pred={}
        for k,(tr,te) in enumerate(folds(original,seed)):
            prefix=f"cv{stage}-{seed}-{k}-"
            ext=eligible(rs,extra,te)
            def record(name,u,v,kind="sent"):
                t=tune(y[tr],u,kind)
                pred.setdefault(name,np.zeros_like(y))[te]=(v>=t)&m[te]
            q,b=nested(bank,tr,te,ext,"lex",42,prefix)
            record("lex",q,b)
            p,a=nested(bank,tr,te,ext,"asl",42,prefix)
            record("asl",p,a)
            heads=meta(y[tr],m[tr],p,q)
            u=combine(heads,p,q,m[tr])
            v=combine(heads,a,b,m[te])
            for choice in ("global","sent","pair"):
                record("stack_"+choice,u,v,choice)
            record("rules",inherited(subset(rs,tr),u),inherited(subset(rs,te),v))
            if stage=="0":
                for name in ("frozen","attention","token"):
                    r,s=nested(bank,tr,te,ext,name,42,prefix)
                    record(name,r,s)
                    if name=="token":
                        record("blend",(r+p)/2,(s+a)/2)
                        pred.setdefault("full_language",np.zeros_like(y))[te]=(
                            language_full(subset(rs,te),(s+v)/2)>=np.tile([.38,.33,.25],len(ASPECTS)))&m[te]
            print(prefix,len(ext),round(f1(y[te],pred["stack_sent"][te]),4),flush=True)
        from evaluation.g41b_final import CLASSES as old
        scope=np.array([r["group"] in ("skin","hair","makeup") for r in original])
        idx=np.ix_(np.flatnonzero(scope),[CLASSES.index(c) for c in old])
        report={n:dict(metrics(y,z),compatible=float(f1(y[idx],z[idx]))) for n,z in pred.items()}
        results[str(seed)]=report
        print({n:round(v["micro"],4) for n,v in report.items()},flush=True)
        np.savez(OUT/f"pred-{stage}-{seed}.npz",**pred)
        if stage=="0" and seed==42:
            np.savez(OUT/"errors.npz",errors=(y!=pred["stack_sent"]).sum(0),support=y.sum(0))
    (OUT/f"cv{stage}.json").write_text(json.dumps(results,indent=2))


if __name__=="__main__":
    for stage in sys.argv[1:]:
        if stage not in list("0123"):
            raise ValueError(stage)
        run(stage)
