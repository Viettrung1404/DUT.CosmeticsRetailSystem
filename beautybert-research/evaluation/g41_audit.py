"""Verify the local snapshots and reproduce Gate 4.1 using set arithmetic."""

import json
from pathlib import Path
from datetime import datetime
from collections import Counter
import numpy as np
from annotation.g41 import (
    DOC,
    DATA,
    PREV,
    DIR,
    EXP,
    ROOT,
    load,
    sha,
    locked,
    batch,
    annotated,
)
from evaluation.g4_audit import (
    counts,
    decode,
    f1_from_products,
    interval,
    require,
    all_positive,
)
from evaluation.g41_features import cohort
from evaluation.g41_eval import read_result, evaluate_unused, LIMITS4, eligible
from evaluation.g41_recheck import corrected
from evaluation.g41_precision import choose
from evaluation.g41_transfer import PATH
from evaluation.resplit_base import grouped


def digest(path, expected):
    require(sha(path) == expected, path.name)


def decide(blocks, method):
    missing = {}
    for k, b in blocks.items():
        m = b["metrics"][method]
        gaps = [name for name, minimum in LIMITS4.items() if m[name] < minimum]
        if not all(b["pairs"]):
            gaps.append("missing_class")
        if gaps:
            missing[k] = gaps
    return dict(
        technical_status="DONE",
        decision="INCONCLUSIVE" if missing else "GO",
        primary=method,
        failed=missing,
        P17=False,
        user_minutes=0,
        next="NEW_SOURCE" if missing else "REVIEW",
    )


def audit_sets(rows, p, s, block, method):
    gold = [{(t["aspect"], t["sent"]) for t in r["tags"]} for r in rows]
    n = len({r["family"] for r in rows})
    draws = np.random.default_rng(42).integers(n, size=(2000, n))
    mask = eligible([r["group"] for r in rows])
    require(
        len(rows) == block["n"]
        and n == block["families"]
        and set(p) == set(block["metrics"]),
        "coverage",
    )
    pred = decode(p[method])
    central = f1_from_products(rows, gold, pred, draws)
    for k in p:
        require(np.isfinite(s[k]).all() and not p[k][~mask].any(), k)
        g = decode(p[k])
        metrics = block["metrics"][k]
        got = counts(gold, g)
        for a, b in got.items():
            require(abs(b - metrics[a]) < 1e-10, k)
        dist = f1_from_products(rows, gold, g, draws)
        np.testing.assert_allclose(interval(dist), metrics["interval"])
        np.testing.assert_allclose(interval(central - dist), metrics["delta"])
    by = Counter()
    for a, b in zip(gold, pred, strict=True):
        by.update("extra_" + k for k, c in b - a)
        by.update("miss_" + k for k, c in a - b)
    return dict(
        verified=len(p),
        ablation=all_positive(gold, pred),
        errors=dict(by),
        exact=sum(a == b for a, b in zip(gold, pred)),
        empty_correct=sum(not a and not b for a, b in zip(gold, pred)),
        predicted=dict(Counter(c for r in pred for k, c in r)),
    )


