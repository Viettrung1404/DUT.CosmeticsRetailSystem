"""Gate 3S. Select in inner folds only, then compare all methods on identical reviews."""

import itertools

import numpy as np
from sklearn.metrics import f1_score

from annotation.round2_data import load
from evaluation.g3 import CLASSES, diagnose, folds, save, slices
from evaluation.g3_score import decide, metrics
from evaluation.p10 import measures, tune
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import replay
from evaluation.stage3s import DOC, OUT, signature

VARIANTS = ["word", "span", "average"]


def read_fold(name, train, test, method):
    with np.load(OUT / (name + ".npz")) as d:
        if d["version"].item() != signature():
            raise ValueError("Cache drift")
        np.testing.assert_array_equal(train, d["tr"])
        np.testing.assert_array_equal(test, d["te"])
        return d[method + "_meta"], d[method + "_probs"]


def peak_scores(meta, n):
    top = meta[meta[:, 5] == 1]
    if len(top) != n * 14:
        raise ValueError("Missing top region")
    scores = np.full((n, 14), np.nan)
    scores[top[:, 0].astype(int), top[:, 1].astype(int)] = top[:, 2]
    if not np.isfinite(scores).all():
        raise ValueError("Duplicate top")
    return scores


def decode(meta, q, mask, cfg, minimum=0):
    n = len(mask)
    i, a = meta[:, :2].astype(int).T
    top = meta[:, 5] == 1
    scores = q[VARIANTS.index(cfg["variant"])] * np.array(
        [1, cfg["negative"], cfg["neutral"]]
    )
    scores = scores / scores.sum(1, keepdims=True)
    conditional = np.zeros((n, 14, 3))
    conditional[i[top], a[top]] = scores[top]
    chosen = scores.argmax(1)
    active = (
        (meta[:, 2] >= cfg["threshold"]) & mask[i, 3 * a] & (scores.max(1) >= minimum)
    )
    output = np.zeros((n, 42), bool)
    j = 3 * a + chosen
    output[i[active], j[active]] = True
    return output, conditional.reshape(n, 42), active, j


def select(meta, q, mask, y):
    present = y.reshape(len(y), 14, 3).any(2)
    gated = np.where(mask[:, ::3], peak_scores(meta, len(y)), 0)
    aspect_f1, t = tune(present, gated)
    y3 = y.reshape(-1, 3)
    valid = y3.any(1)
    best = None
    for variant, neg, neu in itertools.product(
        VARIANTS, (1, 0.75, 1.25), (1, 0.75, 1.25)
    ):
        cfg = dict(variant=variant, threshold=t, negative=neg, neutral=neu)
        p, s, _, _ = decode(meta, q, mask, cfg)
        pair = measures(y, p)["f1"]
        macro = np.mean([measures(y[:, j::3], p[:, j::3])["f1"] for j in range(3)])
        sent = f1_score(
            y3[valid],
            np.eye(3)[s.reshape(-1, 3)[valid].argmax(1)],
            average="macro",
            zero_division=0,
        )
        objective = float(0.5 * pair + 0.25 * (macro + sent))
        if best is None or objective > best["objective"]:
            best = dict(
                **cfg,
                objective=objective,
                aspect_f1=aspect_f1,
                pair=pair,
                sentiment=float(sent),
            )
    return best


def pipeline(rows, mask, y, method):
    pred = np.zeros_like(y, bool)
    cond = np.zeros_like(y, float)
    reject = np.zeros_like(pred)
    evidence = []
    choices = []
    for i, (tr, te) in enumerate(folds(rows)):
        inner = []
        probs = []
        seen = np.zeros(len(tr), int)
        for j, (a, b) in enumerate(folds([rows[k] for k in tr])):
            m, q = read_fold(f"{i}_{j}", tr[a], tr[b], method)
            m[:, 0] = b[m[:, 0].astype(int)]
            inner.append(m)
            probs.append(q)
            seen[b] += 1
        if not (seen == 1).all():
            raise ValueError("OOF coverage")
        config = select(
            np.concatenate(inner), np.concatenate(probs, axis=1), mask[tr], y[tr]
        )
        choices.append(config)
        m, q = read_fold(f"{i}_outer", tr, te, method)
        pred[te], cond[te], active, labels = decode(m, q, mask[te], config)
        reject[te] = decode(m, q, mask[te], config, 0.60)[0]
        for r, k in zip(m[active], labels[active]):
            evidence.append([int(te[int(r[0])]), int(k), int(r[3]), int(r[4])])
    return pred, cond, reject, choices, evidence


