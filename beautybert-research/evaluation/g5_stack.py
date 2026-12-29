"""P19. Verify each product-disjoint validation index before stacking."""

from pathlib import Path
from time import perf_counter
import numpy as np
from annotation.g5 import DATA, EXP, DOC, BEFORE, training, subset, load, locked, sha
from evaluation.g5_base import read
from evaluation.g41b_features import read as earlier
from evaluation.g41b_models import (
    branches,
    scores,
    predict,
    stack,
    combine,
    eligible,
    levels,
    adjust,
    restrict,
    extra_features,
    auxiliary,
    read_result,
)
from evaluation.g41b_final import language, propose
from evaluation.g41_eval import summarize, report, relative
from evaluation.resplit_base import grouped

MODES = ("max", "attention", "evidence")
PRIMARY = "evidence"


def block(key, tr, te, trained):
    path = EXP / ("nn_" + key + ".npz")
    if sha(path) != trained["folds"][key]["sha"]:
        raise ValueError(key)
    with np.load(path) as z:
        np.testing.assert_array_equal(z["tr"], np.r_[tr, np.arange(299, 798)])
        np.testing.assert_array_equal(z["te"], te)
        out = {}
        for k in MODES:
            # Only review logits for max/attention. Same independent evidence peak for all.
            q = z[k].mean(0)
            out[k] = np.dstack([relative(q[:, :, j]) for j in (0, 1)])
        out["direct"] = z["evidence"].mean(0)[:, :, 0]
    return out


def neural(seed, rows, folds, trained):
    tests = []
    for i, (tr, te, x, z) in enumerate(folds):
        parts = []
        for j, (a, b) in enumerate(grouped([rows[k] for k in tr], int(seed))):
            parts.append((b, block(f"{seed}_{i}_{j}", tr[a], tr[b], trained)))
        outer = block(f"{seed}_{i}_outer", tr, te, trained)
        tests.append((te, outer))
        yield tr, te, x, z, combine(parts, len(tr)), outer
    if seed == "42":
        external = np.arange(798, 798 + len(subset("p17")) + len(subset("p20")))
        yield (
            np.arange(299),
            None,
            None,
            None,
            combine(tests, 299),
            block("external", np.arange(299), external, trained),
        )


def save(name, p, s):
    dest = EXP / (name + ".npz")
    arr = {**p, **{"score_" + k: v for k, v in s.items()}}
    if dest.exists():
        with np.load(dest) as z:
            if set(z.files) != set(arr):
                raise ValueError(name)
            for k, v in arr.items():
                np.testing.assert_allclose(v, z[k], rtol=1e-8, atol=1e-10)
    else:
        with dest.with_suffix(".tmp").open("wb") as h:
            np.savez(h, **arr)
        dest.with_suffix(".tmp").replace(dest)
    return sha(dest)


def data(name):
    with np.load(EXP / (name + ".npz")) as z:
        p = {k: z[k] for k in z.files if not k.startswith("score_")}
        s = {k: z["score_" + k] for k in p}
    return p, s


def assemble(items, raw, new, sep=None, seed=None):
    lev = levels(items)
    old = raw["corrected"]
    s = {}
    for k, v in dict(full=raw["large"], **{k: new[k] for k in MODES}).items():
        bare = adjust((old + v) / 2, lev)
        if k == "full":
            s["full"] = bare
            s["full_language"] = language(items, bare)
        else:
            if k == PRIMARY:
                s["no_language"] = bare
            s[k] = language(items, bare)
    p = predict(items, s)
    mask = eligible([r["group"] for r in items])
    for k in ("pho_stack", "lex_stack"):
        s[k] = raw[k]
        p[k] = (raw[k] >= 0.38) & mask
    s["lex_stack_apart"] = s["lex_stack"]
    p["lex_stack_apart"] = (
        restrict(p["lex_stack"], s["lex_stack"], sep)
        if seed is None
        else read_result("fourth" + seed)[0]["lex_stack_apart"]
    )
    s["direct"] = new["direct"]
    p["direct"] = (s["direct"] >= 0.5) & mask
    if seed:
        po, so = propose(items, seed)
        for k in ("full", "full_language", "pho_stack", "lex_stack_apart"):
            np.testing.assert_array_equal(po[k], p[k])
            np.testing.assert_allclose(so[k], s[k])
    return p, s


