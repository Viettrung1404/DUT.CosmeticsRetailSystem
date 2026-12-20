"""Development-only B0 ablation of observation-driven ranking."""

import argparse
import gzip
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

from app.adaptive_verification import POLICY_SELECTORS, POLICY_VERSION
from app.static_verification import POLICY_VERSION as STATIC_VERSION
from research.phase3b import encoded
from research.phase3e import CONFIG as PAIRED_CONFIG
from research.phase3e import paired
from research.phase4b import CAPS, DOCS, collect, cost, outcome, read_json, sha, write_json

OUT = DOCS / "4c-e-adaptive/artifacts"
REFERENCE = DOCS / "4b-e-static/artifacts"
EXPERIMENT = {
    "experiment": "4c-frozen-vs-current-v1",
    "policy_versions": {"E-static": STATIC_VERSION, "E-adaptive": POLICY_VERSION},
    "update_trigger": "before optional selection over latest admissible frontier",
    "score_cache": "none",
    "primary_contrast": "H vs E-adaptive",
    "ablation_contrast": "E-static vs E-adaptive",
    "paired_analysis": {
        "unit": "family mean of paired task differences within cap",
        "method": "development descriptive percentile bootstrap",
        "seed": PAIRED_CONFIG["seed"],
        "reps": PAIRED_CONFIG["bootstrap_reps"],
    },
}


def percentiles(data):
    if not data:
        return {"n": 0, "p50": None, "p95": None}
    ordered = sorted(data)
    return {
        "n": len(ordered),
        **{k: ordered[math.ceil(q * len(ordered)) - 1] for k, q in (("p50", 0.5), ("p95", 0.95))},
    }


def summarize_ranking(rows):
    events = [event for row in rows for event in row.get("selection_trace", ())]
    cpu = [r["priority_cpu_ns"] for r in rows if "priority_cpu_ns" in r]
    support = Counter(
        entry.get("support", entry["source"])
        for event in events
        for entry in event.get("scores", ())
    )
    estimates = [s for event in events for s in event.get("scores", ()) if "conditional_n" in s]
    return {
        "decisions": len(events),
        "candidate_offers": sum(len(e["order"]) for e in events),
        "survivor_order_changes": sum(e.get("shared_order_changed", False) for e in events),
        "decisions_with_changed_survivor_score": sum(bool(e.get("changed_scores")) for e in events),
        "support_by_offer": dict(support),
        "conditional_under_8": {
            "numerator": sum(s["conditional_n"] < 8 for s in estimates),
            "denominator": len(estimates),
        },
        "fallback_selections": dict(
            Counter(
                e["source"] for e in events if e["source"] in ("late_action", "missing_estimate")
            )
        ),
        "init_rank_ns": percentiles([c["init"] for c in cpu]),
        "decision_rank_ns": percentiles([ns for c in cpu for ns in c["decisions"]]),
        "sum_rank_ns_including_init": sum(c["init"] + sum(c["decisions"]) for c in cpu),
    }


def contrast(rows, reference):
    detail, summary = [], {}
    for cap in CAPS:
        indexed = defaultdict(dict)
        by_arm = defaultdict(list)
        for row in rows:
            if row["cap"] == cap and row["policy"] in (reference, "E-adaptive"):
                indexed[row["task"]][row["policy"]] = row
                by_arm[row["policy"]].append(row)
        control, adaptive = by_arm[reference], by_arm["E-adaptive"]
        summary[cap] = {
            "simulated_attempt_savings": paired(control, adaptive, cost, task_only=True),
            "success_difference": paired(
                adaptive, control, lambda r: r["score"]["success"], task_only=True
            ),
        }
        for task, pair in sorted(indexed.items()):
            h, a = pair[reference], pair["E-adaptive"]
            detail.append(
                {
                    "cap": cap,
                    "task": task,
                    "family": h["family"],
                    "calibration_family": a["calibration_family"],
                    "protocol": a["score"]["protocol"],
                    "control_status": outcome(h),
                    "adaptive_status": outcome(a),
                    "control_valid": h["score"]["valid"],
                    "adaptive_valid": a["score"]["valid"],
                    "control_success": h["score"]["success"],
                    "adaptive_success": a["score"]["success"],
                    "control_cost": cost(h),
                    "adaptive_cost": cost(a),
                    "attempts_saved": cost(h) - cost(a),
                    "adaptive_rank_decisions": len(a.get("selection_trace", ())),
                    "adaptive_reranks": sum(
                        e["shared_order_changed"] for e in a.get("selection_trace", ())
                    ),
                }
            )
    return {"family_paired": summary, "cases": detail}


