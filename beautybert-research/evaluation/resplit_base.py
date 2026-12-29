"""Additional grouped partitions, with their own isolated cache."""

import hashlib
import time
from pathlib import Path

import numpy as np
from sklearn.model_selection import StratifiedGroupKFold

from evaluation.g3_models import model_scores
from evaluation.round2_eval import METHODS, extended
from evaluation.round2_replay import replay
from evaluation.two_stage import predict_fold
from evaluation.verify_pairs_base import DOC, OUT, context, fit, sha, signature

DIR = OUT / "split137"


def grouped(rows, seed):
    groups = [r["group"] for r in rows]
    families = [r["family"] for r in rows]
    yield from StratifiedGroupKFold(3, shuffle=True, random_state=seed).split(
        rows, groups, families
    )


def partitions(rows, seed):
    for i, (tr, te) in enumerate(grouped(rows, seed)):
        for j, (a, b) in enumerate(grouped([rows[t] for t in tr], seed)):
            yield f"{i}_{j}", tr[a], tr[b]
        yield f"{i}_outer", tr, te


def version():
    src = Path(__file__)
    items = [
        src,
        DOC / "RESPLIT.md",
        src.with_name("g3_models.py"),
        src.with_name("two_stage.py"),
    ]
    return hashlib.sha256((signature() + "".join(map(sha, items))).encode()).hexdigest()


def load_split(key, tr, te):
    with np.load(DIR / f"{key}.npz") as z:
        if z["version"].item() != version():
            raise ValueError("Split version")
        np.testing.assert_array_equal(z["tr"], tr)
        np.testing.assert_array_equal(z["te"], te)
        return {k: z[k] for k in z.files}


def prepare():
    rows, d, _, extra, *_ = replay()
    DIR.mkdir(exist_ok=True)
    feats = None
    for key, tr, te in partitions(rows, 137):
        dest = DIR / f"{key}.npz"
        if dest.exists():
            load_split(key, tr, te)
            continue
        if feats is None:
            feats = extended(d, extra)
            ctx = context(feats)
        train = {int(k): rows[k] for k in tr}
        train.update({len(rows) + i: r for i, r in enumerate(extra)})
        for col in ("id", "product", "family"):
            if {v[col] for v in train.values()} & {rows[k][col] for k in te}:
                raise ValueError("Leakage")
        start = time.perf_counter()
        old = model_scores(feats, train, te)
        raw = {k: old[k] for k in METHODS}
        raw.update(predict_fold(feats, train, te))
        raw.update({"new_" + k: v for k, v in fit(feats, ctx, train, te).items()})
        with dest.with_suffix(".tmp").open("wb") as f:
            np.savez(f, tr=tr, te=te, version=version(), **raw)
        dest.with_suffix(".tmp").replace(dest)
        print(
            key,
            len(tr) + len(extra),
            len(te),
            round(time.perf_counter() - start, 2),
            flush=True,
        )


if __name__ == "__main__":
    prepare()
