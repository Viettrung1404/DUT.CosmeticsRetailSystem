"""Independent check of aggregated counts, paired uncertainty and human repeatability."""

from collections import Counter

import numpy as np

from annotation.round2_data import DIR, DOC, load, save, sha
from evaluation.g3 import CLASSES, bins, diagnose, folds, truth
from evaluation.round2_replay import replay


def pairs(y, p):
    a = np.asarray(y, bool)
    b = np.asarray(p, bool)
    tp = np.count_nonzero(a & b, axis=1)
    return np.column_stack([tp, b.sum(1) - tp, a.sum(1) - tp])


def f1(c):
    tp, fp, fn = np.moveaxis(c, -1, 0)
    return 2 * tp / np.maximum(1, 2 * tp + fp + fn)


def paired(rows, y, models):
    products = sorted({r["family"] for r in rows})
    rng = np.random.default_rng(42)
    draws = rng.integers(0, len(products), size=(2000, len(products)))

    def dist(p):
        c = pairs(y, p)
        grouped = np.zeros((len(products), 3), int)
        np.add.at(grouped, [products.index(r["family"]) for r in rows], c)
        return f1(grouped[draws].sum(axis=1))

    return {k: dist(p) for k, p in models.items()}


def interval(delta):
    return np.percentile(delta, [2.5, 97.5]).tolist()


def reliability(entries):
    originals = {r["id"]: truth(r) for r in entries if not r["blind"]}
    repeated = [r for r in entries if r["blind"]]
    same = shared = exact = total = 0
    differences = Counter()
    for r in repeated:
        a = originals[r["id"]]
        b = truth(r)
        aa = {k for k, s in a}
        bb = {k for k, s in b}
        common = aa & bb
        total += len(aa) + len(bb)
        shared += len(common)
        exact += int(a == b)
        for k in common:
            if {s for i, s in a if i == k} == {s for i, s in b if i == k}:
                same += 1
            else:
                differences[k] += 1
    return dict(
        exact_reviews=exact,
        n=len(repeated),
        common=shared,
        agreed=same,
        aspect_f1=2 * shared / total if total else None,
        sent_agreement=same / shared if shared else None,
        differing_aspects=dict(differences),
    )


def run():
    rows, d, y, valid, before, after, thresholds, new = replay()
    result = load(DOC / "results.json")
    entries = load(DIR / "session.json")["rows"]
    rep = reliability(entries)
    q = load(DOC / "quality.json")
    assert (
        rep["sent_agreement"] == q["sentiment_agreement"]
        and rep["aspect_f1"] == q["aspect_f1"]
    )
    assert len(valid) == result["extra"] and len(rows) == result["evaluation"]
    edits = sum(
        (r["kind"], r["tags"]) != (r["suggested_kind"], r["suggestions"]) for r in valid
    )
    assert edits == q["edited"]
    y_new = bins([truth(r) for r in valid], CLASSES)
    groups = {}
    for g in ["skin", "makeup", "hair"]:
        group = np.array([r["group"] == g for r in valid])
        groups[g] = dict(
            reviews=int(group.sum()),
            families=len({r["family"] for r in valid if r["group"] == g}),
            by_polarity=y_new[group].reshape(-1, 3).sum(0).tolist(),
        )
    ref = after["context"]
    old = before["context"]
    dist = paired(rows, y, {**after, **{"old_" + k: v for k, v in before.items()}})
    for k, p in after.items():
        for phase, model in [("before", before[k]), ("after", p)]:
            c = pairs(y, model).sum(0)
            assert c.tolist() == [result[phase][k][s] for s in ("tp", "fp", "fn")]
            assert abs(f1(c) - result[phase][k]["pair"]) < 1e-12
        np.testing.assert_allclose(
            interval(dist[k] - dist["old_" + k]), result["delta95"][k]
        )
    lex = [k for k in after if k != "context"]
    ctl = max(lex, key=lambda k: f1(pairs(y, after[k]).sum(0)))
    assert ctl == result["control"]
    interval_b = interval(dist["context"] - dist[ctl])
    np.testing.assert_allclose(interval_b, result["decision"]["delta95"])
    margin = result["after"]["context"]["pair"] - result["after"][ctl]["pair"]
    gate = load(DOC / "gate.json")
    assert (margin >= 0.03 and interval_b[0] > 0) == (gate["B"] == "GO")
    assert all(
        check["value"] >= check["target"]
        for check in result["decision"]["checks"].values()
    ) == (gate["A"] == "GO")
    assert gate["repeat_check"] == (
        rep["n"] >= 6 and rep["aspect_f1"] >= 0.8 and rep["sent_agreement"] >= 0.8
    )
    unchanged = np.zeros_like(ref)
    fold_stats = []
    for i, (tr, te) in enumerate(folds(rows)):
        unchanged[te] = (new[f"{i}_outer"]["context"] >= thresholds[i]["context"]) & d[
            "mask"
        ][te]
        fold_stats.append(
            dict(
                n=len(te),
                before=float(f1(pairs(y[te], old[te]).sum(0))),
                after=float(f1(pairs(y[te], ref[te]).sum(0))),
                old_threshold=thresholds[i]["context"],
                new_threshold=result["thresholds"][i]["context"],
            )
        )
    sentiment = {}
    for j, s in enumerate(["pos", "neg", "neu"]):
        t = y[:, j::3]
        z = paired(rows, t, {"before": old[:, j::3], "after": ref[:, j::3]})
        sentiment[s] = dict(delta95=interval(z["after"] - z["before"]), by_group={})
        for g in groups:
            gix = np.array([r["group"] == g for r in rows])
            sentiment[s]["by_group"][g] = pairs(t[gix], ref[gix, j::3]).sum(0).tolist()
    aspect = {}
    for j, (name, _) in enumerate(CLASSES[::3]):
        ix = slice(3 * j, 3 * j + 3)
        aspect[name] = dict(
            extra=y_new[:, ix].sum(0).tolist(),
            counts=pairs(y[:, ix], ref[:, ix]).sum(0).tolist(),
            neutral=pairs(y[:, ix.start + 2 : ix.stop], ref[:, ix.start + 2 : ix.stop])
            .sum(0)
            .tolist(),
        )
    audit = dict(
        review=rep,
        primary_seconds=sum(r["seconds"] for r in valid),
        blind_seconds=sum(r["seconds"] for r in entries if r["blind"]),
        primary_under_one_second=sum(r["seconds"] < 1 for r in valid),
        unchanged_hints=len(valid) - edits,
        groups=groups,
        folds=fold_stats,
        by_sentiment=sentiment,
        aspects=aspect,
        errors=diagnose(y, ref),
        unseen_pair_types_before=int((y.sum(0) == 0).sum()),
        unseen_pair_types_after=int(((y.sum(0) + y_new.sum(0)) == 0).sum()),
        after_old_threshold=float(f1(pairs(y, unchanged).sum(0))),
        vs_best_in_each_draw=interval(
            dist["context"] - np.maximum.reduce([dist[k] for k in lex])
        ),
        matches=sorted(after),
        hashes={
            k: sha(DOC / k)
            for k in ["quality.json", "gate.json", "results.json", "PLAN.md"]
        },
    )
    dest = DOC / "verification.json"
    if dest.exists():
        if load(dest) != audit:
            raise ValueError("Changed audit")
    else:
        save(dest, audit)
    print(
        "Verified repeat consistency, per-fold selection, counts, paired intervals and Gate 3R."
    )


if __name__ == "__main__":
    run()
