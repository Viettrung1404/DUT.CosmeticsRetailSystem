"""Independent cross-checks for the review, using only the training snapshot."""
from collections import Counter
import json

import numpy as np
from beauty.core import ASPECTS, CLASSES, OUT, inherited, metrics, truth, f1
from beauty.phrases import grams as old_grams
from beauty_oof.audit_v1 import audit
from beauty_oof.blocks import ROOT, DEST, directory, data
from beauty_oof.local import shared_mask, safe_rules, grams


def lengths(rs,root):
    from transformers import PhobertTokenizer
    from pyvi import ViTokenizer
    from evaluation.context import offsets
    from beauty.features import BACKBONE
    tokenizer = PhobertTokenizer.from_pretrained(BACKBONE,local_files_only=True)
    with np.load(root/"bounds.npz") as f:
        sizes = f["lengths"]
    clipped = saturated = 0
    for i in np.flatnonzero(sizes==254):
        saturated += 1
        text = rs[i]["text"]
        seg = ViTokenizer.tokenize(text)
        try:
            list(offsets(text,seg))
        except ValueError:
            seg = " ".join(text.split())
        clipped += int(sum(len(tokenizer.tokenize(w)) for w in seg.split())>254)
    return dict(at_limit=saturated,truncated=clipped)


def verify():
    rows,rs = data()
    root = directory()
    original = audit(ROOT)
    y = truth(rows)
    shared = shared_mask(rows)
    extra = rs[len(rows):]
    info = dict(coverage=json.loads((root/"coverage.json").read_text()),lengths=lengths(rs,root),
                extra_groups=Counter(r["group"] for r in extra),
                extra_sources=Counter(r["source"] for r in extra),
                extra_new_families=len({r["family"] for r in extra}-{r["family"] for r in rows}),
                shared_gold=int((y&shared).sum()))
    examples = [dict(text="Rửa sạch",group=g) for g in ("skin","hair","body")]
    mock = np.zeros((3,57))
    j = CLASSES.index(("clean","pos"))
    mock[:,j] = .95
    info["checks"] = dict(legacy=inherited(examples,mock)[:,j].tolist(),
                          current=safe_rules(examples,mock)[:,j].tolist(),
                          crossed_before="không thơm" in old_grams("không. Thơm"),
                          crossed_after="không thơm" in grams("không. Thơm"))
    errors = np.zeros(len(ASPECTS),int)
    for seed,report in original.items():
        with np.load(OUT/f"aug-3-{seed}.npz") as z:
            p = z["phrase_global"]
        stats = metrics(y,p)
        for key in ("tp","fp","fn","micro"):
            if abs(stats[key]-report["overall"][key])>1e-10:
                raise ValueError("Independent metric mismatch")
        errors += (y!=p).reshape(-1,19,3).sum((0,2))
        info[str(seed)] = dict(**stats,compatible_f1=float(f1(y&shared,p&shared)))
    info["errors_by_aspect"] = dict(zip(ASPECTS,map(int,errors)))
    (DEST/"checks.json").write_text(json.dumps(info,indent=2))
    print(json.dumps(info,indent=2))


if __name__=="__main__":
    verify()
