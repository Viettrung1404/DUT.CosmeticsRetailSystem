"""Stack only inner out-of-sample evidence, then score unchanged outer products."""

from pathlib import Path

import numpy as np
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from evaluation.g3 import CLASSES, diagnose, folds, save, sha, slices
from evaluation.g3_score import decide, metrics
from evaluation.p10 import measures, tune
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import replay
from evaluation.stage3s_diagnostic import soft
from evaluation.stage3s_eval import read_fold
from evaluation.verify_pairs_base import DOC, OLD, OUT, load, read, signature


def distinct(meta, probs, n):
    """Maximum support for a sentiment on a region separate from its best rival."""
    v = probs[2] * meta[:, 2:3]
    best = np.zeros((n, 14, 3))
    np.maximum.at(best, (meta[:, 0].astype(int), meta[:, 1].astype(int)), v)
    rival = np.where(
        np.eye(3, dtype=bool)[None, None], -np.inf, best[:, :, None, :]
    ).argmax(3)
    left = np.zeros_like(best)
    right = np.zeros_like(best)
    ii, aa = meta[:, :2].astype(int).T
    ix, j = np.nonzero(best[ii, aa] == v)
    left[ii[ix], aa[ix], j] = meta[ix, 3]
    right[ii[ix], aa[ix], j] = meta[ix, 4]
    other = rival[ii, aa]
    sep = (meta[:, 3:4] >= right[ii[:, None], aa[:, None], other]) | (
        meta[:, 4:5] <= left[ii[:, None], aa[:, None], other]
    )
    out = np.zeros_like(best)
    np.maximum.at(out, (ii, aa), np.where(sep, v, 0))
    return best.reshape(n, 42), out.reshape(n, 42)


def restrict(y, s, independent):
    p = y.reshape(-1, 3)
    lead = np.eye(3, dtype=bool)[np.where(p, s.reshape(-1, 3), -np.inf).argmax(1)]
    return y & (lead.reshape(y.shape) | independent)


def split_inputs(key, tr, te, cache, rows, i, table):
    c = cache[key]
    data = read(key, tr, te)
    block = {}
    for name, prior, which in [
        ("lex", "lex_context", "lexical"),
        ("pho", "context", "two_stage"),
    ]:
        n = len(te)
        m, q = read_fold(key, tr, te, which)
        fixed, sep = distinct(m, q, n)
        # Reproduce the earlier diagnostic as a control only. No selected variant enters stacking.
        soft_old = soft(m, q, table[which]["selection"][i], n)
        block[name + "_soft"] = (soft_old + c[prior]) / 2
        block[name + "_context"] = c[prior]
        block[name + "_apart"] = sep >= 0.15
        block[name + "_window"] = data[name][:, :, 0]
        block[name + "_blend"] = (data[name][:, :, 0] + fixed + c[prior]) / 3
        earlier = [
            c[k]
            for k in [
                "lex",
                "lex_context",
                "lex_attention",
                "lex_span",
                "lex_mean",
                "lex_hard",
            ]
        ]
        if name == "pho":
            earlier.append(c[prior])
        column = np.dstack([*earlier, fixed, sep])
        groups = np.eye(3)[
            [["skin", "hair", "makeup"].index(rows[k]["group"]) for k in te]
        ]
        labels = np.hstack(
            (np.tile(np.eye(3), (14, 1)), np.repeat(np.eye(14), 3, axis=0))
        )
        identity = np.dstack(
            [
                np.broadcast_to(labels, (n, 42, 17)),
                np.repeat(groups[:, None, :], 42, axis=1),
            ]
        )

        def relative(x):
            values = x.reshape(n, 14, 3, -1)
            return np.dstack(
                [np.roll(values, k, axis=2).reshape(n, 42, -1) for k in (0, 1, 2)]
            )

        block[name + "_old_features"] = np.dstack([identity, relative(column)])
        block[name + "_features"] = np.dstack(
            [
                block[name + "_old_features"],
                relative(data[name][:, :, :10]),
                data[name][:, :, 10:],
            ]
        )
    return block


def stack(x, y, mask, z):
    methods = {
        "logit": make_pipeline(
            StandardScaler(),
            LogisticRegression(C=0.03, solver="lbfgs", max_iter=500, random_state=42),
        ),
        "trees": ExtraTreesClassifier(
            n_estimators=220, min_samples_leaf=3, random_state=42, n_jobs=1
        ),
        "boost": HistGradientBoostingClassifier(
            max_iter=85,
            learning_rate=0.065,
            max_leaf_nodes=8,
            min_samples_leaf=18,
            l2_regularization=2.0,
            early_stopping=False,
            random_state=42,
        ),
    }
    out = {}
    for key, model in methods.items():
        model.fit(x[mask], y[mask])
        out[key] = model.predict_proba(z.reshape(-1, z.shape[-1]))[:, 1].reshape(
            z.shape[:2]
        )
    out["stack"] = np.mean(list(out.values()), axis=0)
    return out


