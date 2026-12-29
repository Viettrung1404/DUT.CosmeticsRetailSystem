"""Matched outer-fold evaluation, including diagnostics on the locked v1 OOF."""
import argparse
import json
import time

import numpy as np
from sklearn.linear_model import LogisticRegression
from beauty.core import OUT, mask, truth, subset, folds, metrics, ASPECTS
from beauty.cv import tune, design
from beauty.phrases import Phrases, xdata
from beauty_oof import audit_v1 as audit
from beauty_oof.blocks import data, directory, blocks, split_fit, ROOT
from beauty_oof.local import Local, candidates
from beauty_oof.evidence import measure


def head(x,y,m,train,val):
    pred = np.zeros((len(val),57))
    for s in range(3):
        a = x[:,s::3]
        ok = m[train,s::3]
        lr = LogisticRegression(C=5,max_iter=300)
        lr.fit(a[train][ok],y[train,s::3][ok])
        pred[:,s::3] = lr.predict_proba(a[val].reshape(-1,a.shape[-1]))[:,1].reshape(len(val),-1)
    return pred*m[val]


def stack(x,y,m,tr,te,inner,cross):
    # Inner rows are OOF for the base learners. Refit the LR leaving out
    # one entire inner group partition at a time for threshold calibration.
    p = head(x,y,m,tr,np.r_[tr,te])
    u,v = np.split(p,[len(tr)])
    if cross:
        for a,b in inner:
            u[b] = head(x,y,m,tr[a],tr[b])
    t = tune(y[tr],u,"global")[0]
    return v>=t, float(t)


def read_block(root,modes,seeds,rs,ids,bounds):
    split,k,j,tr,te,extra = ids
    fit,stop = split_fit(rs,tr,te,extra)
    out = {}
    inputs = [dict(text=rs[i]["text"],group=rs[i]["group"]) for i in te]
    train = subset(rs,np.r_[tr,extra])
    for name in ("lex","asl"):
        with np.load(OUT/f"cv3-{split}-{k}-{name}-{j}.npz") as z:
            if not np.array_equal(tr,z["tr"]) or not np.array_equal(te,z["te"]):
                raise ValueError("v1 CV indices differ")
            out[name] = z["prob"]
    out["phr"] = Phrases().fit(train).predict(inputs)
    out["local"] = Local().fit(train).predict(inputs)
    spans = {}
    for mode in modes:
        scores,token = 0.,0.
        for seed in seeds:
            with np.load(root/f"{mode}-{seed}-{split}-{k}-{j}.npz") as z:
                if not all(np.array_equal(z[n],v) for n,v in (("fit",fit),("stop",stop),("te",te))):
                    raise ValueError("v2 CV indices differ")
                scores += z["scores"].astype(float)/len(seeds)
                token += z["tokens"].astype("f")/len(seeds)
        out[mode] = scores
        start = 0
        local = []
        for i,r in zip(te,inputs):
            b = bounds[i]
            regions, offsets = candidates(r["text"],b,token[start:start+len(b)])
            start += len(b)
            if j=="out":
                spans.setdefault(mode,{})[int(i)] = offsets
            local.append(regions)
        if start != len(token):
            raise ValueError("Misaligned token rows")
        out[mode+"_regions"] = np.array(local)
    return out,spans


def variants(z,modes):
    q,h,a = z["lex"],z["phr"],z["local"]
    yield "replay", xdata(z["asl"],q,h),False
    yield "no_phrase",design(z["asl"],q),False
    yield "A",xdata(z["asl"],q,a),False
    for name in modes:
        p,raw,asp,prod = z[name].transpose(2,0,1)
        x = xdata(p,q,h)
        yield name,x,False
        if name=="union":
            continue
        c = z[name+"_regions"]
        d = np.concatenate([xdata(raw,q,h),asp[:,:,None],prod[:,:,None]],2)
        yield name+"_C",np.concatenate([x,c],2),False
        yield name+"_D",d,False
        yield name+"_E",x,True
        yield name+"_CD",np.concatenate([d,c],2),False
        yield name+"_CDE",np.concatenate([d,c],2),True


