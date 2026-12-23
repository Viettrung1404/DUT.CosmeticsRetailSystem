"""Export reviewable aggregates, without texts, family keys, IDs or predictions."""
import json
from pathlib import Path

import numpy as np
from beauty.core import truth,metrics
from beauty_oof.blocks import data,directory,ROOT,DEST,sha
from beauty_oof.candidate import folder
from beauty_oof.audit_v1 import audit

DOC = ROOT.parent/"docs"/"beautybert"/"Corpus"


def read(p):
    return json.loads(p.read_text(encoding="utf-8-sig"))


def main():
    rows,_ = data()
    y = truth(rows)
    root = directory()
    result = dict(v1=audit(ROOT),checks=read(DEST/"checks.json"),
                  blind=read(DEST/"blind-compare.json")["summary"],experiments={},
                  context=read(root/"context.json"),conflicts=read(root/"conflicts.json"),packages={})
    if json.loads(json.dumps(result["v1"]))!=read(DEST/"audit.json"):
        raise ValueError("Audit different from original run")
    for label in ("control-pair-union-42","control-pair-42-137-2026"):
        results = read(root/f"results-{label}.json")
        for seed in ("42","137"):
            with np.load(root/f"oof-{label}-{seed}.npz") as z:
                for k,item in results[seed].items():
                    actual = metrics(y,z[k])
                    if any(abs(v-item[n])>1e-9 for n,v in actual.items()):
                        raise ValueError((label,seed,k))
        result["experiments"][label] = results
    for mode in ("control","pair"):
        d = root/folder(mode)
        cfg = read(d/"config.json")
        smoke = read(d/"smoke.json")
        result["packages"][mode] = dict(variant=cfg["variant"],threshold=cfg["threshold"],
                training=cfg["training"],synthetic_exact=sum(c["match"] for c in smoke["cases"]),
                synthetic_total=len(smoke["cases"]),reload=smoke["reload"])
    for split in ("42","137"):
        with np.load(root/f"context-{split}.npz") as d:
            if metrics(y,d["pred"])["micro"]!=result["context"][split]["micro"]:
                raise ValueError("Context mismatch")
    result["source"] = {f.name:sha(f) for f in sorted((ROOT/"beauty_oof").glob("*.py"))}
    result["manifest"] = root.name
    result["neural"] = {}
    for mode in ("control","pair","union"):
        logs = []
        for f in sorted(root.glob(f"{mode}-*.npz")):
            with np.load(f) as d:
                logs.append(json.loads(str(d["log"])))
        if len(logs)!=(24 if mode=="union" else 72):
            raise ValueError("Training block count")
        result["neural"][mode] = dict(blocks=len(logs),seconds=sum(v["seconds"] for v in logs),
                                      peak_torch_mb=max(v["vram_mb"] for v in logs))
    target = DOC/"OOF-results.json"
    target.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n",encoding="utf8")
    print(target,result["neural"],result["packages"])
    for seed,v in result["experiments"]["control-pair-42-137-2026"].items():
        e = v["control_CDE"]
        print(seed,e["vs_control"],e["vs_locked"],e["evidence"])
        print({s:round(e["slices"][s]["micro"]*100,2) for s in ("tiki","lazada","multi","novel","opposite")})


if __name__=="__main__":
    main()