def regression_against_4b(rows, reference):
    raw = REFERENCE / "runs.jsonl.gz"
    if sha(raw) != reference["artifacts_sha256"][raw.name]:
        raise ValueError("Phase 4B raw archive hash mismatch")
    with gzip.open(raw, "rt", encoding="utf8") as stream:
        previous = {(r["policy"], r["cap"], r["task"]): r for r in map(json.loads, stream)}

    def signature(row):
        trace = row["trace"]
        return (
            row["result"],
            row["score"],
            trace["logical_calls"],
            trace["simulated_hops"],
            [(o["stage"], o["action"], o["code"], o["data"]) for o in trace["observations"]],
            row.get("frozen_priority"),
            row.get("selection_trace"),
        )

    current = {(r["policy"], r["cap"], r["task"]): r for r in rows if r["policy"] != "E-adaptive"}
    if current.keys() != previous.keys():
        raise ValueError("Phase 4B regression matrix keys differ")
    for key, row in current.items():
        if encoded(signature(row)) != encoded(signature(previous[key])):
            raise ValueError(f"Phase 4B regression differs for {key}")
    return len(current)


def run(output):
    if output.resolve() in (
        REFERENCE.resolve(),
        (DOCS / "4a-evidence-and-estimation/artifacts").resolve(),
    ):
        raise ValueError("previous phase artifacts are archived")
    reference = read_json(REFERENCE / "manifest.json")
    manifest, rows, scores = collect(
        tuple(POLICY_SELECTORS), POLICY_SELECTORS, experiment=EXPERIMENT
    )
    for key in (
        "model_sha256",
        "feature_schema_sha256",
        "estimator",
        "estimator_version",
        "dataset_sha256",
        "cost_model",
        "fit_configuration_sha256",
        "slots_and_pool",
        "main_caps",
        "diagnostic_cap",
    ):
        if encoded(manifest[key]) != encoded(reference[key]):
            raise ValueError(f"Phase 4B comparison lock mismatch: {key}")
    archived_versions = (reference["oracle_version"], reference["metric_version"])
    current_versions = (manifest["oracle_version"], manifest["metric_version"])
    if archived_versions not in (("4a-v1", "4a-v1"), current_versions):
        raise ValueError("Phase 4B archive score versions are not comparable")
    # Cross-version comparison is valid only if every actual archived score and dispatch agrees.
    archived_regression_rows = regression_against_4b(rows, reference)
    initial = defaultdict(dict)
    for row in rows:
        if row["policy"] in ("E-static", "E-adaptive"):
            initial[row["cap"], row["task"]][row["policy"]] = (
                row.get("S0"),
                row.get("frozen_priority"),
                row["initial_cost"],
            )
    if any(p["E-static"] != p["E-adaptive"] for p in initial.values()):
        raise ValueError("ablation S0 mismatch")

    for key, value in scores.items():
        arm, cap = key.split("/")
        if arm in ("E-static", "E-adaptive"):
            value["ranking"] = summarize_ranking(
                [r for r in rows if r["policy"] == arm and r["cap"] == int(cap)]
            )
    output.mkdir(parents=True, exist_ok=True)
    payload = b"".join(encoded(row) + b"\n" for row in rows)
    (output / "runs.jsonl.gz").write_bytes(gzip.compress(payload, mtime=0))
    write_json(output / "scorecard.json", scores)
    write_json(
        output / "contrasts.json",
        {reference: contrast(rows, reference) for reference in ("H", "E-static")},
    )
    write_json(
        output / "manifest.json",
        {
            **manifest,
            "4b_manifest_sha256": sha(REFERENCE / "manifest.json"),
            "4b_regression_matches": archived_regression_rows,
            "4b_scoring_versions": archived_versions,
            "e_pair_s0_checks": len(initial),
            "e_pair_materialized_s0": sum(p["E-adaptive"][0] is not None for p in initial.values()),
            "artifacts_sha256": {
                name: sha(output / name)
                for name in ("runs.jsonl.gz", "scorecard.json", "contrasts.json")
            },
        },
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    run(parser.parse_args().output)


if __name__ == "__main__":
    main()
