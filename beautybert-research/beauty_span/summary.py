"""Check the private matrices and export aggregate metrics only."""
import json
from collections import Counter
from pathlib import Path
import numpy as np
from beauty.core import truth,metrics,mask,sha
from beauty_oof.blocks import ROOT,blocks
from beauty_oof.candidate import SEEDS
from beauty_span.inputs import input_dir
from beauty_span.labels import WORK,read,dump,additions,current
from beauty_span.train import MODES,check,setup,getpath
from beauty_span.evaluate import NAMES,evidence


def verify(dest,arms,rows):
    report = read(dest/"scores.json")
    y,m = truth(rows),mask(rows)
    for split in ("42","137"):
        for arm in arms:
            with np.load(dest/f"pred-{arm}-{split}.npz") as z:
                for name in NAMES:
                    expected = report[split][arm][name]
                    pred = z[name]
                    if pred.dtype!=bool or np.any(pred&~m):
                        raise ValueError("Invalid predictions")
                    for k,v in metrics(y,pred).items():
                        if abs(expected[k]-v)>1e-10:
                            raise ValueError((split,arm,name,k))
                    for key in ("first","ranked","adjusted"):
                        value = expected["refined" if key=="adjusted" else key]
                        if evidence(rows,y,pred,z[key])!=value:
                            raise ValueError((split,arm,name,key))
    return report


def main():
    root,folder,rows,groups = setup()
    p,_ = current()
    report = dict(progress=dict(done=p["done"],total=p["total"],batches=[
        dict(n=b["count"],excluded=b["excluded"]) for b in p["batches"]]),
        labels={},training={},package={},source={})
    for name,items in additions().items():
        report["labels"][name] = dict(n=len(items),groups=Counter(r["group"] for r in items),
            sources=Counter(r["source"] for r in items),kinds=Counter(r["kind"] for r in items),
            family_count=len({r["family"] for r in items}),
            pairs=truth(items).reshape(-1,3).sum(0).tolist(),spans=sum(len(r["tags"]) for r in items))
    for arm,rs in groups.items():
        logs,counts = [],[]
        parts = list(blocks(rows,rs))
        for part in parts:
            ids = check(rs,part)
            with np.load(getpath(root,folder,arm,42,part)) as f:
                for k,v in ids.items():
                    np.testing.assert_array_equal(f[k],v)
                logs.append(json.loads(str(f["log"])))
            outer = next(q for q in parts if q[:2]==part[:2] and q[2]=="out")
            held = {rs[i]["family"] for i in outer[4]}
            if held & {rs[i]["family"] for i in np.r_[part[3],part[5]]}:
                raise ValueError("Nested family leak")
            if part[2]=="out":
                counts.append(int((ids["fit"]>=len(groups["base"])).sum()))
        if arm!="both":
            for seed in SEEDS[1:]:
                for part in parts:
                    ids = check(rs,part)
                    with np.load(getpath(root,folder,arm,seed,part)) as f:
                        for k,v in ids.items():
                            np.testing.assert_array_equal(f[k],v)
                        logs.append(json.loads(str(f["log"])))
        report["training"][arm] = dict(n=len(rs),blocks=len(logs),added_in_outer_fit=counts,
                seconds=sum(l["seconds"] for l in logs))
    report["screen"] = verify(input_dir(folder,[42]),MODES,rows)
    report["ensemble"] = verify(input_dir(folder,SEEDS),["base","contrast","random"],rows)
    for path in sorted(Path(__file__).parent.glob("*.py")):
        report["source"][path.name] = sha(path)
    cfg = read(WORK/"candidate"/"config.json")
    smoke = read(WORK/"candidate"/"smoke.json")
    report["package"] = dict(threshold=cfg["threshold"],proposals=cfg["proposals"],
        positive=cfg["positive"],reload=smoke["reload"],exact=sum(z["match"] for z in smoke["cases"]),
        cases=len(smoke["cases"]),neural_rows=cfg["neural_rows"])
    doc = ROOT.parent/"docs"/"beautybert"/"Corpus"/"SPAN-results.json"
    dump(doc,report)
    print(doc,report["labels"],report["training"])
    for stage in ("screen","ensemble"):
        exp = report[stage]
        for arm in exp["42"]:
            for name in NAMES:
                def mean(k):
                    return round(50*sum(exp[n][arm][name][k] for n in ("42","137")),3)
                print(stage,arm,name,*(mean(k) for k in ("micro","neg","neu","macro_aspect","macro_sent")))


if __name__=="__main__":
    main()
