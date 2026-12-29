"""Cross-fitted product stacks, with held-out Tiki scores saved but never printed."""

from pathlib import Path
import numpy as np
from annotation.g41b import DATA, DOC, EXP, tagged, batch, sha, locked, load
from evaluation.g41b_features import persist, read
from evaluation.g41_eval import (
    CLASSES,
    bins,
    truth,
    report,
    summarize,
    extra_features,
    read_result,
    grouped,
    replay,
    stack,
    make_block,
    combine,
    eligible,
    restrict,
)
from evaluation.g41_precision import adjust
from evaluation.g41_refine import levels, auxiliary


def predict(rows, s):
    mask = eligible([r["group"] for r in rows])
    return {k: (v >= np.tile([0.38, 0.33, 0.25], 14)) & mask for k, v in s.items()}


def scores(x, z, y, mask, ltr, lte, features):
    def score(u, v):
        return stack(u, y, mask, v)["stack"]

    def learned(a, b):
        u = np.dstack([x, a])
        v = np.dstack([z, b])
        base = score(u, v)

        def add(data, l):
            return np.dstack([data[:, 2::3], l, l >= 2])

        nei = stack(add(u, ltr), y[:, 2::3], mask[:, 2::3], add(v, lte))["stack"]
        return base, nei

    result = {}
    for k, (a, b) in features.items():
        full, neu = learned(a, b)
        if k == "aug":
            result[k] = score(
                np.dstack([x, a[:, :, :12]]), np.dstack([z, b[:, :, :12]])
            )
            result["span"] = full
            continue
        if k == "corrected":
            full = (result["span"] + result["aug"] + full) / 3
        full[:, 2::3] = (full[:, 2::3] + neu) / 2
        result[k] = full
    return result


def branches(rows):
    _, _, _, _, _, _, _, cache = replay()
    for seed in (42, 137):
        oof = []
        folds = []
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
            folds.append((tr, te, inner["pho"], outer["pho"]))
        yield str(seed), folds, combine(oof, len(rows))


def models(rows, d, y, target_examples, external):
    level = levels(rows)
    future = target_examples + external
    future_level = levels(future)
    aug = extra_features()["span"][: len(rows)]
    corrected = auxiliary()[: len(rows)]
    new = {k: read(k)["x"] for k in ("joint", "tiki")}
    new["combined"] = np.dstack(list(new.values()))
    for seed, folds, oof in branches(rows):

        def dev():
            parts = []
            for tr, te, x, z in folds:
                scores_by_fold = scores(
                    x,
                    z,
                    y[tr],
                    d["mask"][tr],
                    level[tr],
                    level[te],
                    {k: (v[tr], v[te]) for k, v in new.items()},
                )
                parts.append((te, scores_by_fold))
            out = combine(parts, len(rows))
            old = load(DOC.parent / "Gate41/fourth.json")
            if (
                sha(EXP.parent / "gate41" / ("fourth" + seed + ".npz"))
                != old["hashes"][seed]
            ):
                raise ValueError("drift")
            _, earlier = read_result("fourth" + seed)
            out.update(
                corrected=earlier["special"],
                pho_stack=earlier["pho_stack"],
                lex_stack=earlier["lex_stack"],
            )
            np.testing.assert_allclose(
                adjust(out["corrected"], level), earlier["precision"]
            )
            return out

        persist("dev" + seed, dev)
        if seed == "42":

            def ext():
                base = read("base")
                out = scores(
                    oof["pho"],
                    base["pho"],
                    y,
                    d["mask"],
                    level,
                    future_level,
                    dict(
                        aug=(aug, read("aug")["x"]),
                        corrected=(corrected, read("corrected")["x"]),
                    ),
                )
                for k in ["lex", "pho"]:
                    out[k + "_stack"] = stack(oof[k], y, d["mask"], base[k])["stack"]
                n = len(target_examples)
                out["sep"] = base["lex_sep"]
                out.update(
                    scores(
                        oof["pho"],
                        base["pho"][n:],
                        y,
                        d["mask"],
                        level,
                        future_level[n:],
                        {k: (v[: len(rows)], v[len(rows) :]) for k, v in new.items()},
                    )
                )
                return out

            persist("ext", ext)


def variants(rows, key):
    raw = read("ext" if key in ("train", "blind") else "dev" + key)
    if key in ("train", "blind"):
        raw = {
            k: (v[-len(rows) :] if key == "blind" else v[: len(rows)])
            for k, v in raw.items()
            if key == "blind" or k not in ("joint", "tiki", "combined")
        }
    old = raw["corrected"]
    z = {"precision": old}
    if key != "train":
        z.update(
            joint=(old + raw["joint"]) / 2,
            dual=(old + raw["joint"] + raw["tiki"]) / 3,
            combined=(old + raw["combined"]) / 2,
        )
    s = {k: adjust(v, levels(rows)) for k, v in z.items()}
    p = predict(rows, s)
    mask = eligible([r["group"] for r in rows])
    for k in ("pho_stack", "lex_stack"):
        s[k] = raw[k]
        p[k] = (raw[k] >= 0.38) & mask
    s["lex_stack_apart"] = s["lex_stack"]
    if key in ("train", "blind"):
        p["lex_stack_apart"] = restrict(p["lex_stack"], s["lex_stack"], raw["sep"])
    else:
        p["lex_stack_apart"] = read_result("fourth" + key)[0]["lex_stack_apart"]
    return p, s, z


def main():
    from evaluation.g3 import inputs

    rows, d, y = inputs()
    train = tagged("train")
    models(rows, d, y, train, batch("blind"))
    table = dict(
        script=sha(Path(__file__)),
        method=sha(DOC / "METHOD.md"),
        inputs=sha(DOC / "inputs.json"),
        files={p.name: sha(p) for p in DOC.glob("cache_*.json")},
    )
    for key in ("42", "137", "train"):
        items = train if key == "train" else rows
        gold = bins([truth(r) for r in items], CLASSES) if key == "train" else y
        p, s, _ = variants(items, key)
        block = summarize(items, gold, p, s, "precision" if key == "train" else "dual")
        table[key] = block
        print(key)
        report(block)
    locked(DOC / "models.json", table)


if __name__ == "__main__":
    main()
