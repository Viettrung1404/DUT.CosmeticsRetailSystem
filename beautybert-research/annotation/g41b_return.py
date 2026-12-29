"""One prospective study back on the original platform. No Tiki test labels."""

from pathlib import Path
import sys, random, re, unicodedata
from collections import Counter
from annotation.g41b import (
    DIR,
    ROOT,
    DOC,
    DATA,
    EXP,
    OLD,
    load,
    sha,
    locked,
    private,
    unique_mask,
    digest,
    key,
    parse_tags,
    checked,
    batch,
)
from annotation.g41 import LINES, SOURCE
from annotation.g41b_verify import labeled

LISTS = {
    "skin": [360, 369, 400, 407, 410],
    "hair": [19, 33, 94],
    "makeup": [224, 236, 243, 294, 303],
}


def partition():
    path = ROOT / "data/audit/lazada.json"
    if sha(path) != SOURCE:
        raise ValueError("snapshot")
    raw = load(path)
    used = (
        set(sum(LINES.values(), []))
        | {r["index"] for r in load(ROOT / "data/pilot.json")}
        | {270, 278}
    )
    ids = {raw[i]["product_id"] for i in used}
    prior = [
        r["text"]
        for p in (
            ROOT / "data/pilot.json",
            DIR / "eligible.json",
            OLD / "challenge.json",
            OLD / "blind.json",
            DATA / "train.json",
            DATA / "verify.json",
            DATA / "blind.json",
        )
        for r in load(p)
    ]
    pool = []
    rng = random.Random(410)
    for g, lines in LISTS.items():
        for i in lines:
            pid = raw[i]["product_id"]
            if i in used or pid in ids:
                raise ValueError(i)
            ids.add(pid)
            for v in raw[i]["reviews"]:
                t = unicodedata.normalize("NFC", v["comment"] or "").strip()
                if (
                    not 22 <= len(t) <= 280
                    or private(t)
                    or "@" in t
                    or len(key(t)) < 12
                ):
                    continue
                uid = digest(SOURCE + str(pid) + str(v["review_id"]) + t)[:20]
                pool.append(
                    dict(id=uid, group=g, product=pid, family=pid, index=i, text=t)
                )
    rng.shuffle(pool)
    keep = unique_mask(prior + [r["text"] for r in pool])[len(prior) :]
    pool = [r for r, ok in zip(pool, keep) if ok]
    capacities = {
        i: sum(r["index"] == i for r in pool) for i in sum(LISTS.values(), [])
    }
    n = min(
        sum(min(capacities[i], 30 // len(lines)) for i in lines)
        for lines in LISTS.values()
    )
    selected = []
    for lines in LISTS.values():
        order = lines.copy()
        rng.shuffle(order)
        parts = {
            i: [r for r in pool if r["index"] == i][: 30 // len(lines)] for i in order
        }
        selected += [
            parts[i][j] for j in range(10) for i in order if len(parts[i]) > j
        ][:n]
    rng.shuffle(selected)
    if len(selected) != 3 * n or len(set(r["id"] for r in selected)) != 3 * n or n < 20:
        raise ValueError("coverage")
    locked(DATA / "return.json", selected)
    locked(
        DOC / "return_split.json",
        dict(
            source=SOURCE,
            code=sha(Path(__file__)),
            plan=sha(DOC / "RETURN.md"),
            batch=sha(DATA / "return.json"),
            groups=dict(Counter(r["group"] for r in selected)),
            families=len({r["family"] for r in selected}),
            per_item={str(i): v for i, v in capacities.items()},
        ),
    )


def rows():
    meta = load(DOC / "return_split.json")
    if meta["plan"] != sha(DOC / "RETURN.md") or meta["batch"] != sha(
        DATA / "return.json"
    ):
        raise ValueError("snapshot")
    return load(DATA / "return.json")


def access():
    meta = load(DOC / "return_frozen.json")
    if meta["predictions"] != sha(EXP / "return_predictions.npz") or meta[
        "split"
    ] != sha(DOC / "return_split.json"):
        raise ValueError("freeze")


def tags():
    access()
    source = rows()
    path = DATA / "return.txt"
    out = []
    for i, line in enumerate(path.read_text(encoding="utf8").splitlines()):
        j, s = line.split(" ", 1)
        if i != int(j):
            raise ValueError(i)
        try:
            a = parse_tags(source[i]["text"], s)
            checked(source[i], a["tags"])
        except Exception as err:
            raise ValueError(f"{i}: {err}") from err
        out.append(dict(**source[i], **a, source="codex_contextual_return", blind=True))
    if len(out) != len(source):
        raise ValueError("incomplete")
    locked(DATA / "return_tags.json", out)
    locked(
        DOC / "return_tags.json",
        dict(
            tags=sha(DATA / "return_tags.json"),
            spec=sha(path),
            kinds=dict(Counter(r["kind"] for r in out)),
            support=dict(
                Counter(
                    c
                    for r in out
                    for a, c in {(t["aspect"], t["sent"]) for t in r["tags"]}
                )
            ),
        ),
    )
    return out


if __name__ == "__main__":
    if sys.argv[1] == "split":
        partition()
    elif sys.argv[1] == "show":
        access()
        l, h = map(int, sys.argv[2:4])
        for j, r in enumerate(rows()[l:h], l):
            print(j, r["group"][0], re.sub(r"\s+", " ", r["text"]))
    else:
        print(len(tags()))
