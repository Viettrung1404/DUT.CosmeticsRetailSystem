"""Exploratory postprocessing of competing labels on the same evidence."""
import json
import numpy as np
from beauty.core import truth, CLASSES, folds, metrics
from beauty_oof.audit_v1 import paired
from beauty_oof.blocks import directory,data
from beauty_oof.candidate import SEEDS
from beauty_oof.local import regions


def conflicting_spans(a,b):
    return max(0,min(a[1],b[1])-max(a[0],b[0])) >= .5*min(a[1]-a[0],b[1]-b[0])


def filter_row(text,p,b,t):
    q = p.copy()
    chosen = {}
    for j,rank,l,r,a,end in regions(text,b,t*p[None,:]):
        if rank==0:
            chosen[j] = (a,end)
    for j in sorted(chosen,key=lambda j:-t[:,j].max()):
        if not q[j]:
            continue
        for k in chosen:
            if (j//3==k//3 and t[:,j].max()>t[:,k].max()
                    and conflicting_spans(chosen[j],chosen[k])):
                q[k] = False
    return q


def main():
    root = directory()
    rows,_ = data()
    y = truth(rows)
    result = {}
    with np.load(root/"bounds.npz") as d:
        bounds = np.split(d["bounds"],np.cumsum(d["lengths"])[:-1])
    for split in (42,137):
        with np.load(root/f"oof-control-pair-42-137-2026-{split}.npz") as f:
            p = f["control_CDE"]
        q = p.copy()
        for k,(_,te) in enumerate(folds(rows,split)):
            tokens = 0.
            for seed in SEEDS:
                with np.load(root/f"control-{seed}-{split}-{k}-out.npz") as f:
                    np.testing.assert_array_equal(te,f["te"])
                    tokens += f["tokens"].astype("f")/len(SEEDS)
            start = 0
            for i in te:
                end = start+len(bounds[i])
                if p[i].reshape(19,3).sum(1).max()>1:
                    q[i] = filter_row(rows[i]["text"],p[i],bounds[i],tokens[start:end])
                start = end
            if start!=len(tokens):
                raise ValueError("Token mismatch")
        same = (y[:,::3]&y[:,1::3]).any(1)
        result[split] = dict(**metrics(y,q),lost=int((y&p&~q).sum()),removed=int((~y&p&~q).sum()),
            opposite=metrics(y[same],q[same])["micro"],
            delta=paired(*(v.reshape(-1,19,3) for v in (y,q,p)),rows))
    print(result)
    (root/"conflicts.json").write_text(json.dumps(result,indent=2))


if __name__=="__main__":
    main()
