"""One manually checked listing per family. Stable indices only for the pinned snapshot."""

import hashlib
import json
import random
import re
from collections import Counter, defaultdict
from difflib import SequenceMatcher

from audit import data, docs, key, privacy, root, sha

families = {
    "hair": [
        0,
        3,
        4,
        5,
        9,
        12,
        13,
        14,
        17,
        20,
        22,
        30,
        31,
        35,
        40,
        81,
        87,
        89,
        95,
        101,
    ],
    "makeup": [
        214,
        215,
        217,
        222,
        223,
        226,
        227,
        246,
        247,
        251,
        253,
        256,
        268,
        271,
        275,
        288,
        297,
        298,
        301,
        302,
    ],
    "skin": [
        313,
        315,
        316,
        317,
        318,
        319,
        354,
        356,
        361,
        362,
        366,
        372,
        375,
        381,
        383,
        391,
        392,
        396,
        399,
        413,
    ],
}


def select():
    raw = (data / "lazada.json").read_bytes()
    assert hashlib.sha256(raw).hexdigest() == sha
    products = json.loads(raw)
    rng = random.Random(42)
    pools = defaultdict(list)
    rows = json.loads((root / "data/pool.json").read_bytes())
    rng.shuffle(rows)
    selected = []
    for r in rows:
        i = r["index"]
        if i not in families[r["group"]]:
            continue
        assert r["product"] == products[i]["product_id"]
        t = r["text"]
        if (
            not 22 <= len(t) <= 280
            or privacy.search(t)
            or re.search(r"\d{5}|(?:\d\D{0,2}){7}|[<>]|[\x00-\x08]", t)
        ):
            continue
        r["family"] = r["product"]
        pools[i].append(r)
    # Include difficult reviews early, keep annotation blind to the sampling reason.
    hard = re.compile(
        r"hơi khô|nhanh trôi|dễ trôi|nồng|hơi rít|bết|không hiệu quả|hơi dính|thất vọng|không hợp|hơi đắt|nhưng|tuy nhiên",
        re.I,
    )
    for a in pools.values():
        a.sort(key=lambda r: not hard.search(r["text"]))
    assert all(len(pools[i]) >= 3 for ids in families.values() for i in ids)
    keys = []
    for turn in range(5):
        order = {g: rng.sample(ids, len(ids)) for g, ids in families.items()}
        for j in range(20):
            for g in ["skin", "makeup", "hair"]:
                opts = pools[order[g][j]]
                while opts:
                    r = opts.pop(0)
                    k = key(r["text"])
                    if any(
                        SequenceMatcher(None, k, x, autojunk=False).ratio() >= 0.9
                        for x in keys
                        if abs(len(k) - len(x)) <= len(k) * 0.24
                    ):
                        continue
                    keys.append(k)
                    selected.append(r)
                    break
    assert len({r["family"] for r in selected}) == 60 and len(selected) >= 180
    b = json.dumps(selected, ensure_ascii=False).encode()
    (root / "data/pilot.json").write_bytes(b)
    report = {
        "sha256": hashlib.sha256(b).hexdigest(),
        "groups": Counter(r["group"] for r in selected),
        "families": 60,
        "selection": "one listing per family, 5 shuffled passes, contrastive phrases first, not prevalence",
    }
    print(report)
    (docs / "selection.json").write_text(json.dumps(report, indent=2))


if __name__ == "__main__":
    select()
