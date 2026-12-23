"""Nested train-only comparison of pair classification, region ranking and endpoints."""
import argparse
import json
import time
import numpy as np
from beauty.core import folds,subset,truth
from beauty.cv import tune
from beauty_oof.audit_v1 import paired,overlap
from beauty_oof.blocks import ROOT
from beauty_oof.evaluate import describe
from beauty_oof.evidence import measure
from beauty_span import verifier as vf
from beauty_span.train import setup,MODES,dump
from beauty_span.inputs import input_dir

NAMES = ("plain","verified","blend")


def split_scores(rows,ids,hold,x,regions):
    # Gold spans for ids only, never hold. Each inner LR uses other family groups.
    ix,feat = vf.proposals(rows,x,regions)
    y,aligned = vf.supervised(rows,ids,ix)
    model = vf.fit(feat,y,ix,ids)
    edge = vf.fit_edges(rows,ix,aligned)
    p,selected = vf.rank(model,feat,ix,hold,len(rows))
    for a,b in folds(subset(rows,ids),61):
        inner = vf.fit(feat,y,ix,ids[a])
        val,_ = vf.rank(inner,feat,ix,ids[b],len(rows))
        p[ids[b]] = val[ids[b]]
    return p,selected,ix,edge


def delta(rows,y,p,q):
    return paired(*(v.reshape(-1,19,3) for v in (y,p,q)),rows)


def evidence(rows,y,p,offsets):
    spans = {i:{} for i in range(len(rows))}
    for i,j in zip(*np.where(offsets[:,:,1]>0)):
        spans[i][j] = [tuple(map(int,offsets[i,j]))]
    return measure(rows,y,p,spans)


def run(arms,seeds):
    root,folder,rows,groups = setup()
    dest = input_dir(folder,seeds)
    y = truth(rows)
    start = time.perf_counter()
    report = {}
    if "base" not in arms:
        previous = json.loads((dest/"scores.json").read_text(encoding="utf8"))
        report = {split:previous[str(split)] for split in (42,137)}
    for split in (42,137):
        novel = ~overlap(ROOT,split,groups["base"],len(rows))
        for arm in arms:
            pred = {k:np.zeros_like(y) for k in NAMES}
            thresholds = {k:[] for k in pred}
            first = np.zeros((*y.shape,2),np.int32)
            ranked,adjusted = first.copy(),first.copy()
            seen = np.zeros(len(rows),int)
            for k,(tr,te) in enumerate(folds(rows,split)):
                with np.load(dest/f"{arm}-{split}-{k}.npz") as z:
                    np.testing.assert_array_equal(tr,z["tr"])
                    np.testing.assert_array_equal(te,z["te"])
                    x,regions,p = z["x"],z["regions"],z["p"]
                seen[te] += 1
                v,selected,ix,edge = split_scores(rows,tr,te,x,regions)
                for key,score in (("plain",p),("verified",v),("blend",.5*(p+v))):
                    t = float(tune(y[tr],score[tr],"global")[0])
                    thresholds[key].append(t)
                    pred[key][te] = score[te]>=t
                selected = {key:n for key,n in selected.items() if any(z[key] for z in pred.values())}
                first[te] = regions[te,:,0]
                ranked[te] = first[te]
                adjusted[te] = first[te]
                for key,ab in vf.refine(edge,rows,ix,selected).items():
                    ranked[key] = ix[selected[key],3:]
                    adjusted[key] = ab
                print(arm,split,k,round(time.perf_counter()-start),flush=True)
            if not np.all(seen==1):
                raise ValueError("Unexpected coverage")
            if arm=="base":
                label = {(42,):"control-pair-union-42",(42,137,2026):"control-pair-42-137-2026"}[tuple(seeds)]
                with np.load(root/f"oof-{label}-{split}.npz") as original:
                    np.testing.assert_array_equal(pred["plain"],original["control_CDE"])
            report.setdefault(split,{})[arm] = result = {}
            for name,output in pred.items():
                entry = describe(rows,y,output,novel)
                entry.update(thresholds=thresholds[name],vs_plain=delta(rows,y,output,pred["plain"]),
                             first=evidence(rows,y,output,first),ranked=evidence(rows,y,output,ranked),
                             refined=evidence(rows,y,output,adjusted))
                if arm!="base":
                    with np.load(dest/f"pred-base-{split}.npz") as old:
                        entry["vs_base"] = delta(rows,y,output,old[name])
                result[name] = entry
                print(name,*(round(entry[key]*100,3) for key in ("micro","neg","neu")),
                      "exact",*(round(entry[key]["end_to_end"]["exact_f1"]*100,2)
                                for key in ("first","ranked","refined")),flush=True)
            np.savez_compressed(dest/f"pred-{arm}-{split}.npz",**pred,first=first,ranked=ranked,adjusted=adjusted)
            if arm=="random" and "contrast" in report[split]:
                with np.load(dest/f"pred-contrast-{split}.npz") as z:
                    for name in NAMES:
                        report[split]["contrast"][name]["vs_random"] = delta(rows,y,z[name],pred[name])
            dump(dest/"scores.json",report)


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--arms",nargs="+",choices=MODES,default=MODES)
    parser.add_argument("--seeds",nargs="+",type=int,default=[42])
    args = parser.parse_args()
    run(args.arms,args.seeds)
