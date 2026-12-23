"""Nested, product-disjoint development evaluation for the locked P09 cohort."""

import json
import random
import time

import numpy as np

from evaluation.context import LAYERS, OUT
from evaluation.evidence import (
    combine,
    eligible,
    fit_head,
    fit_word,
    infer_head,
    infer_word,
    pool,
    targets,
    tfidf,
    words,
)
from evaluation.lora_probe import dataset
from evaluation.pilot import (
    CLASSES,
    ROOT,
    bins,
    bootstrap,
    classifier,
    decode,
    folds,
    neural,
    score,
    truth,
)
from scripts.progress import verify_local

REPORT = ROOT.parent / "docs/beautybert/P10"
PHO = ["word6", "word9", "word12"]
CANDIDATES = PHO + [m + suffix for m in PHO for suffix in ("+lex", "+B2")]
GRID = np.arange(1, 100) / 100


def extract(rows):
    with np.load(OUT / "features.npz") as f:
        data = dict(f)
    texts = np.array([r["text"] for r in rows])
    data.update(
        texts=texts,
        lex=words(texts, data["spans"]),
        mask=eligible([r["group"] for r in rows]),
    )
    return data


def fit_predict(data, train, te, outer=False):
    tr = np.array(list(train))
    y = bins([truth(r) for r in train.values()], CLASSES)
    vec, x = tfidf(data["texts"][tr])
    scores = {"B2": classifier(x, vec.transform(data["texts"][te]), y)}
    owners = data["spans"][:, 0]
    ti, vi = np.isin(owners, tr), np.isin(owners, te)
    labels = targets(data["spans"][ti], train)
    for name in ["lex", *PHO]:
        m = fit_word(name, data[name][ti], labels)
        scores[name] = pool(infer_word(name, m, data[name][vi]), owners[vi], te)
    for layer in LAYERS:
        h = data[f"review{layer}"]
        scores[f"mean{layer}"] = infer_head(
            fit_head(h[tr], y.astype(np.float32)), h[te]
        )
        if outer and layer == 12:
            # Preserve P09 dynamic padding, batch order and GPU reductions for the historical control.
            scores["B3"], _ = neural(
                list(data["texts"][tr]), list(data["texts"][te]), y, False
            )
        elif outer or layer == 12:
            scores["B3" if layer == 12 else f"lr{layer}"] = classifier(h[tr], h[te], y)
    # Same contextual word features, but supervise every word with the review labels.
    all_labels = np.zeros((len(data["texts"]), len(CLASSES)), np.float32)
    all_labels[tr] = y
    for layer in (6, 9):
        word = data[f"word{layer}"]
        broad = fit_head(word[ti], all_labels[owners[ti]])
        scores[f"broadcast{layer}"] = pool(infer_head(broad, word[vi]), owners[vi], te)
    return combine(scores)


def tune(y, scores):
    tp = np.zeros(len(GRID))
    total = tp.copy()
    for a, v in [(y.astype(bool), tp), (np.ones_like(y, bool), total)]:
        ordered = np.sort(scores[a])
        v[:] = len(ordered) - np.searchsorted(ordered, GRID)
    f = 2 * tp / np.maximum(total + y.sum(), 1)
    best = f.argmax()
    return float(f[best]), float(GRID[best])


def select(y, raw, mask):
    return {name: tune(y, np.where(mask, s, 0)) for name, s in raw.items()}


def training(rows, idx):
    return {i: rows[i] for i in random.Random(42).sample(list(idx), len(idx))}


def inner(rows, data, tr):
    oof = {}
    for a, b in folds([rows[i] for i in tr]):
        for name, s in fit_predict(data, training(rows, tr[a]), tr[b]).items():
            oof.setdefault(name, np.zeros((len(tr), len(CLASSES))))[b] = s
    return oof


def counts(y, p):
    return np.stack([(y & p).sum(1), ((1 - y) & p).sum(1), (y & ~p).sum(1)], 1)


def measures(y, p):
    tp, fp, fn = map(int, counts(y, p).sum(0))
    return dict(
        tp=tp,
        fp=fp,
        fn=fn,
        precision=tp / max(tp + fp, 1),
        recall=tp / max(tp + fn, 1),
        f1=2 * tp / max(2 * tp + fp + fn, 1),
    )


