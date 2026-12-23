"""Verify the exploratory extension without rerunning model training."""

import hashlib
import json
import platform
from importlib.metadata import version

import numpy as np

from evaluation.local import PATH, restore
from evaluation.p10 import (
    CLASSES,
    OUT,
    REPORT,
    ROOT,
    bins,
    bootstrap,
    counts,
    dataset,
    extract,
    folds,
    measures,
    tfidf,
    truth,
    verify_local,
)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def audit():
    verify_local()
    rows = dataset()
    data = extract(rows)
    y = bins([truth(r) for r in rows], CLASSES)
    if len(rows) != 299 or (y & ~data["mask"]).any():
        raise ValueError("Cohort")
    spans = data["spans"]
    covered = 0
    for i, r in enumerate(rows):
        bounds = spans[spans[:, 0] == i]
        for t in r["tags"]:
            covered += int(any(a < t["end"] and b > t["start"] for _, a, b in bounds))
    if covered != sum(len(r["tags"]) for r in rows):
        raise ValueError("Evidence lost")
    raw = np.load(OUT / "oof.npz")
    polar = np.load(OUT / "polarity.npz")
    for pred, file in [(raw, "metrics.json"), (polar, "polarity.json")]:
        table = json.loads((REPORT / file).read_bytes())["metrics"]
        for name in table:
            for key, value in measures(y, pred[name]).items():
                if abs(value - table[name][key]) > 1e-10:
                    raise ValueError((name, key))
    cfg = json.loads((REPORT / "polarity.json").read_bytes())["refit"]
    _, name, t = restore()
    if name != cfg["chosen"] or t != cfg["threshold"]:
        raise ValueError("Wrong checkpoint")
    nearest = np.zeros(len(y))
    out = []
    for tr, te in folds(rows):
        vec, x = tfidf(data["texts"][tr])
        nearest[te] = (vec.transform(data["texts"][te]) @ x.T).max(1).toarray().ravel()
        out.append(
            dict(
                n_test=len(te),
                unseen_types=int((y[tr].sum(0) == 0).sum()),
                unseen_pairs=int(y[te][:, y[tr].sum(0) == 0].sum()),
                pair=measures(y[te], polar["selected"][te])["f1"],
            )
        )
    p = polar["selected"]
    ci = {
        base: bootstrap(
            rows, {"counts": counts(y, p)}, {"counts": counts(y, raw[base])}
        )
        for base in ["B2", "B2_tuned", "B3", "B4", "Pho", "Mix"]
    }

    def subset(ix):
        return dict(
            n=int(ix.sum()),
            **{
                k: measures(y[ix], s[ix])["f1"]
                for k, s in [("B3", raw["B3"]), ("selected", p)]
            },
        )

    report = dict(
        python=platform.python_version(),
        packages={
            k: version(k)
            for k in [
                "torch",
                "peft",
                "transformers",
                "scikit-learn",
                "numpy",
                "scipy",
                "pyvi",
            ]
        },
        session_sha256=digest(ROOT / "data/session.json"),
        checkpoint_sha256=digest(PATH),
        covered=covered,
        folds=out,
        multi=subset(y.sum(1) > 1),
        nearest_ge_09=int((nearest >= 0.9).sum()),
        other=subset(nearest < 0.9),
        delta95=ci,
    )
    return report


if __name__ == "__main__":
    report = audit()
    path = REPORT / "audit.json"
    if path.exists():
        if report != json.loads(path.read_bytes()):
            raise ValueError("P10 audit differs from recorded run")
    else:
        path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
    print("P10 OK", report)
