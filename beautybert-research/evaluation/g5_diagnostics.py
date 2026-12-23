"""Post-hoc comparison of exact clause reuse, independent of the gate."""

import re
from pathlib import Path
import numpy as np
from annotation.g5 import DOC, DATA, frozen, labels, training, load, sha, locked
from annotation.g5_spans import chunks
from evaluation.g5_stack import PRIMARY, data
from evaluation.pilot import truth, bins, CLASSES


def phrases(text):
    parts = [re.sub(r"\s+", " ", c.casefold()) for c in chunks(text)]
    return {c for c in parts if len(c.split()) >= 4}


def describe(y, p):
    tp = int((p & y).sum())
    n = int(y.sum())
    predicted = int(p.sum())
    return dict(
        n=len(y),
        pairs=n,
        pos=int(y[:, ::3].sum()),
        tp=tp,
        predicted=predicted,
        pair=2 * tp / (n + predicted) if n + predicted else None,
    )


def run():
    f = frozen()
    dev, _, _, aux = training()
    seen = set().union(*(phrases(r["text"]) for r in dev + aux))
    p, _ = data("external")
    offset = 0
    results = dict(
        code=sha(Path(__file__)),
        predictions=f["predictions"],
        gate=sha(DOC / "gate.json"),
    )
    for key in ("p17", "p20"):
        items = labels(key)
        assert (
            sha(DATA / (key + "_tags.json"))
            == load(DOC / (key + "_labels.json"))["tags"]
        )
        indices = [i for i, r in enumerate(items) if r["kind"] != "hard"]
        rows = [items[i] for i in indices]
        ix = np.array(indices) + offset
        offset += len(items)
        y = bins([truth(r) for r in rows], CLASSES).astype(bool)
        ref = p[PRIMARY][ix].astype(bool)
        base = p["full_language"][ix].astype(bool)
        repeated = np.array([bool(phrases(r["text"]) & seen) for r in rows])
        m = describe(y, ref)
        assert m["pair"] == load(DOC / (key + ".json"))["metrics"][PRIMARY]["pair"]
        results[key] = dict(
            changed_reviews=int((ref != base).any(1).sum()),
            changed_pairs=int((ref != base).sum()),
            corrected=int(((ref == y) & (base != y)).sum()),
            harmed=int(((ref != y) & (base == y)).sum()),
            repeated=describe(y[repeated], ref[repeated]),
            other=describe(y[~repeated], ref[~repeated]),
        )
    assert offset == len(p[PRIMARY])
    locked(DOC / "diagnostics.json", results)
    print(results)


if __name__ == "__main__":
    run()
