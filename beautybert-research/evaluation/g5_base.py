"""Reproduce the matched Gate 4.1 inputs and run frozen PhoBERT feature extraction."""

from pathlib import Path
from time import perf_counter
import numpy as np
from annotation.g5 import DOC, EXP, subset, training, locked, sha, load
from evaluation.g41b_features import (
    extended,
    cols,
    model_scores,
    fit,
    predict_fold,
    context,
    external_block,
)


def prepare(name, fn):
    path = EXP / (name + ".npz")
    rec = DOC / ("cache_" + name + ".json")
    if rec.exists():
        meta = load(rec)
        if (
            sha(path) != meta["sha"]
            or sha(Path(__file__)) != meta["code"]
            or meta["split"] != sha(DOC / "split.json")
        ):
            raise ValueError(name)
        return
    t = perf_counter()
    a = fn()
    with path.with_suffix(".tmp").open("wb") as h:
        np.savez(h, **a)
    path.with_suffix(".tmp").replace(path)
    locked(
        rec,
        dict(
            sha=sha(path),
            split=sha(DOC / "split.json"),
            code=sha(Path(__file__)),
            seconds=round(perf_counter() - t, 2),
        ),
    )
    print(name, load(rec)["seconds"], flush=True)


def read(name):
    path = EXP / (name + ".npz")
    if sha(path) != load(DOC / ("cache_" + name + ".json"))["sha"]:
        raise ValueError(name)
    with np.load(path) as z:
        return dict(z)


def main():
    rows, d, _, aux = training()
    target = subset("p17") + subset("p20")
    prepare("features", lambda: extended(d, aux + target))
    f = read("features")
    n = len(rows) + len(aux)
    te = np.arange(n, n + len(target))

    def base():
        tr = dict(enumerate(rows + aux[:60]))
        b = model_scores(f, tr, te)
        b.update(predict_fold(f, tr, te))
        b.update({"new_" + k: v for k, v in fit(f, context(f), tr, te).items()})
        return external_block(b, [r["group"] for r in target])

    prepare("base", base)
    for name, count in [("aug", 239), ("corrected", 270), ("large", 499)]:
        tr = dict(enumerate(aux[:count], len(rows)))
        prepare(name, lambda: dict(x=cols(f, tr, te)))


if __name__ == "__main__":
    main()
