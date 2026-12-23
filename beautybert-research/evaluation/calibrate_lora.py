"""Measure what post-processing alone can recover from the original P09 B4."""

import json

import numpy as np

from evaluation.lora_probe import dataset, fit
from evaluation.p10 import (
    CLASSES,
    OUT,
    REPORT,
    bins,
    eligible,
    folds,
    measures,
    training,
    truth,
    tune,
    verify_local,
)


def main():
    verify_local()
    rows = dataset()
    y = bins([truth(r) for r in rows], CLASSES)
    mask = eligible([r["group"] for r in rows])
    predictions = {k: np.zeros_like(y, bool) for k in ("threshold", "threshold_mask")}
    choices = []
    for i, (tr, te) in enumerate(folds(rows)):
        inner = np.zeros_like(y[tr], float)
        for j, (a, b) in enumerate(folds([rows[t] for t in tr])):
            path = OUT / f"inner_{i}_{j}.npy"
            if not path.exists():
                train = training(rows, tr[a])
                s = fit(
                    [r["text"] for r in train.values()],
                    [rows[t]["text"] for t in tr[b]],
                    y[list(train)],
                    1,
                )
                np.save(path, s)
            inner[b] = np.load(path)
            print(i, j, flush=True)
        raw = np.load(OUT / f"B4_{i}.npy")
        choice = {}
        for name, p in predictions.items():
            use_mask = name.endswith("_mask")
            _, t = tune(y[tr], np.where(mask[tr], inner, 0) if use_mask else inner)
            choice[name] = t
            p[te] = (raw >= t) & (mask[te] if use_mask else True)
        choices.append(choice)
    results = dict(
        outer=choices, metrics={k: measures(y, p) for k, p in predictions.items()}
    )
    print(results)
    (REPORT / "lora.json").write_text(
        json.dumps(results, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
