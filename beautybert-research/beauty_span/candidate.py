"""Local extension to the frozen three-seed 19-query research bundle."""
import argparse
import json
from pathlib import Path
import unicodedata

import joblib
import numpy as np
import torch
from beauty import net,features
from beauty.core import CLASSES,GROUPS,mask,truth,folds,sha
from beauty.cv import tune
from beauty_oof.blocks import directory,score,data
from beauty_oof.candidate import SEEDS,folder,fingerprint,matrix
from beauty_oof.evaluate import head
from beauty_oof.local import candidates
from beauty_span import verifier as vf
from beauty_span.inputs import input_dir
from beauty_span.labels import WORK,dump,read
from beauty_span.train import setup


def parent():
    path = directory()/folder("control")
    cfg = read(path/"config.json")
    if (cfg["variant"]!="control_CDE" or cfg["seeds"]!=SEEDS or
        [tuple(c) for c in cfg["classes"]]!=CLASSES or cfg["source"]!=fingerprint()
        or any(sha(path/k)!=v for k,v in cfg["files"].items())):
        raise ValueError("Upstream bundle changed")
    return path


def stamp(path):
    return {p.name:sha(p) for p in (path/"config.json",Path(__file__),Path(vf.__file__))}


def build():
    path = parent()
    _,work,rows,_ = setup()
    dest = input_dir(work,SEEDS)
    # The locked OOF matrices of split 42 give each training review a
    # prediction from a network that never fitted its product family.
    x = None
    y,m = truth(rows),mask(rows)
    ab = np.zeros((len(rows),57,2,2),np.int32)
    for k,(_,te) in enumerate(folds(rows,42)):
        with np.load(dest/f"base-42-{k}.npz") as z:
            np.testing.assert_array_equal(te,z["te"])
            if x is None:
                x = np.zeros_like(z["x"])
            x[te] = z["x"][te]
            ab[te] = z["regions"][te]
    ix,features_ = vf.proposals(rows,x,ab)
    ids = np.arange(len(rows))
    target,aligned = vf.supervised(rows,ids,ix)
    u = np.zeros_like(y,float)
    for tr,te in folds(rows,42):
        model = vf.fit(features_,target,ix,tr)
        p,_ = vf.rank(model,features_,ix,te,len(rows))
        u[te] = .5*head(x.astype(float),y,m,tr,te)+.5*p[te]
    threshold = float(tune(y,u,"global")[0])
    heads = vf.fit(features_,target,ix,ids),vf.fit_edges(rows,ix,aligned)
    bundle = WORK/"candidate"
    bundle.mkdir(exist_ok=True)
    joblib.dump(heads,bundle/"verifier.joblib",compress=3)
    info = dict(inputs=stamp(path),parent="control_CDE",seeds=SEEDS,calibration_split=42,
                model=sha(bundle/"verifier.joblib"),threshold=threshold,proposals=len(ix),
                positive=int(target.sum()),base_rows=len(rows),neural_rows=4088)
    dump(bundle/"config.json",info)
    print(bundle,threshold,len(ix),len(aligned))


def infer(inputs):
    path = parent()
    bundle = WORK/"candidate"
    cfg = read(bundle/"config.json")
    if cfg["inputs"]!=stamp(path) or sha(bundle/"verifier.joblib")!=cfg["model"]:
        raise ValueError("Verify local package")
    rs = [dict(group=r["group"],text=unicodedata.normalize("NFC",r["text"].strip())) for r in inputs]
    if not rs or any(not r["text"] or r["group"] not in GROUPS for r in rs):
        raise ValueError("Missing group or text")
    bank = net.Bank(rs,features.encode([r["text"] for r in rs]))
    ids = np.arange(len(rs))
    scores,tokens = 0.,0.
    for seed in SEEDS:
        model = net.Beauty(loss="asl")
        model.load_state_dict(torch.load(path/f"{seed}.pt",map_location="cpu",weights_only=True))
        part = score(model.to(net.DEVICE),bank,ids)
        scores += part["scores"].astype(float)/len(SEEDS)
        tokens += part["tokens"].astype("f")/len(SEEDS)
    lex,phr,heads = joblib.load(path/"stack.joblib")
    c = []
    ab = np.zeros((len(rs),57,2,2),np.int32)
    for i,t in enumerate(np.split(tokens,np.cumsum(bank.lengths)[:-1])):
        f,spans = candidates(rs[i]["text"],bank.bounds[i],t)
        for j,b in spans.items():
            ab[i,j,:len(b)] = b
        c.append(f)
    x = matrix(scores,lex.predict(rs),phr.predict(rs),np.array(c))
    p = np.zeros((len(rs),57))
    for s,h in enumerate(heads):
        p[:,s::3] = h.predict_proba(x[:,s::3].reshape(-1,x.shape[-1]))[:,1].reshape(len(rs),-1)
    ix,features_ = vf.proposals(rs,x.astype("f"),ab)
    verifier,edge = joblib.load(bundle/"verifier.joblib")
    v,selected = vf.rank(verifier,features_,ix,ids,len(rs))
    refined = vf.refine(edge,rs,ix,selected)
    blend = .5*(p+v)
    result = []
    for i,keep in enumerate((blend>=cfg["threshold"])&mask(rs)):
        labels,conflict = [],set()
        for j in np.flatnonzero(keep):
            aspect,sent = CLASSES[j]
            l,r = map(int,refined.get((i,j),ab[i,j,0]))
            ev = dict(start=l,end=r,text=rs[i]["text"][l:r]) if r>l else None
            for prev in labels:
                other = prev["evidence"]
                if prev["aspect"]==aspect and other and ev and l<other["end"] and r>other["start"]:
                    conflict.add(aspect)
            labels.append(dict(aspect=aspect,sent=sent,score=round(float(blend[i,j]),6),
                               verification=round(float(v[i,j]),6),evidence=ev))
        result.append(dict(labels=labels,overlapping_opinions=sorted(conflict)))
    return result


def smoke():
    from beauty_oof.smoke import CASES
    rows = [dict(group=g,text=t) for g,t,_ in CASES]
    first = infer(rows)
    if first!=infer(rows):
        raise ValueError("Reload mismatch")
    examples = []
    for (g,t,expected),out in zip(CASES,first,strict=True):
        got = sorted(d["aspect"]+"."+d["sent"] for d in out["labels"])
        for d in out["labels"]:
            ev = d["evidence"]
            if ev and ev["text"]!=t[ev["start"]:ev["end"]]:
                raise ValueError("Offsets")
        examples.append(dict(match=sorted(expected.split())==got,expected=expected,actual=got))
    dump(WORK/"candidate"/"smoke.json",dict(reload=True,cases=examples))
    print(examples)


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    cmd = parser.add_subparsers(dest="cmd",required=True)
    cmd.add_parser("build")
    cmd.add_parser("smoke")
    p = cmd.add_parser("infer")
    p.add_argument("group",choices=GROUPS)
    p.add_argument("text")
    args = parser.parse_args()
    if args.cmd=="build":
        build()
    elif args.cmd=="smoke":
        smoke()
    else:
        print(json.dumps(infer([vars(args)])[0],ensure_ascii=False,indent=2))
