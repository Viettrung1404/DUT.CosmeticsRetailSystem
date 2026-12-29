"""Independently assemble pair features and verify original predictions before sensitivity scoring."""

from pathlib import Path

import numpy as np

from evaluation.g3 import save
from evaluation.g3_score import decide, metrics
from evaluation.p10 import tune
from evaluation.resplit_base import grouped, load_split, version
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import replay
from evaluation.stage3s_eval import read_fold
from evaluation.verify_neutral import candidates
from evaluation.verify_pairs import distinct, restrict, stack
from evaluation.verify_pairs_base import DOC, OUT, load, read, sha


def make_block(key, tr, te, cache, rows, seed):
    if seed == 42:
        v = dict(cache[key])
        q = read(key, tr, te)
        for name in ["lex", "pho"]:
            v["new_" + name] = q[name]
        for name in ["lexical", "two_stage"]:
            v[name + "_meta"], v[name + "_probs"] = read_fold(key, tr, te, name)
    elif seed == 137:
        v = load_split(key, tr, te)
    else:
        raise ValueError(seed)
    result = {"context": v["context"]}
    n = len(te)
    identity = np.zeros((n, 42, 20))
    for j in range(42):
        identity[:, j, j % 3] = 1
        identity[:, j, 3 + j // 3] = 1
    for i, t in enumerate(te):
        identity[i, :, 17 + ["skin", "hair", "makeup"].index(rows[t]["group"])] = 1
    for side, which in [("lex", "lexical"), ("pho", "two_stage")]:
        fixed, sep = distinct(v[which + "_meta"], v[which + "_probs"], n)
        keys = [
            "lex",
            "lex_context",
            "lex_attention",
            "lex_span",
            "lex_mean",
            "lex_hard",
        ]
        if side == "pho":
            keys.append("context")
        earlier = np.dstack([*[v[k] for k in keys], fixed, sep])
        new = v["new_" + side]
        j = np.arange(42)
        indices = [j // 3 * 3 + (j - k) % 3 for k in range(3)]
        result[side] = np.concatenate(
            [
                identity,
                *[earlier[:, a] for a in indices],
                *[new[:, a, :10] for a in indices],
                new[:, :, 10:],
            ],
            axis=2,
        )
        result[side + "_window"] = new[:, :, 0]
        result[side + "_sep"] = sep >= 0.15
    return result


def predict(rows, cache, mask, y, seed):
    scores = {}
    pred = {}
    seen = np.zeros(len(y), int)
    for i, (tr, te) in enumerate(grouped(rows, seed)):
        seen[te] += 1
        packed = []
        ids = []
        for j, (a, b) in enumerate(grouped([rows[k] for k in tr], seed)):
            packed.append(make_block(f"{i}_{j}", tr[a], tr[b], cache, rows, seed))
            ids.extend(b)
        np.testing.assert_array_equal(sorted(ids), np.arange(len(tr)))
        inner = {
            k: np.concatenate([v[k] for v in packed])[np.argsort(ids)]
            for k in packed[0]
        }
        outer = make_block(f"{i}_outer", tr, te, cache, rows, seed)

        def add(key, v, p):
            scores.setdefault(key, np.zeros_like(y, float))[te] = v
            pred.setdefault(key, np.zeros_like(y, bool))[te] = p & mask[te]

        cut = tune(y[tr], inner["context"] * mask[tr])[1]
        add("context", outer["context"], outer["context"] >= cut)
        for side in ("lex", "pho"):
            x, z = inner[side], outer[side]
            s = stack(x, y[tr], mask[tr], z)["stack"]
            p = (s >= 0.38) & mask[te]
            add(side + "_stack", s, p)
            if side == "lex":
                add("lex_stack_apart", s, restrict(p, s, outer["lex_sep"]))
            spec = stack(x[:, 2::3], y[tr, 2::3], mask[tr, 2::3], z[:, 2::3])["stack"]
            w = side + "_window"
            common = tune(y[tr], inner[w] * mask[tr])[1]
            t = tune(y[tr, 2::3], inner[w][:, 2::3] * mask[tr, 2::3])[1]
            variants = candidates(
                s[:, 2::3],
                spec,
                outer[w][:, 2::3],
                t,
                common,
                outer[w][:, 2::3] >= common,
            )
            for variant in ("three", "separate"):
                q = s.copy()
                q[:, 2::3] = variants[variant]
                add(side + "_neu_" + variant, q, q >= np.tile([0.38, 0.38, 0.25], 14))
        print(seed, i, len(te), flush=True)
    if not np.all(seen == 1):
        raise ValueError("Coverage")
    return pred, scores


def main():
    rows, d, y, _, _, _, _, cache = replay()
    base = load(DOC / "results.json")
    extra = load(DOC / "neutral.json")
    ix = {
        g: np.array([r["group"] == g for r in rows]) for g in ("skin", "hair", "makeup")
    }
    locked = {**base["metrics"], **extra["metrics"]}
    for seed in (42, 137):
        pred, scores = predict(rows, cache, d["mask"], y, seed)
        table = {k: metrics(rows, y, v, scores[k], ix) for k, v in pred.items()}
        if seed == 42:
            with np.load(OUT / "decisions.npz") as f, np.load(OUT / "neutral.npz") as z:
                for k, p in pred.items():
                    np.testing.assert_array_equal(p, z[k] if "_neu_" in k else f[k])
                    if any(a != locked[k][m] for m, a in table[k].items()):
                        raise ValueError(k)
            continue
        draws = paired(rows, y, pred)
        best = max(
            (k for k in table if k.startswith("lex")), key=lambda k: table[k]["pair"]
        )
        for k, v in table.items():
            v["decision"] = decide(v, table[best], interval(draws[k] - draws[best]))
            v["vs_context"] = interval(draws[k] - draws["context"])
            print(
                k,
                v["decision"]["A"],
                *[
                    round(v[t] * 100, 2)
                    for t in [
                        "pair",
                        "aspect",
                        "sentiment",
                        "negative",
                        "neutral",
                        "minimum",
                    ]
                ],
            )
        result = dict(
            seed=seed,
            matched_seed42=True,
            control=best,
            metrics=table,
            version=version(),
            code=sha(Path(__file__)),
        )
        dest = DOC / "resplit.json"
        path = OUT / "resplit.npz"
        if not dest.exists():
            np.savez(path, **pred)
            save(dest, result)
        else:
            if load(dest) != result:
                raise ValueError("Result drift")
            with np.load(path) as z:
                for k, v in pred.items():
                    np.testing.assert_array_equal(v, z[k])


if __name__ == "__main__":
    main()