def predict(rows, d, y, cache):
    table = load(OLD / "results.json")["metrics"]
    pred = {}
    scores = {}
    cuts = []
    mask = d["mask"]
    seen = np.zeros(len(y), int)
    for i, (tr, te) in enumerate(folds(rows)):
        seen[te] += 1
        inner = {}
        n = np.zeros(len(tr), int)
        for j, (a, b) in enumerate(folds([rows[k] for k in tr])):
            n[b] += 1
            packed = split_inputs(f"{i}_{j}", tr[a], tr[b], cache, rows, i, table)
            for k, v in packed.items():
                inner.setdefault(k, np.zeros((len(tr), *v.shape[1:]), v.dtype))[b] = v
        if not np.all(n == 1):
            raise ValueError("Inner coverage")
        outer = split_inputs(f"{i}_outer", tr, te, cache, rows, i, table)
        cuts.append({})

        def record(k, s, t, apart=None):
            if s.shape != (len(te), 42) or not np.isfinite(s).all():
                raise ValueError(k)
            p = (s >= t) & mask[te]
            if apart is not None:
                p = restrict(p, s, apart)
            pred.setdefault(k, np.zeros_like(y, bool))[te] = p
            scores.setdefault(k, np.zeros_like(y, float))[te] = s
            cuts[i][k] = float(t)

        for side in ["lex", "pho"]:
            prefix = side + "_"
            apart = outer[prefix + "apart"]
            for suffix in ["window", "blend", "soft", "context"]:
                k = prefix + suffix
                t = tune(y[tr], inner[k] * mask[tr])[1]
                record(k, outer[k], t)
                if suffix == "context":
                    record(k + "_apart", outer[k], t, apart)
            for subset in ["old_features", "features"]:
                k = prefix + subset
                values = stack(inner[k], y[tr], mask[tr], outer[k])
                if subset == "old_features":
                    record(prefix + "old_stack", values["stack"], 0.38)
                    continue
                for meth, v in values.items():
                    record(prefix + meth, v, 0.38)
                for t in [0.30, 0.45]:
                    record(prefix + "stack" + str(int(100 * t)), values["stack"], t)
                record(prefix + "stack_apart", values["stack"], 0.38, apart)
        print("fold", i, "ready", flush=True)
    if not np.all(seen == 1):
        raise ValueError("Outer coverage")
    return pred, scores, cuts


def evaluate(rows, d, y, p, s, controls):
    ix = slices(rows, d)
    old = load(OLD / "results.json")["metrics"]
    diag = load(OLD / "diagnostic.json")["metrics"]
    table = {k: metrics(rows, y, v, s[k], ix) for k, v in p.items()}
    for k in controls:
        p[k] = controls[k]
        table[k] = old[k]
    np.testing.assert_array_equal(p["pho_context"], controls["context"])
    np.testing.assert_array_equal(p["lex_context"], controls["lex_context"])
    for k, prev in [("lex_soft", "lexical_soft"), ("pho_soft", "two_stage_soft")]:
        for m in ["tp", "fp", "fn", "f1"]:
            if table[k][m] != diag[prev][m]:
                raise ValueError(f"Control drift {k}")
    draws = paired(rows, y, p)
    lexes = [k for k in p if k.startswith("lex")]
    control = max(lexes, key=lambda k: table[k]["pair"])
    key = "pho_stack"
    delta = {
        k: dict(
            gain=table[key]["pair"] - table[k]["pair"],
            ci=interval(draws[key] - draws[k]),
        )
        for k in p
    }
    decision = decide(table[key], table[control], delta[control]["ci"])
    diagnostics = {}
    mixed = y.reshape(-1, 3).sum(1) > 1
    color = CLASSES.index(("color", "neu"))
    for k, v in p.items():
        multi = v.reshape(-1, 3).sum(1) > 1
        diagnostics[k] = dict(
            errors=diagnose(y, v),
            mixed=int(multi.sum()),
            matched_mixed=int((multi & mixed).sum()),
            neutral_color=measures(y[:, [color]], v[:, [color]]),
            skin_neg=measures(y[ix["skin"], 1::3], v[ix["skin"], 1::3]),
            empty_fp=int(v[~y.any(1)].any(1).sum()),
            folds=[measures(y[b], v[b]) for a, b in folds(rows)],
            vs_context=interval(draws[k] - draws["context"]),
        )
    return dict(
        primary=key,
        control=control,
        decision=decision,
        metrics=table,
        delta=delta,
        vs_best_each_draw=interval(
            draws[key] - np.maximum.reduce([draws[k] for k in lexes])
        ),
        diagnostics=diagnostics,
        reference_mixed=int(mixed.sum()),
    )


def main():
    rows, d, y, valid, _, controls, _, cache = replay()
    p, s, cuts = predict(rows, d, y, cache)
    result = evaluate(rows, d, y, p, s, controls)
    result.update(
        evaluated=len(rows),
        extra=len(valid),
        thresholds=cuts,
        signature=signature(),
        code=sha(Path(__file__)),
    )
    path = DOC / "results.json"
    dest = OUT / "decisions.npz"
    saved = {**p, **{"scores_" + k: v for k, v in s.items()}}
    if path.exists():
        if load(path) != result:
            raise ValueError("Result drift")
        with np.load(dest) as f:
            for k, v in saved.items():
                np.testing.assert_allclose(f[k], v, rtol=1e-10, atol=1e-12)
    else:
        np.savez(dest, **saved)
        save(path, result)
    for k, v in result["metrics"].items():
        print(
            k,
            *[
                round(100 * v[m], 2)
                for m in [
                    "pair",
                    "aspect",
                    "sentiment",
                    "negative",
                    "neutral",
                    "minimum",
                ]
            ],
        )
    print(result["control"], result["decision"], result["delta"]["context"])


if __name__ == "__main__":
    main()
