"""P17/P20. Keep blind tasks independent of model training and score display."""

import sys, random, re
from pathlib import Path
from collections import Counter
from annotation.g41b import (
    ROOT,
    DIR,
    DOC as BEFORE,
    DATA as B,
    load,
    sha,
    locked,
    unique_mask,
    samples,
    batch,
    tagged,
    checked,
    parse_tags,
    private,
)
from annotation.g41b_verify import labeled
from annotation.g41b_return import rows as previous
from evaluation.g41b_features import cohort, corrected

DATA = ROOT / "data/gate5"
EXP = ROOT / "experiments/gate5"
DOC = BEFORE.parent / "Gate5"
GROUPS = ("skin", "makeup", "hair")


def training():
    rows, d, y, known, ai, _ = cohort()
    old = known + ai + corrected()
    extra = old + tagged("train") + labeled()
    if len(old) != 270 or len(extra) != 499:
        raise ValueError("cohort")
    return rows, d, y, extra


def nonoverlap(a, b):
    for k in ("product", "family", "id"):
        if {r[k] for r in a} & {r[k] for r in b}:
            raise ValueError(k)


def split():
    DATA.mkdir(exist_ok=True)
    EXP.mkdir(exist_ok=True)
    path = DIR / "reserve.json"
    expected = load(DOC.parent / "Gate3R/split.json")["sha256"]["reserve"]
    if sha(path) != expected:
        raise ValueError("reserve")
    laz = load(path)
    if len(laz) != 334 or len({r["family"] for r in laz}) != 18:
        raise ValueError("count")
    dev, _, _, aux = training()
    train = dev + aux
    prior = batch("blind")
    known = {r["id"] for r in prior}
    pool = [
        r
        for r in samples()
        if r["family"] in {x["family"] for x in prior} and r["id"] not in known
    ]
    rng = random.Random(520)
    rng.shuffle(pool)
    tiki = []
    for group in GROUPS:
        lines = sorted({r["family"] for r in pool if r["group"] == group})
        rng.shuffle(lines)
        queues = [[r for r in pool if r["family"] == k] for k in lines]
        seq = [q[i] for i in range(max(map(len, queues))) for q in queues if i < len(q)]
        tiki += seq[:30]
    rng.shuffle(tiki)
    nonoverlap(train, laz + tiki)
    nonoverlap(laz, tiki)
    if len({r["id"] for r in train + laz + tiki + prior + previous()}) != len(
        train + laz + tiki + prior + previous()
    ):
        raise ValueError("Duplicate ID")
    if {r["id"] for r in tiki} & {r["id"] for r in batch("other") + batch("train")}:
        raise ValueError("old Tiki")
    report = dict(
        plan=sha(DOC / "PLAN.md"),
        reserve=expected,
        script=sha(Path(__file__)),
        train=len(train),
        subsets={},
    )
    history = (
        train
        + prior
        + previous()
        + load(B.parent / "gate41/challenge.json")
        + load(B.parent / "gate41/blind.json")
        + load(B.parent / "gate4/holdout.json")
    )
    for name, part in [("p17", laz), ("p20", tiki)]:
        keep = unique_mask([r["text"] for r in history + part])[len(history) :].tolist()
        dest = DATA / (name + ".json")
        locked(dest, part)
        locked(DATA / (name + "_keep.json"), keep)
        report["subsets"][name] = dict(
            sha=sha(dest),
            keep=sha(DATA / (name + "_keep.json")),
            n=len(part),
            groups=dict(Counter(r["group"] for r in part)),
            families=len({r["family"] for r in part}),
            near=keep.count(False),
            privacy=sum(private(r["text"]) for r in part),
        )
        if report["subsets"][name]["privacy"]:
            raise ValueError("privacy")
        history += part
    locked(DOC / "split.json", report)
    print(report["subsets"])


def subset(name):
    p = DATA / (name + ".json")
    meta = load(DOC / "split.json")
    if sha(p) != meta["subsets"][name]["sha"] or sha(DOC / "PLAN.md") != meta["plan"]:
        raise ValueError("changed")
    return load(p)


def frozen():
    info = load(DOC / "frozen.json")
    if (
        sha(EXP / "external.npz") != info["predictions"]
        or sha(DOC / "split.json") != info["split"]
    ):
        raise ValueError("freeze")
    return info


def labels(name):
    frozen()
    items = subset(name)
    spec = DATA / (name + ".txt")
    result = []
    for i, line in enumerate(spec.read_text(encoding="utf8").splitlines()):
        n, code = line.split(" ", 1)
        if int(n) != i:
            raise ValueError(i)
        r = items[i]
        try:
            a = parse_tags(r["text"], code)
            checked(r, a["tags"])
        except Exception as exc:
            raise ValueError(f"{i}: {exc}") from exc
        result.append(dict(**r, **a, source="codex_contextual_gate5", blind=True))
    if len(items) != len(result):
        raise ValueError("incomplete")
    path = DATA / (name + "_tags.json")
    locked(path, result)
    meta = dict(
        batch=sha(DATA / (name + ".json")),
        tags=sha(path),
        spec=sha(spec),
        spans=sum(len(r["tags"]) for r in result),
        kinds=dict(Counter(r["kind"] for r in result)),
        support=dict(
            Counter(
                s
                for r in result
                for a, s in {(t["aspect"], t["sent"]) for t in r["tags"]}
            )
        ),
    )
    locked(DOC / (name + "_labels.json"), meta)
    return result


if __name__ == "__main__":
    name = sys.argv[1]
    if name == "split":
        split()
    elif len(sys.argv) > 2:
        frozen()
        start, stop = map(int, sys.argv[2:4])
        for j, r in enumerate(subset(name)[start:stop], start):
            print(j, r["group"][0], re.sub(r"\s+", " ", r["text"]))
    else:
        print(len(labels(name)))
