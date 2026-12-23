"""Gate 4.1 first study. External predictions stay private, no blind targets loaded."""

from pathlib import Path

import numpy as np

from annotation.g41 import DOC, EXP, GROUPS, annotated, batch, load, locked, sha
from annotation.gate4 import DOC as DOC4
from annotation.gate4 import EXP as EXP4
from evaluation.evidence import eligible
from evaluation.g3 import CLASSES, bins, diagnose, truth
from evaluation.g3_score import metrics
from evaluation.g4_score import LIMITS4, combine, relative
from evaluation.resplit_base import grouped
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import replay
from evaluation.verify_pairs import restrict, stack
from evaluation.verify_resplit import make_block


def private_npz(name, **a):
    path = EXP / (name + ".npz")
    if path.exists():
        with np.load(path) as z:
            if set(z.files) != set(a):
                raise ValueError("Keys")
            for k, v in a.items():
                np.testing.assert_allclose(z[k], v, rtol=1e-10, atol=1e-12)
    else:
        with path.with_suffix(".tmp").open("wb") as fp:
            np.savez(fp, **a)
        path.with_suffix(".tmp").replace(path)
    return sha(path)


def summarize(rows, y, p, s, primary):
    groups = {g: np.array([r["group"] == g for r in rows]) for g in GROUPS}
    if not len(rows) or not all(i.any() for i in groups.values()) or not y.any():
        raise ValueError("Missing coverage")
    dist = paired(rows, y, p)
    result = {}
    for k, v in p.items():
        entry = metrics(rows, y, v, s[k], groups)
        entry.update(
            errors=diagnose(y, v),
            interval=interval(dist[k]),
            delta=interval(dist[primary] - dist[k]),
            checks={a: entry[a] >= t for a, t in LIMITS4.items()},
        )
        result[k] = entry
    return dict(
        metrics=result,
        primary=primary,
        n=len(y),
        families=len({r["family"] for r in rows}),
        pairs=y.reshape(-1, 3).sum(0).tolist(),
        met=all(result[primary]["checks"].values()),
    )


def report(data):
    print(data["n"], data["pairs"])
    for k, v in data["metrics"].items():
        print(k, *[round(100 * v[a], 2) for a in LIMITS4])


def extra_features():
    for k, digest in load(DOC / "cache.json").items():
        if sha(EXP / (k + ".npz")) != digest:
            raise ValueError(k)
    with np.load(EXP / "human.npz") as h, np.load(EXP / "aug.npz") as a:

        def cols(v):
            return np.dstack(
                [
                    relative(v["pho"][:, :, 0]),
                    relative(v["pho"][:, :, 1]),
                    relative(v["pho"][:, :, 2]),
                    relative(v["lex"][:, :, 0]),
                ]
            )

        return dict(
            human=cols(h),
            aug=cols(a),
            span=np.dstack(
                [
                    cols(a),
                    *[
                        relative(a[k])
                        for k in [
                            "two_stage0",
                            "two_stage1",
                            "two_stage2_sep",
                            "lexical1",
                            "lexical2_sep",
                        ]
                    ],
                ]
            ),
        )


def read_result(name):
    with np.load(EXP / (name + ".npz")) as z:
        p = {k: z[k] for k in z.files if not k.startswith("score_")}
        s = {k: z["score_" + k] for k in p}
    return p, s


def save_result(name, p, s):
    return private_npz(name, **p, **{"score_" + k: v for k, v in s.items()})


def apply(x, z, y, mask, allowed, extra, tr, te, initial):
    scores = initial.copy()
    for k, data in extra.items():
        scores[k] = stack(np.dstack([x, data[tr]]), y, mask, np.dstack([z, data[te]]))[
            "stack"
        ]
    scores["uniform"] = (scores["pho_stack"] + scores["aug"] + scores["span"]) / 3
    scores["balanced"] = scores["uniform"]
    p = {k: (s >= 0.38) & allowed for k, s in scores.items()}
    p["balanced"] = (scores["balanced"] >= np.tile([0.38, 0.33, 0.25], 14)) & allowed
    return p, scores


