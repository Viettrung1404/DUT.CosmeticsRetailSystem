"""Frozen feature extraction and auxiliary models, training products only."""

from pathlib import Path
from time import perf_counter

import numpy as np

from annotation.g41 import DOC, EXP, annotated, batch, load, locked, sha
from annotation.g41_extra import labeled
from annotation.gate4 import DATA as P16
from evaluation.g3 import inputs
from evaluation.g3_models import model_scores
from evaluation.g4_score import external_block
from evaluation.round2_eval import extended
from evaluation.round2_replay import validate
from evaluation.two_stage import predict_fold
from evaluation.verify_pairs import distinct
from evaluation.verify_pairs_base import context, fit


def cohort():
    rows, d, y = inputs()
    known = validate()
    ai = annotated("train") + labeled()
    future = batch("challenge") + batch("blind")
    previous = load(P16 / "holdout.json") + load(P16 / "weak.json")
    if len(ai) != 179 or len(future) != 117:
        raise ValueError("Cohort")
    for k in ("family", "product", "id"):

        def keys(a):
            return {r[k] for r in a}

        if keys(future) & keys(rows + known + ai + previous) or keys(ai) & keys(
            rows + load(P16 / "holdout.json")
        ):
            raise ValueError(k)
    if len(set(r["id"] for r in rows + known + ai + future)) != 655:
        raise ValueError("Duplicate")
    return rows, d, y, known, ai, future


def save_once(name, fn):
    dest = EXP / (name + ".npz")
    if dest.exists():
        return
    start = perf_counter()
    a = fn()
    with dest.with_suffix(".tmp").open("wb") as h:
        np.savez(h, **a)
    dest.with_suffix(".tmp").replace(dest)
    print(name, round(perf_counter() - start, 2), flush=True)


def prepare():
    rows, d, y, known, ai, future = cohort()
    locked(
        DOC / "inputs.json",
        dict(
            code=sha(Path(__file__)),
            source=sha(DOC / "split.json"),
            train=sha(DOC / "train.json"),
            extra=sha(DOC / "more.json"),
            plan=sha(DOC / "METHOD.md"),
            n=len(ai),
            previous=sha(P16 / "session.json"),
        ),
    )
    save_once("features", lambda: extended(d, known + ai + future))
    with np.load(EXP / "features.npz") as file:
        f = dict(file)
    te = np.arange(538, 655)
    ix = np.r_[np.arange(299), te]
    for name, extension in [("human", known), ("aug", known + ai)]:
        train = {299 + i: r for i, r in enumerate(extension)}

        def aux():
            raw = fit(f, context(f), train, ix)
            two = predict_fold(f, train, ix)
            for method in ("two_stage", "lexical"):
                m = two[method + "_meta"]
                q = two[method + "_probs"]
                for j in (0, 1, 2):
                    vals, sep = distinct(m, np.repeat(q[j : j + 1], 3, axis=0), len(ix))
                    raw[f"{method}{j}"] = vals
                    raw[f"{method}{j}_sep"] = sep
            return raw

        save_once(name, aux)

    def external():
        train = dict(enumerate(rows + known))
        base = model_scores(f, train, te)
        base.update(predict_fold(f, train, te))
        base.update({"new_" + k: v for k, v in fit(f, context(f), train, te).items()})
        return external_block(base, [r["group"] for r in future])

    save_once("external", external)
    locked(
        DOC / "cache.json",
        {k: sha(EXP / (k + ".npz")) for k in ["features", "human", "aug", "external"]},
    )


if __name__ == "__main__":
    prepare()
