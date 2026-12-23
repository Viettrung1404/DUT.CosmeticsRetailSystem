"""Tiki replication. Only public product metadata and content enter the pipeline."""

import csv, io, zipfile, re, random, unicodedata, sys
from pathlib import Path
from collections import Counter
from annotation.g41 import (
    ROOT,
    DIR,
    DATA as OLD,
    load,
    locked,
    sha,
    key,
    private,
    unique_mask,
    digest,
    parse_tags,
    checked,
    rank,
)

DATA = ROOT / "data/g41b"
DOC = ROOT.parent / "docs/beautybert/Gate41B"
EXP = ROOT / "experiments/g41b"
ARCHIVE = "55d1d4708bfc2f13729f80c6b358f754db5ff18b8d75d18afa1b32e71728e793"
CATALOG = "29fcbc53ec295b3b5191cd21c40868a28b4eee7eae662a10b9d84d9482d2f6ce"
PRODUCTS = {
    "skin": [
        (46, 17, 44, 47),
        (49,),
        (52,),
        (53,),
        (55, 56),
        (59,),
        (61, 63),
        (65,),
        (68, 73),
        (70,),
        (74,),
        (76,),
        (77,),
        (78,),
        (79,),
        (80,),
        (81,),
        (84, 93),
        (94,),
        (96,),
        (111,),
        (112,),
    ],
    "hair": [(60,), (67,), (71,), (87, 100, 107, 124), (97,), (99,), (101,), (117,)],
    "makeup": [(58,), (64,), (66, 72, 83), (75,), (88,), (91,), (120,)],
}


def archive():
    path = DATA / "6.zip"
    if sha(path) != ARCHIVE:
        raise ValueError("Tiki snapshot")
    dest = DATA / "catalog.json"
    if not dest.exists():
        store = {}
        with zipfile.ZipFile(path) as z, z.open("labelled_dataset.csv") as f:
            for row in csv.reader(io.TextIOWrapper(f, encoding="utf8")):
                pid, t, v, i = (
                    row[0],
                    unicodedata.normalize("NFC", row[1].lower()),
                    row[2],
                    row[8],
                )
                if len(v.strip()) >= 22 and re.search(
                    r"\b(?:dầu gội|son|lipice|son dưỡng|kem dưỡng|serum|sữa rửa mặt|kem chống nắng|dưỡng môi|lipstick|shampoo|dưỡng da mặt)\b",
                    t,
                ):
                    store.setdefault(pid, dict(title=t, rows=[]))["rows"].append((v, i))
        import json

        dest.write_text(json.dumps(store, ensure_ascii=False), encoding="utf8")
    if sha(dest) != CATALOG:
        raise ValueError("Catalog changed")
    return list(load(dest).items())


def samples():
    items = archive()
    prior = [
        r["text"]
        for name in (
            ROOT / "data/pilot.json",
            DIR / "eligible.json",
            OLD / "blind.json",
            OLD / "challenge.json",
        )
        for r in load(name)
    ]
    options = []
    for g, lines in PRODUCTS.items():
        for line in lines:
            for i in line:
                pid, item = items[i]
                for t, rid in item["rows"]:
                    t = unicodedata.normalize("NFC", t.strip())
                    if (
                        not 22 <= len(t) <= 280
                        or private(t)
                        or "@" in t
                        or len(key(t)) < 12
                    ):
                        continue
                    options.append(
                        dict(
                            id=digest("tiki:" + str(rid))[:20],
                            family="tiki:" + str(line[0]),
                            group=g,
                            product="tiki:" + pid,
                            text=t,
                        )
                    )
    rng = random.Random(410)
    rng.shuffle(options)
    keep = unique_mask(prior + [r["text"] for r in options])[len(prior) :]
    pool = [r for r, k in zip(options, keep) if k]
    return pool