def main():
    if not (DOC / "frozen.json").exists() and any(
        (DATA / (k + ".txt")).exists() for k in ("p17", "p20")
    ):
        raise ValueError("labels exist")
    trained = load(DOC / "training.json")
    rows, d, y, _ = training()
    future = subset("p17") + subset("p20")
    dev_lev = levels(rows)
    old = load(BEFORE / "return_dev.json")
    for name in ["large", "dev42", "dev137"]:
        path = BEFORE / ("cache_re_" + name + ".json")
        if old["files"][path.name] != sha(path):
            raise ValueError("control")
    large = earlier("re_large")["x"][:299]
    script = sha(Path(__file__))
    manifest = dict(
        script=script,
        training=sha(DOC / "training.json"),
        base=sha(BEFORE / "return_dev.json"),
        plan=sha(DOC / "PLAN.md"),
        hashes={},
    )
    for seed, folds, oof in branches(rows):
        parts = []
        for i, (tr, te, x, z, inside, outside) in enumerate(
            neural(seed, rows, folds, trained)
        ):
            name = seed + "_" + str(i)
            path = EXP / ("stack_" + name + ".npz")
            meta = path.with_suffix(".json")
            ext = te is None
            if ext:
                name = "external"
            if meta.exists():
                rec = load(meta)
                if (
                    rec["script"] != script
                    or rec["sha"] != sha(path)
                    or rec["training"] != manifest["training"]
                ):
                    raise ValueError(name)
                with np.load(path) as h:
                    out = dict(h)
            else:
                t = perf_counter()
                if ext:
                    base = read("base")
                    x = oof["pho"]
                    z = base["pho"]
                    other = read("large")["x"]
                    level = levels(future)
                else:
                    other = large[te]
                    level = dev_lev[te]
                added = {
                    k: (
                        np.dstack([large[tr], inside[k]]),
                        np.dstack([other, outside[k]]),
                    )
                    for k in MODES
                }
                if ext:
                    added.update(
                        aug=(extra_features()["span"][:299], read("aug")["x"]),
                        corrected=(auxiliary()[:299], read("corrected")["x"]),
                        large=(large, other),
                    )
                out = scores(x, z, y[tr], d["mask"][tr], dev_lev[tr], level, added)
                out["direct"] = outside["direct"]
                if ext:
                    for k in ("lex", "pho"):
                        out[k + "_stack"] = stack(oof[k], y, d["mask"], base[k])[
                            "stack"
                        ]
                    out["sep"] = base["lex_sep"]
                with path.with_suffix(".tmp").open("wb") as fp:
                    np.savez(fp, **out)
                path.with_suffix(".tmp").replace(path)
                locked(
                    meta,
                    dict(
                        sha=sha(path),
                        script=script,
                        training=manifest["training"],
                        seconds=round(perf_counter() - t, 2),
                    ),
                )
                print(name, load(meta)["seconds"], flush=True)
            if ext:
                p, s = assemble(future, out, out, out["sep"])
                manifest["hashes"]["external"] = save("external", p, s)
            else:
                parts.append((te, out))
        p, s = assemble(
            rows, earlier("re_dev" + seed), combine(parts, len(rows)), seed=seed
        )
        manifest["hashes"][seed] = save("cv" + seed, p, s)
        manifest[seed] = summarize(rows, y, p, s, PRIMARY)
        for k in ("full", "full_language", "pho_stack", "lex_stack_apart"):
            if manifest[seed]["metrics"][k]["pair"] != old[seed]["metrics"][k]["pair"]:
                raise ValueError(k)
        report(manifest[seed])
    locked(DOC / "dev.json", manifest)
    locked(
        DOC / "frozen.json",
        dict(
            split=sha(DOC / "split.json"),
            dev=sha(DOC / "dev.json"),
            predictions=manifest["hashes"]["external"],
            primary=PRIMARY,
            order=["p17", "p20"],
        ),
    )


if __name__ == "__main__":
    main()
