"""Matched control for the two branches, using character n-grams alone."""

import json

import numpy as np
from sklearn.linear_model import LogisticRegression

from evaluation.p10 import (
    CLASSES,
    OUT,
    REPORT,
    bins,
    bootstrap,
    counts,
    dataset,
    extract,
    fit_word,
    folds,
    measures,
    pool,
    score,
    targets,
    training,
    truth,
    tune,
    verify_local,
)
from evaluation.polarity import conditional, sets


def predict(data, train, te):
    spans = data["spans"]
    owners = spans[:, 0]
    ti, vi = np.isin(owners, list(train)), np.isin(owners, te)
    y = targets(spans[ti], train)
    aspect = y.reshape(len(y), -1, 3)
    vec, reg = fit_word("lex", data["lex"][ti], np.column_stack([y, aspect.max(2)]))
    x = vec.transform(data["lex"][ti])
    z = vec.transform(data["lex"][vi])
    indices, sent = np.nonzero(aspect.max(1))
    lr = LogisticRegression(
        C=10, class_weight="balanced", max_iter=500, random_state=42
    )
    prob = lr.fit(x[indices], sent).predict_proba(z)
    scores = reg.predict(z)
    pair = np.maximum(scores[:, len(CLASSES) :, None], 0) * prob[:, None, :]
    joint = (pair.reshape(z.shape[0], -1) + scores[:, : len(CLASSES)]) / 2
    return pool(joint, owners[vi], te)


def main():
    verify_local()
    rows = dataset()
    data = extract(rows)
    y = bins([truth(r) for r in rows], CLASSES)
    mask = data["mask"]
    pred = np.zeros_like(y, bool)
    cond = np.zeros_like(y)
    thresholds = []
    for tr, te in folds(rows):
        inner = np.zeros_like(y[tr], float)
        for a, b in folds([rows[i] for i in tr]):
            inner[b] = predict(data, training(rows, tr[a]), tr[b])
        _, t = tune(y[tr], inner * mask[tr])
        thresholds.append(t)
        raw = predict(data, training(rows, tr), te)
        pred[te] = (raw >= t) & mask[te]
        cond[te] = conditional(raw)
    old = np.load(OUT / "polarity.npz")
    result = measures(y, pred)
    result.update(score(sets(y), sets(pred), sets(cond)))
    result["sent"] = [measures(y[:, j::3], pred[:, j::3]) for j in range(3)]
    result["thresholds"] = thresholds
    result["delta_over_lexical"] = {
        k: bootstrap(rows, {"counts": counts(y, old[k])}, {"counts": counts(y, pred)})
        for k in ["word6Joint", "selected"]
    }
    print(result)
    (REPORT / "lexical.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
