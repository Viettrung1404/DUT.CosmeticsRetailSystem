"""Post-hoc follow-up. Share polarity labels across aspects at evidence words."""

import json

import numpy as np
from scipy.special import softmax
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.preprocessing import normalize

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
    infer_word,
    measures,
    pool,
    score,
    select,
    targets,
    training,
    truth,
    verify_local,
)


def fit(data, train):
    spans = data["spans"]
    ti = np.isin(spans[:, 0], list(train))
    y = targets(spans[ti], train)
    by_aspect = y.reshape(len(y), -1, 3)
    heads = {name: fit_word(name, data[name][ti], y) for name in ["word6", "lex"]}
    for name in ["word6", "lex"]:
        heads["aspect" + name] = fit_word(name, data[name][ti], by_aspect.max(2))
    indices, sent = np.nonzero(by_aspect.max(1))
    for name in ["word6", "word9"]:
        x = data[name][ti][indices]
        center = x.mean(0)
        lr = LogisticRegression(
            C=10, class_weight="balanced", max_iter=500, random_state=42
        )
        lr.fit(normalize(x - center), sent)
        if list(lr.classes_) != [0, 1, 2]:
            raise ValueError("Missing sentiment")
        heads["sent" + name] = (center, lr.coef_, lr.intercept_)
    return heads


def word_scores(data, heads, vi):
    pho, lex = [
        infer_word(name, heads[name], data[name][vi]) for name in ["word6", "lex"]
    ]
    mix = (pho + lex) / 2
    result = {"lex": lex, "Pho": pho}
    aspect = np.maximum(
        sum(infer_word(n, heads["aspect" + n], data[n][vi]) for n in ["word6", "lex"])
        / 2,
        0,
    )
    for name in ["word6", "word9"]:
        center, coef, bias = heads["sent" + name]
        prob = softmax(normalize(data[name][vi] - center) @ coef.T + bias, axis=1)
        pair = (aspect[:, :, None] * prob[:, None, :]).reshape(len(pho), -1)
        result[name] = pair
        result[name + "Joint"] = (pair + mix) / 2
    return result


def predict(data, train, te):
    heads = fit(data, train)
    owners = data["spans"][:, 0]
    vi = np.isin(owners, te)
    scores = {
        k: pool(s, owners[vi], te) for k, s in word_scores(data, heads, vi).items()
    }
    scores["Mix"] = (scores.pop("Pho") + scores.pop("lex")) / 2
    return scores


def conditional(s):
    return np.eye(3, dtype=int)[s.reshape(-1, 3).argmax(1)].reshape(s.shape)


def choose(y, raw, mask):
    tuned = select(y, raw, mask)
    truth = y.reshape(-1, 3)
    ix = truth.any(1)
    table = {}
    for name, (pair, t) in tuned.items():
        pred = conditional(raw[name]).reshape(-1, 3)
        macro = f1_score(truth[ix], pred[ix], average="macro", zero_division=0)
        table[name] = dict(pair=pair, threshold=t, macro=float(macro))
    top = max(v["pair"] for v in table.values())
    best = max(
        [k for k in table if table[k]["pair"] >= top - 0.02],
        key=lambda k: table[k]["macro"],
    )
    return dict(chosen=best, candidates=table, threshold=table[best]["threshold"])


def sets(mat):
    return [{CLASSES[i] for i in np.flatnonzero(row)} for row in mat]


def main():
    verify_local()
    rows = dataset()
    data = extract(rows)
    y = bins([truth(r) for r in rows], CLASSES)
    mask = data["mask"]
    pred = {}
    cond = {}
    choices = []
    full = {}
    for tr, te in folds(rows):
        inner = {}
        for a, b in folds([rows[i] for i in tr]):
            for name, s in predict(data, training(rows, tr[a]), tr[b]).items():
                inner.setdefault(name, np.zeros_like(y[tr], float))[b] = s
        choice = choose(y[tr], inner, mask[tr])
        choices.append(choice)
        test = predict(data, training(rows, tr), te)
        for key in [*test, "selected"]:
            name = choice["chosen"] if key == "selected" else key
            raw = test[name]
            full.setdefault(name, np.zeros_like(y, float))[te] = raw
            pred.setdefault(key, np.zeros_like(y, bool))[te] = (
                raw >= choice["candidates"][name]["threshold"]
            ) & mask[te]
            cond.setdefault(key, np.zeros_like(y))[te] = conditional(raw)
    old = np.load(OUT / "oof.npz")
    if not np.array_equal(pred["Mix"], old["Mix"]):
        raise ValueError(
            (
                "Mix not reproduced",
                int((pred["Mix"] != old["Mix"]).sum()),
                [c["candidates"]["Mix"] for c in choices],
            )
        )
    measures_by_model = {}
    for k, p in pred.items():
        result = measures(y, p)
        result.update(score(sets(y), sets(p), sets(cond[k])))
        result["sent"] = [measures(y[:, j::3], p[:, j::3]) for j in range(3)]
        result["delta95"] = {
            name: bootstrap(
                rows, {"counts": counts(y, p)}, {"counts": counts(y, old[name])}
            )
            for name in ["Mix", "B3", "lex_tuned"]
        }
        result["groups"] = {}
        for group in ["skin", "makeup", "hair"]:
            ix = np.array([r["group"] == group for r in rows])
            result["groups"][group] = measures(y[ix], p[ix])
        result["empty_hit"] = int(p[~y.any(1)].any(1).sum())
        measures_by_model[k] = result
        print(
            k,
            *[round(result[j], 4) for j in ["pair", "aspect", "sentiment"]],
            [(s["tp"], s["fp"]) for s in result["sent"]],
        )
    final = choose(y, full, mask)
    print([c["chosen"] for c in choices], final)
    np.savez(OUT / "polarity.npz", **pred)
    (REPORT / "polarity.json").write_text(
        json.dumps(
            dict(outer=choices, metrics=measures_by_model, refit=final), indent=2
        )
        + "\n",
        encoding="utf8",
    )


if __name__ == "__main__":
    main()