def partition():
    EXP.mkdir(exist_ok=True, parents=True)
    pool = samples()
    rng = random.Random(410)
    blind = []
    train = []
    remaining = []
    stats = {}
    for g in PRODUCTS:
        opts = [r for r in pool if r["group"] == g]
        n = Counter(r["family"] for r in opts)
        held = rng.sample(sorted(k for k, v in n.items() if v >= 5), 4)
        for k in held:
            blind.extend(rng.sample([r for r in opts if r["family"] == k], 5))
        source = [r for r in opts if r["family"] not in held]
        rng.shuffle(source)

        def priority(r):
            t = r["text"].lower()
            s = re.findall(
                r"\b(?:nhưng|hơi|tạm|bình thường|khá|tuy nhiên|chưa|khó|ko|k|lỏng|sệt|đặc|phải|bóng|trung bình|chỉ|màu|nồng|khô|rít|ngứa|gàu|rụng|dính|bết|bị|cay|không|trôi|ít|tệ|rát|đắt|nặng|nứt|mắc|hắc|kém|mỏng|gel|dạng|\d+k)\b",
                t,
            )
            return (min(4, len(set(s))) + rank(r) / 3) / (1 + len(t) / 290)

        source.sort(key=priority, reverse=True)
        train += source[:50]
        remaining += source[50:]
        stats[g] = dict(
            available=len(opts),
            families=len(n),
            train=min(50, len(source)),
            other=max(0, len(source) - 50),
        )
    rng.shuffle(blind)
    evidence = dict(
        source=ARCHIVE,
        catalog=CATALOG,
        seed=410,
        plan=sha(DOC / "PLAN.md"),
        script=sha(Path(__file__)),
        stats=stats,
        batches={},
    )
    for key in ["family", "product", "id"]:
        if {r[key] for r in train + remaining} & {r[key] for r in blind}:
            raise ValueError(key)
    for name, rows in [("train", train), ("blind", blind), ("other", remaining)]:
        if len({r["id"] for r in rows}) != len(rows):
            raise ValueError(name)
        dest = DATA / (name + ".json")
        locked(dest, rows)
        evidence["batches"][name] = dict(
            sha=sha(dest), n=len(rows), families=len({r["family"] for r in rows})
        )
    locked(DOC / "split.json", evidence)
    print(stats)


def batch(name):
    p = DATA / (name + ".json")
    split = load(DOC / "split.json")
    if sha(p) != split["batches"][name]["sha"] or sha(DOC / "PLAN.md") != split["plan"]:
        raise ValueError(name)
    return load(p)


def access(name):
    if name == "blind":
        f = load(DOC / "frozen.json")
        if f["batch"] != sha(DATA / "blind.json") or f["predictions"] != sha(
            EXP / "predictions.npz"
        ):
            raise ValueError("Not frozen")
    if name not in ("train", "blind"):
        raise ValueError("Not a label batch")


def tagged(name):
    access(name)
    rows = batch(name)
    spec = DATA / (name + ".txt")
    out = []
    for i, line in enumerate(spec.read_text(encoding="utf8").splitlines()):
        n, s = line.split(" ", 1)
        if int(n) != i:
            raise ValueError(i)
        try:
            r = rows[i]
            a = parse_tags(r["text"], s)
            checked(r, a["tags"])
        except Exception as e:
            raise ValueError(f"row {i}: {e}") from e
        out.append(
            dict(**r, **a, source="codex_contextual_tiki", blind=name == "blind")
        )
    if len(out) != len(rows):
        raise ValueError("Incomplete")
    path = DATA / (name + "_tags.json")
    locked(path, out)
    meta = dict(
        batch=sha(DATA / (name + ".json")),
        spec=sha(spec),
        tags=sha(path),
        support=dict(
            Counter(
                c for r in out for a, c in {(t["aspect"], t["sent"]) for t in r["tags"]}
            )
        ),
        kinds=dict(Counter(r["kind"] for r in out)),
        spans=sum(len(r["tags"]) for r in out),
    )
    locked(DOC / (name + ".json"), meta)
    return [r for r in out if r["kind"] != "hard"]


if __name__ == "__main__":
    name = sys.argv[1]
    if name == "split":
        partition()
    elif len(sys.argv) > 2:
        access(name)
        l, h = map(int, sys.argv[2:4])
        for i, r in enumerate(batch(name)[l:h], l):
            print(i, r["group"][0], re.sub(r"\s+", " ", r["text"]))
    else:
        print(len(tagged(name)), load(DOC / (name + ".json")))
