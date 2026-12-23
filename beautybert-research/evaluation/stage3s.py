"""Private per-split caches for the locked third check."""

import hashlib
import time
from pathlib import Path

import numpy as np

from annotation.blind12 import DOC
from annotation.round2_data import sha
from evaluation.g3 import LOCAL, splits
from evaluation.round2_eval import extended
from evaluation.round2_replay import replay
from evaluation.two_stage import predict_fold

OUT = LOCAL.parent / "gate3s"


def signature():
    manifest = [
        DOC / "PLAN.md",
        DOC.parent / "Gate3R/quality.json",
        DOC.parent / "P10/audit.json",
        Path(__file__).with_name("two_stage.py"),
    ]
    return hashlib.sha256("".join(sha(p) for p in manifest).encode()).hexdigest()


def prepare():
    rows, d, y, valid, *_ = replay()
    OUT.mkdir(exist_ok=True)
    version = signature()
    features = None
    for name, tr, te in splits(rows):
        path = OUT / (name + ".npz")
        if path.exists():
            with np.load(path) as file:
                if file["version"].item() != version:
                    raise ValueError("New run directory required")
                np.testing.assert_array_equal(file["tr"], tr)
                np.testing.assert_array_equal(file["te"], te)
            continue
        if features is None:
            features = extended(d, valid)
        train = {i: rows[i] for i in tr}
        train.update({len(rows) + i: r for i, r in enumerate(valid)})
        if {r["family"] for r in train.values()} & {rows[i]["family"] for i in te}:
            raise ValueError("Group leakage")
        start = time.perf_counter()
        scores = predict_fold(features, train, te)
        with path.with_suffix(".tmp").open("wb") as fp:
            np.savez(fp, version=version, tr=tr, te=te, **scores)
        path.with_suffix(".tmp").replace(path)
        print(
            name, len(train), len(te), round(time.perf_counter() - start, 2), flush=True
        )


if __name__ == "__main__":
    prepare()
