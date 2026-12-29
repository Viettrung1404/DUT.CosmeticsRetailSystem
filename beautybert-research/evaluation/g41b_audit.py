"""Recompute both gates from immutable predictions, validate local evidence, update state."""

import json
from datetime import datetime
from pathlib import Path
from collections import Counter
import numpy as np
from annotation.g41b import (
    DATA,
    DOC,
    EXP,
    DIR,
    ROOT,
    ARCHIVE,
    CATALOG,
    load,
    sha,
    locked,
    batch,
    tagged,
)
from annotation.g41b_verify import labeled
from annotation.g41b_return import rows as future, tags as future_tags
from evaluation.g41_audit import audit_sets, decide, digest, require
from evaluation.g41b_freeze import proposed, choose
from evaluation.g41b_final import propose, choose as choose_return
from evaluation.g41b_models import summarize, bins, CLASSES, truth, report
from evaluation.g3 import inputs
from evaluation.resplit_base import grouped


def isolation(parts, fields=("id", "family", "product")):
    for key in fields:
        sets = [{r[key] for r in block} for block in parts]
        require(sum(map(len, sets)) == len(set.union(*sets)), key)


def check_tiki():
    digest(DATA / "6.zip", ARCHIVE)
    digest(DATA / "catalog.json", CATALOG)
    digest(
        DIR / "reserve.json",
        load(DOC.parent / "Gate3R/split.json")["sha256"]["reserve"],
    )
    digest(
        ROOT / "data/session.json",
        load(DOC.parent / "P10/audit.json")["session_sha256"],
    )
    train = tagged("train")
    val = labeled()
    target = tagged("blind")
    isolation([batch("train") + val, batch("blind")])
    require(len({r["id"] for r in batch("train") + val + target}) == 290, "ids")
    require(
        Counter(r["group"] for r in target) == dict(skin=20, hair=20, makeup=20),
        "groups",
    )
    require(len(train) == 149 and len(val) == 80, "training")
    digest(DOC / "PLAN.md", load(DOC / "split.json")["plan"])
    digest(DOC / "METHOD.md", load(DOC / "models.json")["method"])
    digest(DOC / "VERIFY.md", load(DOC / "comparison.json")["protocol"])
    return train, val, target


def check_files():
    for path in sorted(DOC.glob("cache_*.json")):
        digest(EXP / (path.stem[6:] + ".npz"), load(path)["sha"])
    for name in ("models", "return_dev"):
        if not (DOC / (name + ".json")).exists():
            continue
        for k, v in load(DOC / (name + ".json"))["files"].items():
            digest(DOC / k, v)
    for name, files in {
        "split": {"script": "annotation/g41b.py"},
        "models": {"script": "evaluation/g41b_models.py"},
        "inputs": {"method": "evaluation/g41b_features.py"},
        "comparison": {
            "code": "evaluation/g41b_freeze.py",
            "language": "evaluation/g41b_language.py",
        },
        "return_split": {"code": "annotation/g41b_return.py"},
        "return_dev": {
            "script": "evaluation/g41b_final.py",
            "features": "evaluation/g41b_reverse.py",
        },
    }.items():
        path = DOC / (name + ".json")
        if not path.exists():
            continue
        for field, src in files.items():
            digest(ROOT / src, load(path)[field])


