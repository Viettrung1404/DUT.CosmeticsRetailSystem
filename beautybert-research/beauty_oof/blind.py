"""Separate one-batch consistency check. Never apply changes to training labels."""
import json
import random
import sys
from collections import Counter
import numpy as np
from beauty.core import OUT, CLASSES, truth, metrics, mask
from beauty_oof.blocks import data, DEST


def queue(rows):
    rng = random.Random(20261222)
    y = truth(rows)
    wrong = []
    for split in (42,137):
        with np.load(OUT/f"aug-3-{split}.npz") as f:
            wrong.append(f["phrase_global"]!=y)
    recurring = (wrong[0]&wrong[1]).any(1)
    random_ids = rng.sample(range(len(rows)),12)
    hard_ids = rng.sample([int(i) for i in np.flatnonzero(recurring) if i not in random_ids],12)
    combined = [(i,"random") for i in random_ids]+[(i,"recurring") for i in hard_ids]
    rng.shuffle(combined)
    return combined


def main():
    rows,_ = data()
    batch = queue(rows)
    if len(sys.argv)==1:
        for j,(i,_) in enumerate(batch):
            print(j,rows[i]["group"],json.dumps(rows[i]["text"],ensure_ascii=False))
        return
    if sys.argv[1:]!=["compare"]:
        raise ValueError("Expected compare")
    answers = (DEST/"blind.txt").read_text(encoding="utf-8-sig").splitlines()
    recs = []
    for j,((i,group),answer) in enumerate(zip(batch,answers,strict=True)):
        r = rows[i]
        idx,*parts = answer.split("|")
        if int(idx)!=j:
            raise ValueError(idx)
        tags = []
        for part in parts:
            a,s,excerpt = part.split(" ",2)
            if not mask([r])[0,CLASSES.index((a,s))] or excerpt not in r["text"]:
                raise ValueError((j,part))
            start = r["text"].index(excerpt)
            tags.append(dict(aspect=a,sent=s,start=start,end=start+len(excerpt)))
        recs.append(dict(index=i,sample=group,tags=tags))
    def spans(row):
        return Counter((t["aspect"],t["sent"],t["start"],t["end"]) for t in row["tags"])
    stats = {}
    for group in ("random","recurring"):
        p = [r for r in recs if r["sample"]==group]
        y = [rows[r["index"]] for r in p]
        a,b = truth(y),truth(p)
        stats[group] = dict(n=len(y),equal_pairs=int((a==b).all(1).sum()),
                            equal_spans=sum(spans(i)==spans(j) for i,j in zip(y,p)),
                            micro=metrics(a,b)["micro"])
    (DEST/"blind-compare.json").write_text(json.dumps(dict(progress=len(recs),summary=stats,
                                                           readings=recs),indent=2))
    print(stats)


if __name__=="__main__":
    main()
