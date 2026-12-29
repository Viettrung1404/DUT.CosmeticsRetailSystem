"""P15 / P16. Verify the old baselines, fit level two, freeze blind predictions."""

import time
from pathlib import Path

import numpy as np

from annotation.gate4 import DOC, EXP, load, locked, prepare, sha
from evaluation.evidence import eligible
from evaluation.g3 import diagnose
from evaluation.g3_score import LIMITS, metrics
from evaluation.g4_train import MODES, SEEDS, read
from evaluation.resplit_base import grouped, load_split
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import replay
from evaluation.verify_pairs import distinct, restrict, stack
from evaluation.verify_pairs_base import OUT
from evaluation.verify_resplit import make_block

PRIMARY = "weak"
LIMITS4 = dict(LIMITS, pair=0.80)


def relative(s):
    # Candidate, then the two alternative polarities of this same aspect.
    j = np.arange(42)
    return np.stack([s[:, 3 * (j // 3) + (j - i) % 3] for i in range(3)], 2)


def external_block(v, groups):
    identity = np.column_stack(
        (np.tile(np.eye(3), (14, 1)), np.repeat(np.eye(14), 3, axis=0))
    )
    group = np.eye(3)[[["skin", "hair", "makeup"].index(x) for x in groups]]
    labels = np.dstack(
        [
            np.broadcast_to(identity, (len(groups), 42, 17)),
            np.repeat(group[:, None, :], 42, axis=1),
        ]
    )
    result = {}
    for side, name in [("pho", "two_stage"), ("lex", "lexical")]:
        fixed, sep = distinct(v[name + "_meta"], v[name + "_probs"], len(groups))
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
        old = np.dstack([*[v[k] for k in keys], fixed, sep])
        a = v["new_" + side]
        result[side] = np.dstack(
            [
                labels,
                relative(old).reshape(len(groups), 42, -1),
                relative(a[:, :, :10]).reshape(len(groups), 42, -1),
                a[:, :, 10:],
            ]
        )
        result[side + "_sep"] = sep >= 0.15
    return result


def attach(block, scores):
    x = {
        "pho_stack": block["pho"],
        "lex_stack": block["lex"],
        "separate": block["lex_sep"],
    }
    for k in MODES:
        x[k] = np.dstack([block["pho"], relative(scores[k].mean(0))])
    for seed, v in zip(SEEDS, scores[PRIMARY]):
        x["seed_" + str(seed)] = np.dstack([block["pho"], relative(v)])
    return x


def chunk(key, tr, te, cache, rows, split):
    b = make_block(key, tr, te, cache, rows, split)
    if split == 137 and key == "0_outer":
        alt = external_block(load_split(key, tr, te), [rows[i]["group"] for i in te])
        for k in alt:
            np.testing.assert_array_equal(alt[k], b[k])
    return attach(b, read(f"{split}_{key}", tr, te))


def combine(pieces, n):
    ids = np.concatenate([ix for ix, _ in pieces])
    np.testing.assert_array_equal(np.sort(ids), np.arange(n))
    order = ids.argsort()
    return {
        k: np.concatenate([values[k] for _, values in pieces])[order]
        for k in pieces[0][1]
    }


def second(inner, outer, y, mask, allowed):
    pred = {}
    scores = {}
    for key, x in inner.items():
        if key == "separate":
            continue
        s = stack(x, y, mask, outer[key])["stack"]
        if s.shape != allowed.shape or not np.isfinite(s).all():
            raise ValueError(key)
        scores[key] = s
        pred[key] = (s >= 0.38) & allowed
    scores["lex_stack_apart"] = scores["lex_stack"]
    pred["lex_stack_apart"] = restrict(
        pred["lex_stack"], scores["lex_stack"], outer["separate"]
    )
    return pred, scores


def dev(rows, d, y, cache, split):
    preds = {}
    scores = {}
    oof = []
    for i, (tr, te) in enumerate(grouped(rows, split)):
        pieces = [
            (b, chunk(f"{i}_{j}", tr[a], tr[b], cache, rows, split))
            for j, (a, b) in enumerate(grouped([rows[t] for t in tr], split))
        ]
        outer = chunk(f"{i}_outer", tr, te, cache, rows, split)
        oof.append((te, outer))
        p, s = second(
            combine(pieces, len(tr)), outer, y[tr], d["mask"][tr], d["mask"][te]
        )
        for k in p:
            preds.setdefault(k, np.zeros_like(y, bool))[te] = p[k]
            scores.setdefault(k, np.zeros_like(y, float))[te] = s[k]
        print("split", split, "fold", i, flush=True)
    with np.load(OUT / ("decisions.npz" if split == 42 else "resplit.npz")) as z:
        for k in ["pho_stack", "lex_stack", "lex_stack_apart"]:
            np.testing.assert_array_equal(preds[k], z[k])
    return preds, scores, combine(oof, len(y))


def freeze(name, p, s):
    path = EXP / (name + ".npz")
    saved = {**p, **{"scores_" + k: v for k, v in s.items()}}
    if path.exists():
        with np.load(path) as z:
            for k, v in saved.items():
                np.testing.assert_allclose(v, z[k], rtol=1e-10, atol=1e-12)
    else:
        with path.with_suffix(".tmp").open("wb") as fp:
            np.savez(fp, **saved)
        path.with_suffix(".tmp").replace(path)
    return sha(path)


def assess(rows, y, p, s):
    groups = {
        g: np.array([r["group"] == g for r in rows]) for g in ("skin", "hair", "makeup")
    }
    if not len(y) or not y.any() or not all(v.any() for v in groups.values()):
        return dict(status="INSUFFICIENT", n=len(y))
    table = {k: metrics(rows, y, v, s[k], groups) for k, v in p.items()}
    draws = paired(rows, y, p)
    for k, v in table.items():
        v["interval"] = interval(draws[k])
        v["errors"] = diagnose(y, p[k])
        v["checks"] = {
            t: v[t] >= threshold if v[t] is not None else False
            for t, threshold in LIMITS4.items()
        }
    delta = {
        k: dict(
            gain=table[PRIMARY]["pair"] - v["pair"],
            ci=interval(draws[PRIMARY] - draws[k]),
        )
        for k, v in table.items()
    }
    delta["multi_minus_single"] = dict(
        gain=table["multi"]["pair"] - table["single"]["pair"],
        ci=interval(draws["multi"] - draws["single"]),
    )
    return dict(
        status="SCORED",
        n=len(y),
        families=len(set(r["family"] for r in rows)),
        pairs=y.reshape(-1, 3).sum(0).tolist(),
        metrics=table,
        delta=delta,
        met=all(table[PRIMARY]["checks"].values()),
        control=max(["lex_stack", "lex_stack_apart"], key=lambda k: table[k]["pair"]),
    )


def main():
    new, _ = prepare()
    rows, d, y, extra, _, _, _, cache = replay()
    if not (DOC / "training.json").is_file():
        raise ValueError("Missing P15")
    result = dict(
        primary=PRIMARY,
        thresholds=LIMITS4,
        code=sha(Path(__file__)),
        training=sha(DOC / "training.json"),
        hashes={},
    )
    start = time.perf_counter()
    for split in (42, 137):
        p, s, inner = dev(rows, d, y, cache, split)
        result["hashes"][str(split)] = freeze(str(split), p, s)
        result[str(split)] = assess(rows, y, p, s)
        if split == 42:
            # Never use any human P16 labels here. Fit the final stack on 299 OOF predictions.
            groups = [r["group"] for r in new]
            if sha(EXP / "base.npz") != load(DOC / "features.json")["base"]:
                raise ValueError("Base changed")
            with np.load(EXP / "base.npz") as v:
                outer = external_block(v, groups)
            h = read(
                "external",
                np.arange(len(rows)),
                np.arange(len(rows) + len(extra), len(rows) + len(extra) + len(new)),
            )
            blind, raw = second(inner, attach(outer, h), y, d["mask"], eligible(groups))
            result["hashes"]["external"] = freeze("frozen", blind, raw)
            locked(
                DOC / "frozen.json",
                dict(
                    sha256=result["hashes"]["external"],
                    split=sha(DOC / "split.json"),
                    code=result["code"],
                    training=result["training"],
                    samples=len(new),
                ),
            )
    locked(DOC / "dev.json", result)
    print("seconds", round(time.perf_counter() - start, 2))
    for split in ("42", "137"):
        for k, v in result[split]["metrics"].items():
            print(split, k, *[round(100 * v[t], 2) for t in LIMITS4])


if __name__ == "__main__":
    main()