def check():
    frozen = load(DOC / "frozen.json")
    digest(DOC / "fourth.json", frozen["scores"])
    digest(DOC / "PRECISION.md", frozen["protocol"])
    digest(EXP / "fourth_external.npz", frozen["predictions"])
    digest(DATA / "blind.json", frozen["batch"])
    digest(PATH, load(DOC / "uit.json")["source"])
    original = load(DOC.parent / "Gate3R/split.json")
    for name in ("reserve", "eligible"):
        digest(DIR / (name + ".json"), original["sha256"][name])
    digest(ROOT / "data/audit/lazada.json", original["source"])
    digest(PREV / "holdout.json", load(DOC.parent / "Gate4/split.json")["heldout"])
    for k, v in load(DOC / "cache.json").items():
        digest(EXP / (k + ".npz"), v)
    digest(EXP / "corrected.npz", load(DOC / "auxiliary.json")["corrected"])
    digest(EXP / "uit.npz", load(DOC / "transfer.json")["raw"])
    for doc, src in [
        ("first", "eval"),
        ("second", "local"),
        ("third", "refine"),
        ("fourth", "precision"),
        ("transfer", "transfer"),
    ]:
        record = load(DOC / (doc + ".json"))
        digest(Path(__file__).with_name("g41_" + src + ".py"), record["script"])
        for key, value in record["hashes"].items():
            if key.startswith("raw"):
                path = "refine" + ("42" if key == "raw_external" else key[3:])
            else:
                path = doc + ("_external" if key == "external" else key)
            digest(EXP / (path + ".npz"), value)
    table = load(DOC / "fourth.json")
    method = frozen["primary"]
    require(method == choose(table), "selection")
    rows, _, _, known, ai, future = cohort()
    extra = corrected()
    first = batch("challenge")
    blind = batch("blind")
    parts = [rows, known + ai + extra, first, blind, load(PREV / "holdout.json")]
    for key in ("family", "product", "id"):
        sets = [{r[key] for r in items} for items in parts]
        require(sum(map(len, sets)) == len(set.union(*sets)), key)
    require(len({r["id"] for r in known + ai + extra}) == 270, "train ids")
    for seed in (42, 137):
        for tr, te in grouped(rows, seed):
            for key in ("family", "product"):
                require(
                    not {rows[i][key] for i in tr} & {rows[i][key] for i in te}, "fold"
                )
    blocks = {k: table[k] for k in ("42", "137")}
    blocks["blind"] = evaluate_unused("fourth_external", method, "blind")
    locked(DOC / "holdout.json", blocks["blind"])
    result = dict(
        script=sha(Path(__file__)),
        frozen=sha(DOC / "frozen.json"),
        holdout=sha(DOC / "holdout.json"),
        draws=2000,
        train_ai=len(ai + extra),
        train_support=dict(
            Counter(
                s
                for r in ai + extra
                for a, s in {(t["aspect"], t["sent"]) for t in r["tags"]}
            )
        ),
    )
    for k in ("42", "137"):
        result[k] = audit_sets(rows, *read_result("fourth" + k), blocks[k], method)
        trial = load(DOC / "transfer.json")[k]
        result["transfer" + k] = audit_sets(
            rows, *read_result("transfer" + k), trial, trial["primary"]
        )
    for name, offset in [("challenge", 0), ("blind", len(first))]:
        items = annotated(name)
        ids = {r["id"]: offset + i for i, r in enumerate(batch(name))}
        ix = [ids[r["id"]] for r in items]
        p, s = [
            {k: v[ix] for k, v in z.items()} for z in read_result("fourth_external")
        ]
        result[name] = audit_sets(
            items, p, s, table[name] if name == "challenge" else blocks[name], method
        )
    return result, decide(blocks, method)


def progress(gate):
    stages = {
        "G41_DATA": [
            "PLAN.md",
            "split.json",
            "train.json",
            "more.json",
            "challenge.json",
        ],
        "G41_BASE": ["METHOD.md", "cache.json", "inputs.json", "first.json"],
        "G41_LOCAL": ["LOCAL.md", "second.json"],
        "G41_REFINE": ["REFINE.md", "recheck.json", "auxiliary.json", "third.json"],
        "G41_FREEZE": ["PRECISION.md", "fourth.json", "frozen.json"],
        "G41_BLIND": ["blind.json", "holdout.json"],
        "G41_TRANSFER": ["TRANSFER.md", "uit.json", "transfer.json"],
        "Gate41": ["audit.json", "gate.json"],
    }
    path = DOC / "ledger.jsonl"
    previous = (
        [json.loads(line) for line in path.read_text(encoding="utf8").splitlines()]
        if path.exists()
        else []
    )
    require(
        [r["id"] for r in previous] == list(stages)[: len(previous)], "ledger order"
    )
    steps = {}
    for i, (name, paths) in enumerate(stages.items()):
        files = {p: sha(DOC / p) for p in paths}
        rec = dict(
            id=name,
            status="DONE",
            decision=gate["decision"] if name == "Gate41" else None,
            files=files,
        )
        if i < len(previous):
            require(all(previous[i][k] == v for k, v in rec.items()), "ledger drift")
            rec = previous[i]
        else:
            rec["time"] = (
                datetime.fromtimestamp((DOC / paths[-1]).stat().st_mtime)
                .astimezone()
                .isoformat()
            )
            with path.open("a", encoding="utf8") as h:
                h.write(json.dumps(rec) + "\n")
        steps[name] = rec
    locked(
        DOC / "STATE.json", dict(**gate, steps=steps, updated=steps["Gate41"]["time"])
    )


if __name__ == "__main__":
    result, gate = check()
    locked(DOC / "audit.json", result)
    locked(DOC / "gate.json", gate)
    progress(gate)
    print(gate)
