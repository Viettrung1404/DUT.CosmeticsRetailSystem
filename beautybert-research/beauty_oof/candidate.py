"""Experimental train-only package. Uses the pinned local PhoBERT installation."""
import argparse
import json
import unicodedata

import joblib
import numpy as np
import torch
from sklearn.linear_model import LogisticRegression

from beauty import features, net
from beauty.core import CLASSES, GROUPS, Lex, truth, mask, folds
from beauty.cv import tune
from beauty.phrases import Phrases, xdata
from beauty_oof import net as pairnet
from beauty_oof.blocks import directory, data, blocks, score, ROOT, sha
from beauty_oof.evaluate import read_block, head
from beauty_oof.local import candidates

SEEDS = [42,137,2026]
SOURCES = ["candidate.py","evaluate.py","local.py","../beauty/phrases.py"]


def fingerprint():
    return {n:sha(ROOT/"beauty_oof"/n) for n in SOURCES}


def matrix(scores,q,h,c):
    _,raw,asp,prod = scores.transpose(2,0,1)
    return np.concatenate([xdata(raw,q,h),asp[:,:,None],prod[:,:,None],c],2)


def folder(mode):
    return {"pair":"candidate","control":"candidate-19"}[mode]


def build(mode="pair"):
    root = directory()
    dest = root/folder(mode)
    dest.mkdir(exist_ok=True)
    rows,rs = data()
    features.CACHE = root/"features"
    bank = net.Bank(rs)
    y,m = truth(rows),mask(rows)
    x = None
    epochs = {s:[] for s in SEEDS}
    # Preselect split 42 for full-training calibration. Outer OOF is never
    # scored as a validation estimate of this refit.
    for part in blocks(rows,rs):
        split,k,j,_,te,_ = part
        if split!=42 or j!="out":
            continue
        z,_ = read_block(root,[mode],SEEDS,rs,part,bank.bounds)
        a = matrix(z[mode],z["lex"],z["phr"],z[mode+"_regions"])
        if x is None:
            x = np.zeros((len(rows),*a.shape[1:]))
        x[te] = a
        for s in SEEDS:
            with np.load(root/f"{mode}-{s}-{split}-{k}-out.npz") as f:
                epochs[s].append(json.loads(str(f["log"]))["best"])
    u = np.zeros_like(y,dtype=float)
    for tr,te in folds(rows,42):
        u[te] = head(x,y,m,tr,te)
    threshold = float(tune(y,u,"global")[0])
    heads = []
    for s in range(3):
        ok = m[:,s::3]
        heads.append(LogisticRegression(C=5,max_iter=300).fit(x[:,s::3][ok],y[:,s::3][ok]))
    joblib.dump((Lex().fit(rs),Phrases().fit(rs),heads),dest/"stack.joblib",compress=3)
    logs = {}
    for seed in SEEDS:
        n = int(np.median(epochs[seed]))
        trainer,cfg = (pairnet,dict(alignment="pair")) if mode=="pair" else (net,dict(loss="asl"))
        model,log = trainer.train(bank,np.arange(len(rs)),None,cfg,seed,epochs=n)
        torch.save(model.state_dict(),dest/f"{seed}.pt")
        logs[seed] = log
        print(seed,log,flush=True)
    config = dict(classes=CLASSES,variant=mode+"_CDE",threshold=threshold,
                  calibration_split=42,training_rows=len(rs),seeds=SEEDS,training=logs,
                  files={n:sha(dest/n) for n in ["stack.joblib"]+[f"{s}.pt" for s in SEEDS]},
                  source=fingerprint())
    (dest/"config.json").write_text(json.dumps(config,indent=2))
    print(dest,threshold,flush=True)


def infer(inputs,mode="pair"):
    rs = [dict(group=r["group"],text=unicodedata.normalize("NFC",r["text"].strip())) for r in inputs]
    if not rs or any(r["group"] not in GROUPS or not r["text"] for r in rs):
        raise ValueError("Need a supported group and nonempty review")
    dest = directory()/folder(mode)
    cfg = json.loads((dest/"config.json").read_text())
    if (cfg["variant"]!=mode+"_CDE" or cfg["source"]!=fingerprint() or [tuple(c) for c in cfg["classes"]]!=CLASSES
        or any(sha(dest/n)!=v for n,v in cfg["files"].items())):
        raise ValueError("Candidate artifact mismatch")
    bank = net.Bank(rs,features.encode([r["text"] for r in rs]))
    scores,tokens = 0.,0.
    for s in cfg["seeds"]:
        model = pairnet.PairBeauty("pair") if mode=="pair" else net.Beauty(loss="asl")
        model.load_state_dict(torch.load(dest/f"{s}.pt",map_location="cpu",weights_only=True))
        part = score(model.to(net.DEVICE),bank,np.arange(len(rs)))
        scores += part["scores"].astype(float)/len(cfg["seeds"])
        tokens += part["tokens"].astype("f")/len(cfg["seeds"])
    lex,phr,heads = joblib.load(dest/"stack.joblib")
    parts = np.split(tokens,np.cumsum(bank.lengths)[:-1])
    c,spans = zip(*(candidates(r["text"],b,t) for r,b,t in zip(rs,bank.bounds,parts,strict=True)))
    x = matrix(scores,lex.predict(rs),phr.predict(rs),np.array(c))
    p = np.zeros((len(rs),57))
    for s,h in enumerate(heads):
        p[:,s::3] = h.predict_proba(x[:,s::3].reshape(-1,x.shape[-1]))[:,1].reshape(len(rs),-1)
    result = []
    for i,row in enumerate((p>=cfg["threshold"])&mask(rs)):
        labels = []
        for j in np.flatnonzero(row):
            a,s = CLASSES[j]
            offsets = spans[i].get(j,[])
            evidence = None
            if offsets:
                l,r = offsets[0]
                evidence = dict(start=l,end=r,text=rs[i]["text"][l:r])
            labels.append(dict(aspect=a,sent=s,score=round(float(p[i,j]),6),evidence=evidence))
        result.append(labels)
    return result


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode",choices=["control","pair"],default="control")
    cmd = parser.add_subparsers(dest="cmd",required=True)
    cmd.add_parser("build")
    p = cmd.add_parser("infer")
    p.add_argument("group",choices=GROUPS)
    p.add_argument("text")
    args = parser.parse_args()
    if args.cmd=="build":
        build(args.mode)
    else:
        print(json.dumps(infer([vars(args)],args.mode)[0],ensure_ascii=False,indent=2))
