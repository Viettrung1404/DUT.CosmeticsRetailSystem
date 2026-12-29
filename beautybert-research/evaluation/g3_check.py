"""Reconstruct every decision from local scores. No GPU or retraining needed."""

import json

import numpy as np

from evaluation.check_p10 import audit
from evaluation.g3 import CLASSES, LOCAL, OUT, D, folds, inputs, progress, save, sha
from evaluation.g3_score import decide, outer_predictions
from evaluation.p10 import bootstrap, counts, measures


def read(name):
    return json.loads((D / name).read_bytes())


def analyze(rows, y, p, reference):
    result = {}
    for group in ["all", "skin", "makeup", "hair"]:
        ix = np.array([group == "all" or r["group"] == group for r in rows])
        result[group] = {}
        for j, k in enumerate(["pos", "neg", "neu"]):
            t = y[ix, j::3]
            v = p[ix, j::3]
            q = reference[ix, j::3]
            result[group][k] = dict(
                n=int(t.sum()),
                **measures(t, v),
                families=len(
                    {
                        r["family"]
                        for r, truth in zip(rows, y[:, j::3])
                        if truth.any() and (group == "all" or r["group"] == group)
                    }
                ),
            )
            if group == "all":
                result[group][k]["delta95_P10"] = bootstrap(
                    rows, {"counts": counts(t, v)}, {"counts": counts(t, q)}
                )
    result["aspects"] = {}
    for i, (a, _) in enumerate(CLASSES[::3]):
        sl = slice(3 * i, 3 * i + 3)
        result["aspects"][a] = dict(
            support=y[:, sl].sum(0).tolist(), **measures(y[:, sl], p[:, sl])
        )
    result["empty_reviews_flagged"] = int(p[~y.any(1)].any(1).sum())
    result["misses_without_training_examples"] = []
    for train, test in folds(rows):
        unsupported = ~y[train].any(0)
        result["misses_without_training_examples"].append(
            (y[test] * (~p[test]) * unsupported).reshape(-1, 3).sum(0).tolist()
        )
    # Diagnostic counterfactuals only. Never feed these gold-dependent results into training.
    a = y.reshape(len(y), 14, 3).astype(bool)
    b = p.reshape(a.shape)
    intersection = a.any(2, keepdims=True) & b.any(2, keepdims=True)
    repaired = np.where(intersection, a, b)
    result["oracle_correct_polarity_on_shared_aspects"] = measures(
        y, repaired.reshape(y.shape)
    )
    result["oracle_drop_extraneous_aspects"] = measures(
        y, (b & a.any(2, keepdims=True)).reshape(y.shape)
    )
    return result


def check():
    progress()
    if audit() != json.loads((D.parent / "P10/audit.json").read_bytes()):
        raise ValueError("P10 changed")
    rows, d, y = inputs()
    for phase in ["P12", "P13"]:
        r = read(phase + ".json")
        pred, raw, choices = outer_predictions(phase, rows, d, y)
        if choices != r["selection"]:
            raise ValueError("Selection drift")
        with np.load(LOCAL / (phase + ".npz")) as old:
            for name, v in pred.items():
                np.testing.assert_array_equal(old[name], v)
                z = r["metrics"][name]
                if (v & ~d["mask"]).any() or any(
                    abs(z[k] - val) > 1e-10 for k, val in measures(y, v).items()
                ):
                    raise ValueError(name)
                # Independent counts for both macro metrics.
                a = y.reshape(-1, 14, 3)
                b = v.reshape(a.shape)

                def macro(t, h):
                    tp = (t * h).sum(0)
                    return (2 * tp / np.maximum(1, t.sum(0) + h.sum(0))).mean()

                valid = a.any(2)
                onehot = np.eye(3)[raw[name].reshape(a.shape).argmax(2)]
                np.testing.assert_allclose(
                    [z["aspect"], z["sentiment"]],
                    [macro(valid, b.any(2)), macro(a[valid], onehot[valid])],
                )
    main = pred["pho_selected"]
    ctl = max(
        (k for k in pred if k.startswith("lex")),
        key=lambda k: measures(y, pred[k])["f1"],
    )
    ci = bootstrap(rows, {"counts": counts(y, main)}, {"counts": counts(y, pred[ctl])})
    expected = dict(
        control=ctl, **decide(r["metrics"]["pho_selected"], r["metrics"][ctl], ci)
    )
    if expected != read("decision.json"):
        raise ValueError("Gate drift")
    diag = analyze(rows, y, main, np.load(OUT / "polarity.npz")["selected"])
    if (D / "diagnostic.json").exists():
        if diag != read("diagnostic.json"):
            raise ValueError("Diagnostic drift")
    else:
        save(D / "diagnostic.json", diag)
    if (D / "manifest.json").exists():
        for path, checksum in read("manifest.json")["sha256"].items():
            if sha(D / path) != checksum:
                raise ValueError(path)
    print("OK P11-P13, P10 unchanged, decisions and diagnostics verified")


if __name__ == "__main__":
    check()