def evaluate(rows, data):
    y = bins([truth(r) for r in rows], CLASSES)
    mask = data["mask"]
    predictions = {}
    conditional = {}
    choices = []
    full = {}
    for i, (tr, te) in enumerate(folds(rows)):
        start = time.perf_counter()
        oof = inner(rows, data, tr)
        tuned = select(y[tr], oof, mask[tr])
        test = fit_predict(data, training(rows, tr), te, True)
        for name in oof:
            full.setdefault(name, np.zeros_like(y, float))[te] = test[name]
        for name in ["B4", "unit", "sqrt"]:
            test[name] = np.load(OUT / f"{name}_{i}.npy")
        freq = y[tr].mean(0)

        def add(key, name, threshold, restrict=True):
            raw = test[name]
            pred = (raw >= threshold) & (mask[te] if restrict else True)
            predictions.setdefault(key, np.zeros_like(y, bool))[te] = pred
            cond = decode(raw, freq)[1]
            conditional.setdefault(key, np.zeros_like(y))[te] = bins(cond, CLASSES)

        for name in ["B2", "B3", "lr6", "lr9", "B4", "unit", "sqrt"]:
            add(name, name, 0.5, False)
            add(name + "_mask", name, 0.5)
        for name, (_, threshold) in tuned.items():
            add(name + "_tuned", name, threshold)
        for name in ["B2", "B3"]:
            value, t = tune(y[tr], oof[name])
            add(name + "_threshold", name, t, False)
            tuned[name + "_threshold"] = (value, t)
        selected = {}
        for key, family in [("Pho", PHO), ("Mix", CANDIDATES)]:
            chosen = max(family, key=lambda name: tuned[name][0])
            selected[key] = chosen
            add(key, chosen, tuned[chosen][1])
        choices.append(
            dict(
                train=len(tr), test=len(te), selected=selected, inner_f1_threshold=tuned
            )
        )
        print(i, selected, round(time.perf_counter() - start, 2), flush=True)

    def sets(mat):
        return [{CLASSES[i] for i in np.flatnonzero(row)} for row in mat]

    results = {}
    groups = np.array([r["group"] for r in rows])
    empty = y.sum(1) == 0
    for name, p in predictions.items():
        stats = measures(y, p)
        stats.update(score(sets(y), sets(p), sets(conditional[name])))
        stats["outside"] = int((p & ~mask).sum())
        stats["empty_fp"] = int(p[empty].sum())
        stats["empty_hit"] = int(p[empty].any(1).sum())
        stats["multiple"] = measures(y[y.sum(1) > 1], p[y.sum(1) > 1])
        stats["rare"] = measures(y[:, y.sum(0) < 10], p[:, y.sum(0) < 10])
        stats["by_class"] = (
            [measures(y[:, j : j + 1], p[:, j : j + 1]) for j in range(len(CLASSES))]
            if name in ("Pho", "Mix", "lex_tuned")
            else None
        )
        stats["groups"] = {
            g: measures(y[groups == g], p[groups == g]) for g in sorted(set(groups))
        }
        stats["sent"] = {
            s: measures(y[:, j::3], p[:, j::3])
            for j, s in enumerate(["pos", "neg", "neu"])
        }
        stats["folds"] = [measures(y[te], p[te])["f1"] for _, te in folds(rows)]
        results[name] = stats
        print(name, round(stats["pair"], 4), stats["tp"], stats["fp"], flush=True)
    history = json.loads(
        (ROOT / "experiments/4acd0f0c6bba-bf5e1036/validation.json").read_bytes()
    )["scores"]["1.0"]
    for name, expected in [
        ("B2", (234, 120, 286)),
        ("B3", (280, 583, 240)),
        ("B4", (269, 1134, 251)),
    ]:
        actual = tuple(counts(y, predictions[name]).sum(0))
        if actual != expected or not np.array_equal(
            counts(y, predictions[name]), history[name]["counts"]
        ):
            raise ValueError((name, actual))
    c = {name: {"counts": counts(y, p)} for name, p in predictions.items()}
    intervals = {
        name: {
            base: bootstrap(rows, c[name], c[base])
            for base in (
                "B2",
                "B2_tuned",
                "B3",
                "B4",
                "lex_tuned",
                "Pho",
                "broadcast6_tuned",
                "mean6_tuned",
            )
        }
        for name in ["Pho", "Mix", "word6_tuned"]
    }
    final = select(y, full, mask)
    chosen = max(PHO, key=lambda name: final[name][0])
    mix = max(CANDIDATES, key=lambda name: final[name][0])
    np.savez(OUT / "oof.npz", **predictions)
    return dict(
        n=len(rows),
        products=len({r["family"] for r in rows}),
        support=y.sum(0).tolist(),
        unknown=int(data["unknown"]),
        length_sum=int(data["lengths"].sum()),
        truncated=int((data["lengths"] > 128).sum()),
        words=len(data["lex"]),
        outer=choices,
        metrics=results,
        delta95=intervals,
        refit=dict(
            model=chosen,
            threshold=final[chosen][1],
            mix=mix,
            mix_threshold=final[mix][1],
        ),
    )


def main():
    verify_local()
    rows = dataset()
    if len(rows) != 299:
        raise ValueError("Cohort changed")
    results = evaluate(rows, extract(rows))
    (REPORT / "metrics.json").write_text(
        json.dumps(results, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