def describe(rows,y,p,novel):
    gold = y.reshape(-1,19,3)
    pred = p.reshape(gold.shape)
    slices = dict(novel=novel,multi=gold.any(1).sum(1)>=2,
                  opposite=(gold[:,:,0]&gold[:,:,1]).any(1))
    for col in ("source","group","kind"):
        for key in sorted({r[col] for r in rows}):
            slices[key] = np.array([r[col]==key for r in rows])
    return dict(**metrics(y,p),supported=int(gold.any((0,2)).sum()),
                detail=audit.breakdown(gold,pred),
                slices={k:audit.summary(y[ix],p[ix]) for k,ix in slices.items()},
                aspects={a:audit.summary(gold[:,i],pred[:,i]) for i,a in enumerate(ASPECTS)})


def run(modes,seeds):
    start = time.perf_counter()
    rows,rs = data()
    y,m = truth(rows),mask(rows)
    root = directory()
    label = "-".join(modes)+"-"+"-".join(map(str,seeds))
    with np.load(root/"bounds.npz") as f:
        bounds = np.split(f["bounds"],np.cumsum(f["lengths"])[:-1])
    report = {}
    for split in (42,137):
        seen = np.zeros(len(rows),int)
        pred,thresholds,spans = {},{},{}
        for k,(tr,te) in enumerate(folds(rows,split)):
            seen[te] += 1
            z = {}
            used = np.zeros(len(rows),int)
            for ids in blocks(rows,rs):
                if ids[:2]!=(split,k):
                    continue
                matrices,loc = read_block(root,modes,seeds,rs,ids,bounds)
                for mode,items in loc.items():
                    spans.setdefault(mode,{}).update(items)
                used[ids[4]] += 1
                for name,x in matrices.items():
                    if name not in z:
                        z[name] = np.zeros((len(rows),*x.shape[1:]),x.dtype)
                    z[name][ids[4]] = x
            if not np.all(used==1):
                raise ValueError("Incomplete inner or outer prediction")
            inner = list(folds(subset(rows,tr),61))
            for name,x,cross in variants(z,modes):
                v,t = stack(x,y,m,tr,te,inner,cross)
                pred.setdefault(name,np.zeros_like(y))[te] = v
                thresholds.setdefault(name,[]).append(t)
            print(split,k,round(time.perf_counter()-start),flush=True)
        if not np.all(seen==1):
            raise ValueError("Invalid outer folds")
        with np.load(OUT/f"aug-3-{split}.npz") as old:
            if not np.array_equal(old["phrase_global"],pred["replay"]):
                raise ValueError("Locked predictions not reproduced")
        with np.load(OUT/f"pred-3-{split}.npz") as old:
            if not np.array_equal(old["stack_global"],pred["no_phrase"]):
                raise ValueError("Baseline mismatch")
        novel = ~audit.overlap(ROOT,split,rs,len(rows))
        ref = pred["control"]
        result = {}
        for name,p in pred.items():
            def paired(b):
                return audit.paired(*(v.reshape(-1,19,3) for v in (y,p,b)),rows)
            entry = describe(rows,y,p,novel)
            mode = name.split("_")[0]
            if mode in spans:
                entry["evidence"] = measure(rows,y,p,spans[mode])
                entry["vs_parent"] = paired(pred[mode])
            entry.update(thresholds=thresholds[name],vs_control=paired(ref),
                         vs_locked=paired(pred["replay"]),tp_lost=int((y&ref&~p).sum()),
                         tp_added=int((y&~ref&p).sum()))
            result[name] = entry
        print(split,{n:round(e["micro"]*100,3) for n,e in result.items()},flush=True)
        report[split] = result
        np.savez_compressed(root/f"oof-{label}-{split}.npz",**pred)
        (root/f"results-{label}.json").write_text(json.dumps(report,indent=2,allow_nan=False))


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--seeds",nargs="+",type=int,default=[42])
    parser.add_argument("--modes",nargs="+",choices=["control","pair","union"],
                        default=["control","pair","union"])
    args = parser.parse_args()
    if "control" not in args.modes:
        parser.error("Include the matched control")
    run(args.modes,args.seeds)
