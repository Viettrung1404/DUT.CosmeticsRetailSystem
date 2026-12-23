"""Exploratory neutral-only refinements after Gate 3T. Never replace its primary result."""

from pathlib import Path

import numpy as np
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier

from evaluation.g3 import folds, save, sha, slices
from evaluation.g3_score import decide, metrics
from evaluation.p10 import tune
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import replay
from evaluation.verify_pairs import split_inputs, stack
from evaluation.verify_pairs_base import DOC, OLD, OUT, load, signature


def refit(x, y, m, z, seed, logit):
    # Logistic regression with lbfgs is deterministic. Repeat only the tree fits.
    methods = [
        ExtraTreesClassifier(
            n_estimators=220, min_samples_leaf=3, random_state=seed, n_jobs=1
        ),
        HistGradientBoostingClassifier(
            max_iter=85,
            learning_rate=0.065,
            max_leaf_nodes=8,
            min_samples_leaf=18,
            l2_regularization=2.0,
            early_stopping=False,
            random_state=seed,
        ),
    ]
    values = [logit]
    for method in methods:
        model = method.fit(x[m], y[m])
        values.append(
            model.predict_proba(z.reshape(-1, z.shape[-1]))[:, 1].reshape(z.shape[:2])
        )
    return np.mean(values, axis=0)


def candidates(s, special, local, t, common, local_pred):
    # Align the score for local evidence to the decision cutoff. It is not a probability.
    aligned = np.clip(0.25 * local / ((common + t) / 2), 0, 1)
    return dict(
        relaxed=s,
        window=local_pred.astype(float),
        union=np.maximum(local_pred.astype(float), 0.25 * (s >= 0.38)),
        separate=special,
        pooled=(s + special) / 2,
        with_window=(s + aligned) / 2,
        three=(s + special + aligned) / 3,
    )


def main():
    rows, d, y, _, _, _, _, cache = replay()
    old = load(OLD / "results.json")["metrics"]
    initial = load(DOC / "results.json")
    if initial["signature"] != signature() or initial["code"] != sha(
        Path(__file__).with_name("verify_pairs.py")
    ):
        raise ValueError("Snapshot drift")
    with np.load(OUT / "decisions.npz") as f:
        locked = {k: f[k] for k in f.files}
    mask = d["mask"]
    preds = {k: v for k, v in locked.items() if not k.startswith("scores_")}
    scores = {}
    cut = []
    for i, (tr, te) in enumerate(folds(rows)):
        inner = {}
        for j, (a, b) in enumerate(folds([rows[t] for t in tr])):
            for k, v in split_inputs(
                f"{i}_{j}", tr[a], tr[b], cache, rows, i, old
            ).items():
                inner.setdefault(k, np.zeros((len(tr), *v.shape[1:]), v.dtype))[b] = v
        outer = split_inputs(f"{i}_outer", tr, te, cache, rows, i, old)
        cut.append({})
        for side in ["lex", "pho"]:
            base = side + "_stack"
            x = inner[side + "_features"]
            z = outer[side + "_features"]
            w = side + "_window"
            t = tune(y[tr, 2::3], inner[w][:, 2::3] * mask[tr, 2::3])[1]
            cut[i][side] = t
            s = locked["scores_" + base]
            spec = stack(x[:, 2::3], y[tr, 2::3], mask[tr, 2::3], z[:, 2::3])["stack"]
            for key, neu in candidates(
                s[te, 2::3],
                spec,
                outer[w][:, 2::3],
                t,
                initial["thresholds"][i][w],
                locked[w][te, 2::3],
            ).items():
                name = side + "_neu_" + key
                p = preds.setdefault(name, locked[base].copy())
                f = scores.setdefault(name, s.copy())
                p[te, 2::3] = (neu >= 0.25) & mask[te, 2::3]
                # Conditional metric compares continuous scores, not decisions. For set operations retain original ranking.
                if key not in ("window", "union"):
                    f[te, 2::3] = neu
            for seed in (42, 17, 97):
                test = refit(
                    x, y[tr], mask[tr], z, seed, locked["scores_" + side + "_logit"][te]
                )
                if seed == 42:
                    np.testing.assert_allclose(test, s[te], rtol=1e-10, atol=1e-12)
                    continue
                name = side + "_seed_" + str(seed)
                preds.setdefault(name, np.zeros_like(y, bool))[te] = (
                    test >= 0.38
                ) & mask[te]
                scores.setdefault(name, np.zeros_like(y, float))[te] = test
        print("verified", i, flush=True)
    ix = slices(rows, d)
    table = {k: metrics(rows, y, preds[k], s, ix) for k, s in scores.items()}
    draws = paired(rows, y, preds)
    controls = {**initial["metrics"], **table}
    best = max(
        (k for k in controls if k.startswith("lex")), key=lambda k: controls[k]["pair"]
    )
    for k, v in table.items():
        if "_neu_" in k:
            base = preds[k[:3] + "_stack"]
            for j in [0, 1]:
                np.testing.assert_array_equal(preds[k][:, j::3], base[:, j::3])
        v["folds"] = [metrics_fold(y[t], preds[k][t]) for _, t in folds(rows)]
        v["A"] = decide(v, controls[best], interval(draws[k] - draws[best]))["A"]
        v["vs_primary"] = interval(draws[k] - draws["pho_stack"])
        v["vs_primary_neutral"] = interval(
            paired_neu(rows, y, preds[k], preds["pho_stack"])
        )
        v["vs_best_lex"] = interval(draws[k] - draws[best])
        print(
            k,
            v["A"],
            *[
                round(v[u] * 100, 2)
                for u in [
                    "pair",
                    "aspect",
                    "sentiment",
                    "negative",
                    "neutral",
                    "minimum",
                ]
            ],
            v["polarities"][2]["tp"],
            v["polarities"][2]["fp"],
        )
    dest = DOC / "neutral.json"
    result = dict(
        metrics=table,
        control=best,
        cut=cut,
        selected="pho_neu_three",
        code=sha(Path(__file__)),
        original=sha(DOC / "results.json"),
        plan=sha(DOC / "NEUTRAL.md"),
    )
    private = OUT / "neutral.npz"
    if dest.exists():
        if load(dest) != result:
            raise ValueError("Result drift")
        with np.load(private) as f:
            for k in table:
                np.testing.assert_array_equal(f[k], preds[k])
    else:
        np.savez(private, **{k: preds[k] for k in table})
        save(dest, result)


def paired_neu(rows, y, p, b):
    draws = paired(rows, y[:, 2::3], dict(p=p[:, 2::3], b=b[:, 2::3]))
    return draws["p"] - draws["b"]


def metrics_fold(y, p):
    from evaluation.p10 import measures

    return [measures(y, p)["f1"], measures(y[:, 2::3], p[:, 2::3])["f1"]]


if __name__ == "__main__":
    main()
