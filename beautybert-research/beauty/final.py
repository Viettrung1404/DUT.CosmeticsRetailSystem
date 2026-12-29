"""Lock up to three internal finalists, train, evaluate once on dev and seal."""
import json
import shutil
import sys
import time
from pathlib import Path

import joblib
import numpy as np
import torch

from beauty.core import (OUT,DATA,CLASSES,Lex,base,truth,mask,metrics,load,
                         read,sha,inherited)
from beauty.features import BACKBONE,cache
from beauty.net import Bank,train,predict,DEVICE
from beauty.phrases import Phrases,stack_fit,stack_predict
from beauty.cv import tune,meta,combine
from beauty.infer import infer
from beauty.report import slices
from beauty.screen import CONFIGS
from beauty.data import store
from corpus.release import signatures

SEEDS=(42,137,2026)


def choose(table):
    top=max(row["micro"] for row in table.values())
    return max((k for k in table if top-table[k]["micro"]<.005),
               key=lambda k:(table[k]["neg"]+table[k]["neu"],-table[k]["size"],table[k]["micro"]))


def shortlist():
    table={}
    for stage in "0123":
        for branch in ("cv","aug"):
            data=read(OUT/f"{branch}{stage}.json")
            for name in sorted(data["42"]):
                if name in ("lex","frozen","attention","full_language","blend"):
                    continue
                key=f"v{stage}-{name}"
                table[key]={metric:float(np.mean([d[name][metric] for d in data.values()]))
                            for metric in ("micro","neg","neu","macro_aspect","macro_sent","pos")}
                table[key]["size"]=1+int(name not in ("token","asl"))+int(name.startswith("phrase"))
    # First shortlist by pair F1. Use the 0.5 point tie rule on dev.
    names=sorted(table,key=lambda k:(-table[k]["micro"],-table[k]["neg"]-table[k]["neu"],table[k]["size"]))[:3]
    store(OUT/"shortlist.json",dict(names=names,cv=table,seeds=SEEDS))
    print([(n,table[n]) for n in names],flush=True)


def package(name):
    stage,method=name[1],name[3:]
    original=base()
    rs=original if stage=="0" else load("train"+stage)
    assert rs[:len(original)]==original and all(r["split"]=="train" for r in rs)
    folder=OUT/name
    folder.mkdir(exist_ok=True)
    stack=method not in ("asl","token")
    rules=method.endswith("rules")
    branch="token" if method=="token" else "asl"
    cfg=CONFIGS[branch]
    y,m=truth(original),mask(original)
    scores=np.mean([np.load(OUT/f"aug-{stage}-{split}.npz")["scores"] for split in (42,137)],0)
    p,q,z=scores
    if branch=="token":
        p=np.zeros_like(p)
        for path in OUT.glob(f"cv{stage}-*-*-token-out.npz"):
            with np.load(path) as d:
                p[d["te"]]+=d["prob"]/2
    if stack:
        lex=Lex().fit(rs)
        phrases=None
        if method.startswith("phrase"):
            phrases=Phrases().fit(rs)
            heads=stack_fit(y,m,p,q,z)
            u=stack_predict(heads,p,q,z,m)
        else:
            heads=meta(y,m,p,q)
            u=combine(heads,p,q,m)
        joblib.dump((lex,heads,phrases),folder/"stack.joblib",compress=3)
    else:
        u=p
    if rules:
        u=inherited(original,u)
    kind=next((k for k in ("global","pair") if method.endswith(k)),"sent")
    thresholds=tune(y,u,kind)
    epochs=[read(path)["best"] for path in OUT.glob(f"cv{stage}-*-*-{branch}-out.json")]
    assert len(epochs)==6
    n=int(np.median(epochs))
    bank=Bank(rs)
    logs={}
    replay_ids=np.arange(32)
    for seed in SEEDS:
        model,log=train(bank,np.arange(len(rs)),None,cfg,seed,n)
        log["seed"]=seed
        before=predict(model,bank,replay_ids)
        path=folder/f"seed{seed}.pt"
        torch.save(model.state_dict(),path)
        model.load_state_dict(torch.load(path,map_location=DEVICE,weights_only=True))
        np.testing.assert_array_equal(before,predict(model,bank,replay_ids))
        logs[path.name]=log
    if not (folder/"phobert").exists():
        shutil.copytree(BACKBONE,folder/"phobert")
    files={str(x.relative_to(folder)):sha(x) for x in folder.rglob("*")
           if x.is_file() and x.name!="config.json"}
    files["phobert/config.json"]=sha(folder/"phobert/config.json")
    config=dict(name=name,net=cfg,classes=CLASSES,thresholds=thresholds.tolist(),kind=kind,
                stack=stack,rules=rules,checkpoints=logs,training=len(rs),sha256=files,
                train_sha=sha(DATA/("base.jsonl" if stage=="0" else "train"+stage+".jsonl")))
    (folder/"config.json").write_text(json.dumps(config,indent=2))
    print("trained",name,n,[round(log["seconds"],2) for log in logs.values()],flush=True)


def evaluate(names):
    assert sha(DATA/"dev.jsonl")==read(DATA/"lock.json")["dev"]
    dev=load("dev")
    assert all(r["split"]=="dev" for r in dev)
    inputs=[dict(text=r["text"],group=r["group"]) for r in dev]
    t=time.perf_counter()
    cache(inputs)
    warm=time.perf_counter()-t
    bank=Bank(inputs)
    results={}
    for name in names:
        folder=OUT/name
        cfg=read(folder/"config.json")
        refs=base() if name[1]=="0" else load("train"+name[1])
        assert not {r["family"] for r in refs}&{r["family"] for r in dev}
        overlap=set().union(*(signatures(r) for r in refs))
        start=time.perf_counter()
        pred,prob,examples=infer(folder,inputs,bank)
        elapsed=time.perf_counter()-start
        checks=infer(folder,inputs,bank)
        np.testing.assert_array_equal(pred,checks[0])
        np.testing.assert_allclose(prob,checks[1],atol=1e-6)
        assert examples==checks[2]
        np.savez(OUT/(name+"-dev.npz"),pred=pred,prob=prob)
        size=sum(p.stat().st_size for p in folder.rglob("*") if p.is_file())
        result=slices(dev,truth(dev),pred,overlap)
        result.update(size=size,head_seconds=elapsed,cached_per_second=len(dev)/elapsed,
                      config_sha=sha(folder/"config.json"),replay=True)
        results[name]=result
    winner=choose({k:dict(v["overall"],size=v["size"]) for k,v in results.items()})
    store(OUT/"selected.json",dict(winner=winner,results=results,cache_seconds=warm,dev_sha=sha(DATA/"dev.jsonl")))
    print(winner,results[winner]["overall"],flush=True)


if __name__=="__main__":
    if (OUT/"selected.json").exists():
        print("Already selected",read(OUT/"selected.json")["winner"])
    else:
        shortlist()
        names=read(OUT/"shortlist.json")["names"]
        for name in names:
            if not (OUT/name/"config.json").exists():
                package(name)
        evaluate(names)
