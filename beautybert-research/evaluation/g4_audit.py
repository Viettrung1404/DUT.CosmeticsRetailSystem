"""Independent post-close checks. No training, text export or changes to gate evidence."""

import json
from collections import Counter
from pathlib import Path

import numpy as np

from annotation.gate4 import DATA, DOC, EXP, load, locked, sha
from evaluation.g3 import CLASSES, inputs
from evaluation.round2_replay import validate


def require(ok, what):
    if not ok:
        raise ValueError(what)


def counts(gold, proposed):
    tp = sum(len(a & b) for a, b in zip(gold, proposed, strict=True))
    fp = sum(map(len, proposed)) - tp
    fn = sum(map(len, gold)) - tp
    return dict(tp=tp, fp=fp, fn=fn, f1=2 * tp / max(1, 2 * tp + fp + fn))


def f1_from_products(rows, gold, proposed, draws):
    families = sorted({r["family"] for r in rows})
    table = np.zeros((len(families), 3), int)
    for r, a, b in zip(rows, gold, proposed, strict=True):
        table[families.index(r["family"])] += [len(a & b), len(b - a), len(a - b)]
    tp, fp, fn = table[draws].sum(1).T
    return 2 * tp / np.maximum(1, 2 * tp + fp + fn)


def interval(values):
    return np.quantile(values, [0.025, 0.975]).tolist()


def decode(p):
    return [{c for c, on in zip(CLASSES, row, strict=True) if on} for row in p]


def all_positive(gold, proposed):
    simple = [{(aspect, "pos") for aspect, _ in row} for row in proposed]
    return dict(
        original=counts(gold, proposed)["f1"], positive_only=counts(gold, simple)["f1"]
    )


def aspects(rows):
    return [{k for k, _ in row} for row in rows]


def check():
    report = load(DOC / "p16.json")
    state = load(DOC / "STATE.json")
    gate = load(DOC / "gate.json")
    ledger = [json.loads(x) for x in (DOC / "ledger.jsonl").read_bytes().splitlines()]
    require({e["id"]: e for e in ledger} == state["steps"], "ledger")
    for e in ledger:
        for name, digest in e["files"].items():
            require(sha(DOC / name) == digest, name)
    require(
        all(state[k] == v for k, v in gate.items())
        and state["next"] == "STOP"
        and all(e["status"] == "DONE" for e in state["steps"].values()),
        "Gate not closed",
    )
    require(
        report["session"] == sha(DATA / "session.json")
        and report["frozen"] == sha(DOC / "frozen.json"),
        "session",
    )
    require(
        load(DOC / "frozen.json")["sha256"] == sha(EXP / "frozen.npz"), "predictions"
    )
    rows = load(DATA / "session.json")["rows"]
    queue = load(DATA / "holdout.json")
    require(
        len(rows) == len(queue) == 30 and len({r["id"] for r in rows}) == 30, "size"
    )
    require(
        sha(DATA / "holdout.json") == load(DOC / "split.json")["heldout"], "holdout"
    )
    old, _, _ = inputs()
    training = old + validate() + load(DATA / "weak.json")
    for attr in ("id", "product", "family"):
        require(not {r[attr] for r in training} & {r[attr] for r in rows}, attr)
    require(
        Counter(r["group"] for r in rows) == {"makeup": 10, "skin": 10, "hair": 10},
        "groups",
    )
    require(sorted(Counter(r["family"] for r in rows).values()) == [2] * 15, "families")
    for r, q in zip(rows, queue, strict=True):
        require(
            all(r[k] == v for k, v in q.items())
            and r["blind"]
            and r["source"] == "blind"
            and not r["suggestions"]
            and not r.get("suggested_kind")
            and r["kind"] in ("product", "service", "none"),
            "not blind or missing",
        )
    gold = [{(t["aspect"], t["sent"]) for t in r["tags"]} for r in rows]
    with np.load(EXP / "frozen.npz") as z:
        predictions = {k: decode(z[k]) for k in report["metrics"]}
    pred = predictions["weak"]
    draws = np.random.default_rng(42).integers(0, 15, (2000, 15))
    boot = {k: f1_from_products(rows, gold, v, draws) for k, v in predictions.items()}
    for k, p in predictions.items():
        score = report["metrics"][k]
        for f, v in counts(gold, p).items():
            require(abs(score[f] - v) < 1e-12, k + f)
        np.testing.assert_allclose(score["interval"], interval(boot[k]), atol=1e-12)
        np.testing.assert_allclose(
            report["delta"][k]["ci"], interval(boot["weak"] - boot[k]), atol=1e-12
        )
    ag, ap = aspects(gold), aspects(pred)
    ref = set.union(*ag)
    union = ref | set.union(*ap)
    by_aspect = {
        a: counts([s & {a} for s in ag], [s & {a} for s in ap]) for a in sorted(union)
    }

    def macro(names):
        return sum(by_aspect[a]["f1"] for a in sorted(names)) / len(names)

    require(
        abs(macro(ref) - report["metrics"]["weak"]["aspect"]) < 1e-12, "aspect macro"
    )
    neu = Counter()
    for g, p in zip(gold, pred):
        for a, s in g:
            if s == "neu":
                neu[
                    (
                        a,
                        "mixed" if (a, "pos") in g else "alone",
                        "positive" if (a, "pos") in p else "other",
                    )
                ] += 1
    ablation = {"blind": all_positive(gold, pred)}
    dev = load(DOC / "dev.json")
    for seed in ("42", "137"):
        require(sha(EXP / (seed + ".npz")) == dev["hashes"][seed], "dev predictions")
        with np.load(EXP / (seed + ".npz")) as z:
            ablation[seed] = all_positive(
                [{(t["aspect"], t["sent"]) for t in r["tags"]} for r in old],
                decode(z["weak"]),
            )
    return dict(
        script=sha(Path(__file__)),
        evidence=sha(DOC / "p16.json"),
        gate=sha(DOC / "gate.json"),
        verified_methods=len(predictions),
        bootstrap_draws=len(draws),
        kinds=dict(Counter(r["kind"] for r in rows)),
        support=dict(Counter(s for r in gold for _, s in r)),
        exact=sum(g == p for g, p in zip(gold, pred)),
        exact_empty=sum(not g and not p for g, p in zip(gold, pred)),
        different_reviews={
            k: sum(u != v for u, v in zip(pred, p)) for k, p in predictions.items()
        },
        predicted=dict(Counter(s for p in pred for _, s in p)),
        aspects=by_aspect,
        aspect_count=len(ref),
        macro_supported=macro(ref),
        macro_union=macro(union),
        neutral_cases={"_".join(key): n for key, n in neu.items()},
        all_positive_diagnostic=ablation,
        groups={
            g: counts(
                [t for r, t in zip(rows, gold) if r["group"] == g],
                [p for r, p in zip(rows, pred) if r["group"] == g],
            )
            for g in ["skin", "hair", "makeup"]
        },
    )


if __name__ == "__main__":
    result = check()
    locked(DOC / "audit.json", result)
    print(result)