def assess(prefix, targets, allrows, table, primary, fn):
    frozen = load(DOC / (prefix + "frozen.json"))
    digest(
        DOC / (prefix + ("dev" if prefix else "comparison") + ".json"),
        frozen["comparison"],
    )
    path = EXP / (prefix + "predictions.npz")
    digest(path, frozen["predictions"])
    require(frozen["primary"] == primary, "winner")
    p, s = fn(allrows, "external" if prefix else "blind")[:2]
    with np.load(path) as z:
        require(set(z.files) == set(p) | {"score_" + k for k in s}, "methods")
        for k, v in p.items():
            np.testing.assert_array_equal(v, z[k])
            np.testing.assert_array_equal(s[k], z["score_" + k])
    index = {r["id"]: i for i, r in enumerate(allrows)}
    ix = [index[r["id"]] for r in targets]
    pp = {k: v[ix] for k, v in p.items()}
    ss = {k: v[ix] for k, v in s.items()}
    block = summarize(
        targets, bins([truth(r) for r in targets], CLASSES), pp, ss, primary
    )
    locked(DOC / (prefix + "holdout.json"), block)
    audit = dict(holdout=audit_sets(targets, pp, ss, block, primary))
    rows, _, y = inputs()
    blocks = {"blind": block}
    for key in ("42", "137"):
        for a, b in grouped(rows, int(key)):
            isolation([[rows[i] for i in ids] for ids in (a, b)])
        p, s = fn(rows, key)[:2]
        b = summarize(rows, y, p, s, primary)
        for m in b["metrics"]:
            for criterion in (
                "pair",
                "aspect",
                "sentiment",
                "minimum",
                "negative",
                "neutral",
            ):
                require(
                    b["metrics"][m][criterion] == table[key]["metrics"][m][criterion],
                    "dev",
                )
        blocks[key] = b
        audit[key] = audit_sets(rows, p, s, b, primary)
        audit[key]["delta95"] = {k: v["delta"] for k, v in b["metrics"].items()}
    decision = decide(blocks, primary)
    locked(DOC / (prefix + "gate.json"), decision)
    locked(DOC / (prefix + "audit.json"), audit)
    print(prefix, decision)
    report(block)
    return decision


def verify():
    check_files()
    train, val, target = check_tiki()
    table = load(DOC / "comparison.json")
    t = assess("", target, batch("blind"), table, choose(table), proposed)
    if not (DOC / "return_frozen.json").exists():
        return
    table = load(DOC / "return_dev.json")
    items = future_tags()
    old = (
        load(ROOT / "data/pilot.json")
        + load(DIR / "eligible.json")
        + load(DATA.parent / "gate41/blind.json")
        + load(DATA.parent / "gate41/challenge.json")
    )
    isolation([old, train + val, target, future()])
    usable = [r for r in items if r["kind"] != "hard"]
    l = assess("return_", usable, items, table, choose_return(table), propose)
    return t, l


def update(t, l):
    stages = {
        "SOURCE": ["PLAN.md", "split.json", "train.json"],
        "MODELS": ["METHOD.md", "inputs.json", "models.json"],
        "SELECT": [
            "VERIFY.md",
            "verification_batch.json",
            "verify.json",
            "comparison.json",
            "frozen.json",
        ],
        "TIKI": ["blind.json", "holdout.json", "audit.json", "gate.json"],
        "RETURN": [
            "RETURN.md",
            "return_split.json",
            "return_inputs.json",
            "return_dev.json",
            "return_frozen.json",
        ],
        "LAZADA": [
            "return_tags.json",
            "return_holdout.json",
            "return_audit.json",
            "return_gate.json",
        ],
    }
    path = DOC / "ledger.jsonl"
    entries = (
        [json.loads(line) for line in path.read_text(encoding="utf8").splitlines()]
        if path.exists()
        else []
    )
    require([x["id"] for x in entries] == list(stages)[: len(entries)], "ledger")
    steps = {}
    for i, (k, files) in enumerate(stages.items()):
        entry = dict(
            id=k,
            status="DONE",
            decision={"TIKI": t["decision"], "LAZADA": l["decision"]}.get(k),
            files={f: sha(DOC / f) for f in files},
        )
        if i < len(entries):
            require(all(entries[i][a] == b for a, b in entry.items()), "drift")
            entry = entries[i]
        else:
            ref = {"TIKI": "holdout.json"}.get(k, files[-1])
            entry["time"] = (
                datetime.fromtimestamp((DOC / ref).stat().st_mtime)
                .astimezone()
                .isoformat()
            )
            with path.open("a", encoding="utf8") as fp:
                fp.write(json.dumps(entry) + "\n")
        steps[k] = entry
    locked(
        DOC / "STATE.json",
        dict(
            technical_status="DONE",
            decision="GO" if t["decision"] == l["decision"] == "GO" else "INCONCLUSIVE",
            platforms=dict(Tiki=t["decision"], Lazada=l["decision"]),
            steps=steps,
            updated=entry["time"],
            P17=False,
            user_minutes=0,
            next="NEW_INDEPENDENT_EVIDENCE"
            if "INCONCLUSIVE" in (t["decision"], l["decision"])
            else "REVIEW",
        ),
    )


if __name__ == "__main__":
    result = verify()
    if result:
        update(*result)
