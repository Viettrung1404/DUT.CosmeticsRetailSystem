"""Training-only auxiliary heads, with and without the Tiki extension."""

from time import perf_counter
from pathlib import Path
import numpy as np
from annotation.g41b import DATA, DOC, EXP, tagged, batch, sha, locked, load
from evaluation.g41_features import (
    cohort,
    extended,
    fit,
    predict_fold,
    context,
    model_scores,
    distinct,
    external_block,
)
from evaluation.g41_recheck import corrected
from evaluation.g41_eval import relative


def persist(name, fn):
    path = EXP / (name + ".npz")
    receipt = DOC / ("cache_" + name + ".json")
    if receipt.exists():
        if (
            sha(path) != load(receipt)["sha"]
            or sha(Path(__file__)) != load(receipt)["script"]
        ):
            raise ValueError(name)
        return
    t = perf_counter()
    result = fn()
    with path.with_suffix(".tmp").open("wb") as fp:
        np.savez(fp, **result)
    path.with_suffix(".tmp").replace(path)
    locked(
        receipt,
        dict(
            sha=sha(path),
            script=sha(Path(__file__)),
            seconds=round(perf_counter() - t, 2),
        ),
    )
    print(name, load(receipt)["seconds"], flush=True)


def read(name):
    path = EXP / (name + ".npz")
    if sha(path) != load(DOC / ("cache_" + name + ".json"))["sha"]:
        raise ValueError(name)
    with np.load(path) as z:
        return dict(z)


def cols(f, training, te):
    a = fit(f, context(f), training, te)
    two = predict_fold(f, training, te)
    for method in ("two_stage", "lexical"):
        m = two[method + "_meta"]
        q = two[method + "_probs"]
        for j in range(3):
            vals, sep = distinct(m, np.repeat(q[j : j + 1], 3, axis=0), len(te))
            a[f"{method}{j}"] = vals
            a[f"{method}{j}_sep"] = sep
    return np.dstack(
        [relative(a["pho"][:, :, j]) for j in range(3)]
        + [relative(a["lex"][:, :, 0])]
        + [
            relative(a[k])
            for k in (
                "two_stage0",
                "two_stage1",
                "two_stage2_sep",
                "lexical1",
                "lexical2_sep",
            )
        ]
    )


def main():
    rows, d, _, known, ai, _ = cohort()
    extra = corrected()
    tiki = tagged("train")
    target = batch("blind")
    if {r["family"] for r in tiki} & {r["family"] for r in target}:
        raise ValueError("leakage")
    locked(
        DOC / "inputs.json",
        dict(
            train=sha(DOC / "train.json"),
            split=sha(DOC / "split.json"),
            old=sha(DOC.parent / "Gate41/fourth.json"),
            method=sha(Path(__file__)),
        ),
    )
    persist("features", lambda: extended(d, known + ai + extra + tiki + target))
    f = read("features")
    start = len(rows + known + ai + extra)
    te = np.arange(start, start + len(tiki) + len(target))
    alltest = np.r_[np.arange(len(rows)), te[len(tiki) :]]

    def base():
        tr = dict(enumerate(rows + known))
        b = model_scores(f, tr, te)
        b.update(predict_fold(f, tr, te))
        b.update({"new_" + k: v for k, v in fit(f, context(f), tr, te).items()})
        return external_block(b, [r["group"] for r in tiki + target])

    persist("base", base)
    for name, train in [
        ("aug", known + ai),
        ("corrected", known + ai + extra),
        ("joint", known + ai + extra + tiki),
        ("tiki", tiki),
    ]:
        ids = dict(enumerate(train, start if name == "tiki" else len(rows)))
        ix = te if name in ("aug", "corrected") else alltest
        persist(name, lambda: dict(x=cols(f, ids, ix)))


if __name__ == "__main__":
    main()
