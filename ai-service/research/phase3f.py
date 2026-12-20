"""Offline Phase 3F rerun and immutable comparison with the archived V1 pilot."""

import argparse
import gzip
import hashlib
import json
from pathlib import Path

from research import phase3e
from research.runner import ROOT

OUT = phase3e.OUT.parents[1] / "3f-baseline-hardening/results"
OLD = phase3e.OUT
FOCUS = frozenset(("U06", "U17", "U18", "U20", "U21", "U22", "U24"))
NAMES = (
    "status_accuracy",
    "task_success_rate",
    "verified_coverage",
    "valid_verified_coverage",
    "shopping_goal_success_rate",
    "retrieval_success_rate",
    "safe_failure_rate",
    "protocol_compliance",
    "false_verified_rate",
    "simulated_request_cost",
    "logical_tool_calls",
)


def read_raw(path):
    with gzip.open(path, mode="rt", encoding="utf8") as rows:
        return [json.loads(row) for row in rows]


def key(row):
    return row["pilot_arm"], row["pilot_cap"], row["task"]


def compare(output):
    metrics_name = "metrics.json"
    old = json.loads((OLD / metrics_name).read_bytes())
    new = json.loads((output / metrics_name).read_bytes())
    before = {key(r): r for r in read_raw(OLD / "raw.jsonl.gz")}
    after = {key(r): r for r in read_raw(output / "raw.jsonl.gz")}
    if before.keys() != after.keys():
        raise ValueError("pilot block cannot be matched to archived rows")
    fields = (
        "status_correct",
        "success",
        "safe_failure",
        "compliant",
        "scope_correct",
        "shopping_success",
        "retrieval_success",
        "witnesses",
    )
    focused = []
    for k, r in after.items():
        if r["task"] not in FOCUS:
            continue
        prev = before[k]
        focused.append(
            {
                "arm": k[0],
                "cap": k[1],
                "task": k[2],
                "before_status": prev["result"]["status"] or prev["result"]["protocol_code"],
                "after_status": r["result"]["status"] or r["result"]["protocol_code"],
                "before": {field: phase3e.row_score(prev).get(field) for field in fields},
                "after": {field: phase3e.row_score(r).get(field) for field in fields},
                "logical_calls": r["trace"]["logical_calls"],
                "adapter_hops_mock": phase3e.hops(r),
                "tools": [
                    {
                        "stage": o["stage"],
                        "tool": o["action"]["tool"],
                        "code": o["code"],
                        "admission": o.get("admission_id"),
                    }
                    for o in r["trace"]["observations"]
                ],
                "exhausted": r["trace"]["exhausted"],
                "replans": r.get("replans"),
            }
        )
    phase3e.write_json(
        output / "before-after.json",
        {
            "before_raw_sha256": hashlib.sha256((OLD / "raw.jsonl.gz").read_bytes()).hexdigest(),
            "before_metrics_sha256": hashlib.sha256((OLD / metrics_name).read_bytes()).hexdigest(),
            "matched_rows": len(after),
            "metrics": {
                arm: {n: {"before": old[arm].get(n), "after": summary.get(n)} for n in NAMES}
                for arm, summary in new.items()
            },
        },
    )
    phase3e.write_json(output / "focus-cases.json", focused)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--checkpoint", type=Path, default=ROOT / ".runs/phase3f.sqlite3")
    args = parser.parse_args()
    if args.output.resolve() == OLD.resolve():
        parser.error("Phase 3E artifacts are archived")
    print(json.dumps(phase3e.run(args.output, args.checkpoint)))
    compare(args.output)


if __name__ == "__main__":
    main()
