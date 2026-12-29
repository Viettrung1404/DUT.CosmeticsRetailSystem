"""Post-hoc aggregation checks, independent of the recorded primary decision."""

import numpy as np

from annotation.round2_data import load
from evaluation.g3 import folds, save
from evaluation.p10 import measures, tune
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import replay
from evaluation.stage3s_eval import DOC, OUT, VARIANTS, decode, read_fold


def soft(meta, probs, config, n):
    q = probs[VARIANTS.index(config["variant"])] * [
        1,
        config["negative"],
        config["neutral"],
    ]
    q = q / q.sum(1, keepdims=True)
    values = np.zeros((n, 14, 3))
    np.maximum.at(
        values, (meta[:, 0].astype(int), meta[:, 1].astype(int)), q * meta[:, 2:3]
    )
    return values.reshape(n, 42)


def single(p, cond):
    active = p.reshape(-1, 3).any(1)
    selected = np.eye(3, dtype=bool)[cond.reshape(-1, 3).argmax(1)]
    return (selected & active[:, None]).reshape(p.shape)


def compare(rows, y, models):
    dist = paired(rows, y, models)
    base = models["two_stage"]
    actual = y.reshape(-1, 3).sum(1) > 1
    out = {}
    for name, p in models.items():
        multi = p.reshape(-1, 3).sum(1) > 1
        stats = measures(y, p)
        stats.update(
            multi=int(multi.sum()),
            genuine_multi=int((multi & actual).sum()),
            removed_correct=int((base & ~p & y).sum()),
            removed_wrong=int((base & ~p & (1 - y)).sum()),
            delta_two_stage=interval(dist[name] - dist["two_stage"]),
            delta_context=interval(dist[name] - dist["context"]),
            polarities=[measures(y[:, k::3], p[:, k::3]) for k in range(3)],
        )
        out[name] = stats
    return out


def run():
    rows, d, y, _, _, controls, _, cache = replay()
    mask = d["mask"]
    table = load(DOC / "results.json")["metrics"]
    predictions = {"context": controls["context"]}
    cutoffs = {}
    with np.load(OUT / "decisions.npz") as locked:
        for method, base in [("two_stage", "context"), ("lexical", "lex_context")]:
            p = locked[method]
            cond = locked[method + "_conditional"]
            predictions[method] = p
            top = single(p, cond)
            if np.any(top & ~p):
                raise ValueError("Top prediction absent")
            predictions[method + "_single"] = top
            predictions[method + "_agree"] = top | (p & controls[base])
            blend = np.zeros_like(p)
            cutoffs[method] = []
            for i, (tr, te) in enumerate(folds(rows)):
                cfg = table[method]["selection"][i]
                inner = np.zeros_like(y[tr], float)
                for j, (a, b) in enumerate(folds([rows[k] for k in tr])):
                    key = f"{i}_{j}"
                    m, q = read_fold(key, tr[a], tr[b], method)
                    inner[b] = (soft(m, q, cfg, len(b)) + cache[key][base]) * 0.5
                _, t = tune(y[tr], inner * mask[tr])
                cutoffs[method].append(t)
                key = f"{i}_outer"
                m, q = read_fold(key, tr, te, method)
                np.testing.assert_array_equal(decode(m, q, mask[te], cfg)[0], p[te])
                blend[te] = (
                    (soft(m, q, cfg, len(te)) + cache[key][base]) * 0.5 >= t
                ) & mask[te]
            predictions[method + "_soft"] = blend
    results = dict(
        gold_multi=int((y.reshape(-1, 3).sum(1) > 1).sum()),
        metrics=compare(rows, y, predictions),
        thresholds=cutoffs,
    )
    dest = DOC / "diagnostic.json"
    if dest.exists():
        if load(dest) != results:
            raise ValueError("Diagnostic drift")
    else:
        save(dest, results)
    for k, v in results["metrics"].items():
        print(
            k,
            v["tp"],
            v["fp"],
            round(v["f1"], 5),
            v["removed_correct"],
            v["removed_wrong"],
            v["delta_two_stage"],
            v["delta_context"],
        )


if __name__ == "__main__":
    run()
