"""Paired B0 development evaluation of the task-frozen selector."""

import argparse
import gzip
import hashlib
import json
import math
from collections import Counter, defaultdict
from dataclasses import asdict
from pathlib import Path

from app.evidence_state import observation_hash
from app.execution_contract import COST_MODEL, adapter_cost
from app.static_verification import METHOD, POLICY_VERSION, FrozenSelector
from app.verification_utility import FEATURE_VERSION, MODEL_VERSION
from research.dataset import load_manifest
from research.evaluation import METRIC_VERSION, metrics
from research.oracle import ORACLE_VERSION
from research.phase3b import calibrate, digest, encoded, run_one
from research.runner import DEFAULT, validate_gold, version_hash

DOCS = DEFAULT.parents[3] / "docs/ai-agent/04-proposed-method"
ARTIFACT_4A = DOCS / "4a-evidence-and-estimation/artifacts"
OUT = DOCS / "4b-e-static/artifacts"
ARMS = ("A", "F", "H", "E-static")
CAPS = (7, 10, 14, 100)


def read_json(path):
    return json.loads(path.read_bytes())


def write_json(path, value):
    path.write_bytes(
        (json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True) + "\n").encode()
    )


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def cost(row):
    return sum(row["trace"]["simulated_hops"].values())


def outcome(row):
    return row["result"]["status"] or str(row["result"]["protocol_code"])


def run_configured(
    data, task, arm, cap, fit, block, selector_type, model, *, annotate_limits=False
):
    instance = None
    snapshot = None

    def create(state):
        nonlocal instance, snapshot
        snapshot = state
        instance = selector_type(state, model)
        return instance

    def receipt(check, capacity, reading):
        instance.record_step(check, capacity, reading)

    row, result = run_one(
        data,
        task,
        arm,
        cap,
        fit,
        block,
        selector_factory=create if selector_type is not None else None,
        observe_step=receipt if hasattr(selector_type, "record_step") else None,
        annotate_limits=annotate_limits,
    )
    return row, result, instance, snapshot