def overlap(rows, y, p, evidence):
    # For each correctly detected review-pair take the best overlap with a matching reference.
    best = {}
    for i, j, left, right in evidence:
        if not p[i, j] or not 0 <= left < right <= len(rows[i]["text"]):
            raise ValueError("Span")
        if not y[i, j]:
            continue
        for t in rows[i]["tags"]:
            if (t["aspect"], t["sent"]) != CLASSES[j]:
                continue
            a, b = t["start"], t["end"]
            value = max(0, min(b, right) - max(a, left)) / (
                max(b, right) - min(a, left)
            )
            best[i, j] = max(value, best.get((i, j), 0))
    assert len(best) == int((y * p).sum())
    return dict(
        correct_pairs=len(best),
        mean_best_iou=float(np.mean(list(best.values()))),
        half=sum(v >= 0.5 for v in best.values()),
        exact=sum(v == 1 for v in best.values()),
    )


def diagnostics(rows, y, p, ix):
    return dict(
        errors=diagnose(y, p),
        folds=[measures(y[te], p[te]) for _, te in folds(rows)],
        skin_negative=measures(y[ix["skin"], 1::3], p[ix["skin"], 1::3]),
        neutral_fp={
            a: int(((1 - y[:, i]) * p[:, i]).sum())
            for i, (a, s) in enumerate(CLASSES)
            if s == "neu"
        },
        empty_fp=int(p[~y.any(1)].any(1).sum()),
        mixed_aspects=int((p.reshape(-1, 3).sum(1) > 1).sum()),
    )


def main():
    rows, d, y, _, _, controls, _, _ = replay()
    ix = slices(rows, d)
    old = load(DOC.parent / "Gate3R/results.json")["after"]
    table = dict(old)
    pred = dict(controls)
    saved = {}
    for method in ["two_stage", "lexical"]:
        p, c, r, choice, spans = pipeline(rows, d["mask"], y, method)
        pred[method] = p
        saved.update(
            {
                method: p,
                method + "_conditional": c,
                method + "_reject": r,
                method + "_evidence": np.array(spans),
            }
        )
        table[method] = dict(
            **metrics(rows, y, p, c, ix),
            selection=choice,
            overlap=overlap(rows, y, p, spans),
            reject60=dict(
                **measures(y, r),
                retained_pairs=float(r.sum() / max(1, p.sum())),
                retained_aspects=float(
                    r.reshape(-1, 3).any(1).sum()
                    / max(1, p.reshape(-1, 3).any(1).sum())
                ),
            ),
        )
    diag = {
        k: diagnostics(rows, y, pred[k], ix)
        for k in ["two_stage", "context", "lexical"]
    }
    draws = paired(rows, y, pred)
    lex = [k for k in table if k.startswith("lex")]
    ctl = max(lex, key=lambda k: table[k]["pair"])
    diffs = {
        k: dict(
            change=table["two_stage"]["pair"] - table[k]["pair"],
            ci=interval(draws["two_stage"] - draws[k]),
        )
        for k in table
        if k != "two_stage"
    }
    decision = decide(table["two_stage"], table[ctl], diffs[ctl]["ci"])
    report = dict(
        train_extra=60,
        evaluated=len(y),
        control=ctl,
        metrics=table,
        diagnostics=diag,
        delta=diffs,
        best_per_draw=interval(
            draws["two_stage"] - np.maximum.reduce([draws[k] for k in lex])
        ),
        decision=decision,
    )
    path = DOC / "results.json"
    if path.exists():
        if load(path) != report:
            raise ValueError("Score drift")
        with np.load(OUT / "decisions.npz") as raw:
            for k, v in saved.items():
                np.testing.assert_array_equal(raw[k], v)
    else:
        np.savez(OUT / "decisions.npz", **saved)
        save(path, report)
    print(ctl, decision, diffs["context"])


if __name__ == "__main__":
    main()