def evaluate_unused(name, primary, subset="challenge"):
    p, s = read_result(name)
    q = batch(subset)
    offset = 0 if subset == "challenge" else len(batch("challenge"))
    if subset == "blind" and not (DOC / "frozen.json").exists():
        raise ValueError("Freeze first")
    lookup = {r["id"]: offset + i for i, r in enumerate(q)}
    rows = annotated(subset)
    ix = [lookup[r["id"]] for r in rows]
    y = bins([truth(r) for r in rows], CLASSES)
    return summarize(
        rows,
        y,
        {k: v[ix] for k, v in p.items()},
        {k: v[ix] for k, v in s.items()},
        primary,
    )


def main():
    rows, d, y, _, _, _, _, cache = replay()
    meta = load(DOC4 / "dev.json")
    ext = extra_features()
    table = dict(
        script=sha(Path(__file__)),
        cache=sha(DOC / "cache.json"),
        inputs=sha(DOC / "inputs.json"),
        hashes={},
    )
    for seed in [42, 137]:
        key = str(seed)
        path = EXP4 / (key + ".npz")
        if sha(path) != meta["hashes"][key]:
            raise ValueError("Control drift")
        with np.load(path) as a:
            baseline = {
                k: a["scores_" + k] for k in ("pho_stack", "multi", "lex_stack")
            }
            apart = a["lex_stack_apart"]
        parts = []
        sp = []
        oof = []
        for i, (tr, te) in enumerate(grouped(rows, seed)):
            inner = combine(
                [
                    (b, make_block(f"{i}_{j}", tr[a], tr[b], cache, rows, seed))
                    for j, (a, b) in enumerate(grouped([rows[k] for k in tr], seed))
                ],
                len(tr),
            )
            outer = make_block(f"{i}_outer", tr, te, cache, rows, seed)
            oof.append((te, outer))
            p, s = apply(
                inner["pho"],
                outer["pho"],
                y[tr],
                d["mask"][tr],
                d["mask"][te],
                ext,
                tr,
                te,
                {k: v[te] for k, v in baseline.items()},
            )
            p["lex_stack_apart"] = apart[te]
            s["lex_stack_apart"] = s["lex_stack"]
            parts.append((te, p))
            sp.append((te, s))
            print(seed, i, flush=True)
        p, s = combine(parts, len(y)), combine(sp, len(y))
        table["hashes"][key] = save_result("first" + key, p, s)
        table[key] = summarize(rows, y, p, s, "balanced")
        for k in ["multi", "pho_stack", "lex_stack_apart", "lex_stack"]:
            if table[key]["metrics"][k]["pair"] != meta[key]["metrics"][k]["pair"]:
                raise ValueError(k)
        report(table[key])
        if seed == 42:
            external_train = combine(oof, len(y))
    new = batch("challenge") + batch("blind")
    mask = eligible([r["group"] for r in new])
    with np.load(EXP / "external.npz") as z:
        initial = {
            side + "_stack": stack(external_train[side], y, d["mask"], z[side])["stack"]
            for side in ["pho", "lex"]
        }
        p, s = apply(
            external_train["pho"],
            z["pho"],
            y,
            d["mask"],
            mask,
            ext,
            np.arange(299),
            np.arange(299, 299 + len(new)),
            initial,
        )
        p["lex_stack_apart"] = restrict(p["lex_stack"], s["lex_stack"], z["lex_sep"])
        s["lex_stack_apart"] = s["lex_stack"]
    table["hashes"]["external"] = save_result("first_external", p, s)
    table["challenge"] = evaluate_unused("first_external", "balanced")
    report(table["challenge"])
    locked(DOC / "first.json", table)


if __name__ == "__main__":
    main()