def collect(arms, selector_types, *, experiment=None):
    data = load_manifest(DEFAULT)
    validate_gold(data)
    fitted = calibrate(data)
    from_4a = read_json(ARTIFACT_4A / "manifest.json")
    model_path = ARTIFACT_4A / "model.json"
    model_sha = sha(model_path)
    if model_sha != from_4a["sha256"]["model.json"]:
        raise ValueError("Phase 4A estimator hash mismatch")
    schema_sha = sha(ARTIFACT_4A / "feature-schema.json")
    if schema_sha != from_4a["sha256"]["feature-schema.json"]:
        raise ValueError("Phase 4A feature schema hash mismatch")
    model = read_json(model_path)
    fit_families = set(from_4a["splits"]["train"]["families"])
    validation_families = set(from_4a["splits"]["validation"]["families"])
    all_families = {t.familyId for t in data.tasks}
    config = {
        "policy_version": POLICY_VERSION,
        "dataset_sha256": sha(DEFAULT),
        "source_sha256": version_hash(),
        "model_sha256": model_sha,
        "feature_schema_sha256": schema_sha,
        "estimator": METHOD,
        "estimator_version": MODEL_VERSION,
        "feature_version": FEATURE_VERSION,
        "oracle_version": ORACLE_VERSION,
        "metric_version": METRIC_VERSION,
        "cost_model": COST_MODEL,
        "policy_arms": arms,
        "main_caps": CAPS[:3],
        "diagnostic_cap": CAPS[-1],
        "comparator": "H",
        "slots_and_pool": "gold slots, declared C",
        "split": "development",
        "score_freeze": "post-B0-initialization T0, whole task",
        "late_fallback": "zero, fixed adapter cost, key",
        "fit_configuration_sha256": digest(fitted),
        "4a_fit_overlap": sorted(all_families & fit_families),
        "4a_validation_overlap": sorted(all_families & validation_families),
    }
    if experiment is not None:
        config.update(experiment)
    block = digest(config)
    references = {t.taskId: t.expected for t in data.tasks}
    scores, rows = {}, []
    for cap in CAPS:
        for arm in arms:
            selector_type = selector_types.get(arm)
            runs, cohort = [], []
            for task in data.tasks:
                row, result, instance, snapshot = run_configured(
                    data, task, arm, cap, fitted[task.familyId], block, selector_type, model
                )
                row["calibration_family"] = (
                    "4a-fit-in-sample"
                    if task.familyId in fit_families
                    else "4a-dev-validation"
                    if task.familyId in validation_families
                    else "no-4a-rows"
                )
                initial = [
                    o
                    for o in row["trace"]["observations"]
                    if o["stage"] == "T0" and o["dispatch_index"] is not None
                ]
                row["initial_cost"] = {
                    "logical_calls": len(initial),
                    "simulated_attempts": sum(adapter_cost(o["action"]["tool"]) for o in initial),
                }
                if instance is not None:
                    row["frozen_priority"] = [
                        asdict(r) for r in sorted(instance.ranks.values(), key=lambda r: r.sort_key)
                    ]
                    row["selection_trace"] = instance.log
                    row["S0"] = {
                        "stage": snapshot.stage,
                        "tick": snapshot.tick,
                        "capacity": {
                            "logical": snapshot.capacity.logical,
                            "attempts": snapshot.capacity.attempts,
                            "reserved_logical": snapshot.capacity.reserved_logical,
                            "reserved_attempts": snapshot.capacity.reserved_attempts,
                        },
                        "observed_keys": [key for key, _ in snapshot.readings],
                        "candidate_keys": [c.basket.key() for c in snapshot.candidates],
                    }
                if instance is not None and experiment is not None:
                    row["S0"]["hash"] = observation_hash(snapshot)
                    row["priority_cpu_ns"] = {
                        "init": instance.initial_rank_ns,
                        "decisions": instance.rank_times_ns,
                    }
                cohort.append(row)
                runs.append(result)
            confusion = defaultdict(Counter)
            for row in cohort:
                if not row["score"]["protocol"]:
                    confusion[references[row["task"]]][outcome(row)] += 1
            algorithm_times = sorted(row["trace"]["runtime_ns"] for row in cohort)
            claimed = sum(r["score"]["claimed"] for r in cohort)
            baskets = sum(r["score"]["basket_task"] for r in cohort)
            scores[f"{arm}/{cap}"] = {
                **metrics(runs),
                "terminations": dict(Counter(outcome(r) for r in cohort)),
                "reference_status_confusion": confusion,
                "coverage_all_basket_tasks": {
                    "numerator": claimed,
                    "denominator": baskets,
                    "value": claimed / baskets if baskets else None,
                },
                "algorithm_runtime_p50_ns": algorithm_times[math.ceil(0.5 * len(cohort)) - 1],
                "algorithm_runtime_p95_ns": algorithm_times[math.ceil(0.95 * len(cohort)) - 1],
                "initial_logical_calls": sum(r["initial_cost"]["logical_calls"] for r in cohort),
                "initial_simulated_attempts": sum(
                    r["initial_cost"]["simulated_attempts"] for r in cohort
                ),
                "late_fallback_selected": sum(
                    x["source"] == "late_action"
                    for r in cohort
                    for x in r.get("selection_trace", ())
                ),
                "late_fallback_offer_events": sum(
                    any(source == "late_action" for _, _, _, source in x["order"])
                    for r in cohort
                    for x in r.get("selection_trace", ())
                ),
                "missing_estimate_actions": sum(
                    x["source"] == "missing_estimate"
                    for r in cohort
                    for x in r.get("frozen_priority", ())
                ),
            }
            rows.extend(cohort)
    return (
        {
            **config,
            "block_hash": block,
            "tasks": len(data.tasks),
            "families": len(all_families),
            "runs": len(rows),
        },
        rows,
        scores,
    )


def run(output):
    manifest, rows, scores = collect(ARMS, {"E-static": FrozenSelector})
    grouped = defaultdict(dict)
    for row in rows:
        grouped[row["cap"], row["task"]][row["policy"]] = row
    paired = []
    for (cap, task), arms in sorted(grouped.items()):
        h, e = arms["H"], arms["E-static"]
        paired.append(
            {
                "cap": cap,
                "task": task,
                "family": h["family"],
                "calibration_family": e["calibration_family"],
                "H_status": outcome(h),
                "E_status": outcome(e),
                "H_success": h["score"]["success"],
                "E_success": e["score"]["success"],
                "H_valid": h["score"]["valid"],
                "E_valid": e["score"]["valid"],
                "H_cost": cost(h),
                "E_cost": cost(e),
                "attempts_saved": cost(h) - cost(e),
            }
        )
    output.mkdir(parents=True, exist_ok=True)
    (output / "runs.jsonl.gz").write_bytes(
        gzip.compress(b"".join(encoded(row) + b"\n" for row in rows), mtime=0)
    )
    write_json(output / "scorecard.json", scores)
    write_json(output / "paired-h-e-static.json", paired)
    write_json(
        output / "manifest.json",
        {
            **manifest,
            "artifacts_sha256": {
                name: sha(output / name)
                for name in (
                    "runs.jsonl.gz",
                    "scorecard.json",
                    "paired-h-e-static.json",
                )
            },
        },
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    args = parser.parse_args()
    run(args.output)


if __name__ == "__main__":
    main()
