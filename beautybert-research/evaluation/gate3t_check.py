"""Read local outputs, independently verify every count and record aggregate evidence."""

import json
from datetime import datetime
from pathlib import Path

import numpy as np

from evaluation.g3 import inputs, save
from evaluation.g3_score import decide
from evaluation.resplit_base import load_split, partitions, version
from evaluation.round2_audit import interval, paired
from evaluation.round2_replay import validate
from evaluation.stage3s_check import main as blind_check
from evaluation.verify_pairs_base import DOC, OLD, OUT, load, read, sha, signature


def check():
    blind_check()
    rows, d, y = inputs()
    extra = validate()
    reports = {
        name: load(DOC / (name + ".json")) for name in ["results", "neutral", "resplit"]
    }
    src = Path(__file__).parent
    for name, script in [
        ("results", "verify_pairs"),
        ("neutral", "verify_neutral"),
        ("resplit", "verify_resplit"),
    ]:
        if reports[name]["code"] != sha(src / (script + ".py")):
            raise ValueError(script)
    core = reports["results"]
    if core["signature"] != signature() or reports["resplit"]["version"] != version():
        raise ValueError("Model drift")
    if reports["neutral"]["original"] != sha(DOC / "results.json") or reports[
        "neutral"
    ]["plan"] != sha(DOC / "NEUTRAL.md"):
        raise ValueError("Neutral drift")
    if (
        len(rows) != 299
        or len(extra) != 60
        or len({v["family"] for v in rows + extra}) != 95
    ):
        raise ValueError("Cohort")
    for seed, loader in [(42, read), (137, load_split)]:
        for key, tr, te in partitions(rows, seed):
            loader(key, tr, te)
            train = [rows[t] for t in tr] + extra
            for attr in ("family", "product", "id"):
                if {r[attr] for r in train} & {rows[t][attr] for t in te}:
                    raise ValueError("Overlap")
    totals = {}
    for name, filename in [
        ("results", "decisions"),
        ("neutral", "neutral"),
        ("resplit", "resplit"),
    ]:
        with np.load(OUT / (filename + ".npz")) as z:
            table = reports[name]["metrics"]
            totals[name] = len(table)
            for k, entry in table.items():
                p = z[k]
                if p.dtype != bool or p.shape != y.shape or (p & ~d["mask"]).any():
                    raise ValueError(k)
                for offset, stat in [(slice(None), entry)] + [
                    (slice(i, None, 3), t) for i, t in enumerate(entry["polarities"])
                ]:
                    a = y[:, offset].astype(bool)
                    b = p[:, offset]
                    tp = int((a & b).sum())
                    fp = int((~a & b).sum())
                    fn = int((a & ~b).sum())
                    if (tp, fp, fn) != (stat["tp"], stat["fp"], stat["fn"]) or abs(
                        stat["f1"] - 2 * tp / max(1, 2 * tp + fp + fn)
                    ) > 1e-12:
                        raise ValueError(k)
    with np.load(OUT / "decisions.npz") as z, np.load(OUT / "neutral.npz") as u:
        p = core["primary"]
        c = core["control"]
        dist = paired(
            rows,
            y,
            {
                p: z[p],
                c: z[c],
                "context": z["context"],
                "three": u["pho_neu_three"],
                "separate": u["pho_neu_separate"],
            },
        )
        if (
            decide(core["metrics"][p], core["metrics"][c], interval(dist[p] - dist[c]))
            != core["decision"]
        ):
            raise ValueError("Decision")
        if interval(dist[p] - dist["context"]) != core["delta"]["context"]["ci"]:
            raise ValueError("CI")
    result = dict(
        blind=load(OLD / "blind.json"),
        verified_tables=totals,
        folds_checked=24,
        groups=95,
        rows=299,
        extra_train=60,
        reference_pairs=int(y.sum()),
        paired_vs_context={k: interval(v - dist["context"]) for k, v in dist.items()},
        absolute_ci={k: interval(v) for k, v in dist.items()},
        A=core["decision"]["A"],
        B=core["decision"]["B"],
    )
    path = DOC / "verification.json"
    if path.exists():
        if load(path) != result:
            raise ValueError("Audit drift")
    else:
        save(path, result)
    print(result)
    if (DOC / "STATE.json").exists():
        state = load(DOC / "STATE.json")
        ledger = [
            json.loads(line)
            for line in (DOC / "ledger.jsonl").read_bytes().splitlines()
        ]
        if (
            state["steps"] != ledger
            or state["next"] != "STOP"
            or state["A"] != result["A"]
            or state["B"] != result["B"]
        ):
            raise ValueError("Progress drift")
        for event in ledger:
            for path, digest in event["files"].items():
                if sha(DOC / path) != digest:
                    raise ValueError(path)
        print("Verified ledger", len(ledger), "steps, STOP")


def close():
    if (DOC / "STATE.json").exists() or (DOC / "ledger.jsonl").exists():
        raise ValueError("Already recorded")
    base = "../../../beautybert-research/"
    steps = []
    for key, files in [
        ("T1", ["PLAN.md", "../Gate3S/blind.json"]),
        (
            "T2",
            [
                "results.json",
                base + "evaluation/verify_pairs_base.py",
                base + "evaluation/verify_pairs.py",
            ],
        ),
        ("T3", ["NEUTRAL.md", "neutral.json", base + "evaluation/verify_neutral.py"]),
        (
            "T4",
            [
                "RESPLIT.md",
                "resplit.json",
                base + "evaluation/resplit_base.py",
                base + "evaluation/verify_resplit.py",
            ],
        ),
        (
            "T5",
            [
                "REPORT.md",
                "ROADMAP.md",
                "verification.json",
                base + "evaluation/gate3t_check.py",
                base + "tests/test_gate3t.py",
            ],
        ),
    ]:
        ts = max((DOC / p).stat().st_mtime for p in files)
        steps.append(
            dict(
                step=key,
                time=datetime.fromtimestamp(ts).astimezone().isoformat(),
                status="DONE",
                decision={"T1": "GO", "T2": "INCONCLUSIVE", "T5": "INCONCLUSIVE"}.get(
                    key
                ),
                files={p: sha(DOC / p) for p in files},
            )
        )
    result = load(DOC / "verification.json")
    with (DOC / "ledger.jsonl").open("x", encoding="utf8") as f:
        for event in steps:
            print(json.dumps(event), file=f)
    save(
        DOC / "STATE.json",
        dict(
            next="STOP",
            A=result["A"],
            B=result["B"],
            steps=steps,
            updated=steps[-1]["time"],
            proposal="Confirm on independently labeled new product groups before changing the model. No P14 started.",
        ),
    )


if __name__ == "__main__":
    check()
