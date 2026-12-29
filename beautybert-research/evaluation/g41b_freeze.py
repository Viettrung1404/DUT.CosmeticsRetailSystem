"""Select on development criteria then lock all predictions without blind labels."""

from pathlib import Path
import numpy as np
from annotation.g41b import batch, sha, DATA, DOC, EXP, load, locked
from annotation.g41b_verify import labeled
from evaluation.g41b_language import guard
from evaluation.g41b_models import (
    variants,
    predict,
    read,
    adjust,
    levels,
    report,
    CLASSES,
    bins,
    truth,
    summarize,
)
from evaluation.g3 import inputs
from evaluation.p10 import measures

OPTIONS = ("joint", "dual", "guard", "polarity")


def proposed(rows, key):
    if key == "verify":
        raw = read("selection")
        a, b, c = raw["corrected"], raw["joint"], raw["tiki"]
        lev = levels(rows)
        s = {
            k: adjust(v, lev)
            for k, v in dict(
                precision=a, joint=(a + b) / 2, dual=(a + b + c) / 3
            ).items()
        }
        p = predict(rows, s)
    else:
        p, s, _ = variants(rows, key)
    guards = {k: guard(rows, s["joint"], k == "guard") for k in ("guard", "polarity")}
    s.update(guards)
    p.update(predict(rows, guards))
    return p, s


def choose(table):
    def metrics(k):
        return [table[i]["metrics"][k] for i in ("42", "137")]

    ok = [k for k in OPTIONS if all(all(m["checks"].values()) for m in metrics(k))]
    if not ok:
        raise ValueError("Development gates have not passed")
    return max(
        ok, key=lambda k: (table["verify"][k]["f1"], min(v["pair"] for v in metrics(k)))
    )


def freeze():
    if not (DOC / "frozen.json").exists() and any(
        (DATA / f).exists() for f in ["blind.txt", "blind_tags.json"]
    ):
        raise ValueError("Already labeled")
    rows, _, y = inputs()
    table = dict(
        code=sha(Path(__file__)),
        language=sha(Path(__file__).with_name("g41b_language.py")),
        protocol=sha(DOC / "VERIFY.md"),
        prior=sha(DOC / "models.json"),
        labels=sha(DOC / "verify.json"),
        selection=sha(DOC / "cache_selection.json"),
    )
    for key in ("42", "137"):
        p, s = proposed(rows, key)
        table[key] = summarize(rows, y, p, s, "joint")
        report(table[key])
    v = labeled()
    if len(v) != 80 or any(r["kind"] == "hard" for r in v):
        raise ValueError("Validation")
    p, s = proposed(v, "verify")
    yv = bins([truth(r) for r in v], CLASSES)
    table["verify"] = {k: measures(yv, x) for k, x in p.items()}
    winner = choose(table)
    print(
        "verify", [(k, round(v["f1"], 4)) for k, v in table["verify"].items()], winner
    )
    locked(DOC / "comparison.json", table)
    blind = batch("blind")
    p, s = proposed(blind, "blind")
    path = EXP / "predictions.npz"
    arr = {**p, **{"score_" + k: v for k, v in s.items()}}
    if path.exists():
        with np.load(path) as z:
            if set(z.files) != set(arr):
                raise ValueError("drift")
            for k, v in arr.items():
                np.testing.assert_array_equal(z[k], v)
    else:
        with path.with_suffix(".tmp").open("wb") as fp:
            np.savez(fp, **arr)
        path.with_suffix(".tmp").replace(path)
    locked(
        DOC / "frozen.json",
        dict(
            primary=winner,
            predictions=sha(path),
            comparison=sha(DOC / "comparison.json"),
            batch=sha(DATA / "blind.json"),
            labels_seen=False,
        ),
    )


if __name__ == "__main__":
    freeze()
