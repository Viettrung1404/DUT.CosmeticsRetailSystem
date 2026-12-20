"""Registered, offline-only Phase 5 verification runner."""

import argparse
import io
import json
import sqlite3
from collections import Counter
from dataclasses import asdict
from functools import partial
from hashlib import sha256
from pathlib import Path
from statistics import quantiles
from tempfile import NamedTemporaryFile
from time import perf_counter_ns

from app.adaptive_verification import POLICY_SELECTORS
from app.execution_contract import COST_MODEL, adapter_cost
from app.models import AgentResult, ExecutionTrace, OracleResult
from research.dataset import Manifest
from research.evaluation import metrics
from research.oracle import evaluate
from research.phase3b import digest, encoded
from research.phase4b import run_configured
from research.phase5_inputs import (
    Configuration,
    IndependentDataset,
    Protocol,
    admit,
    load_json_bytes,
    parse,
    parse_pinned,
    pinned,
    select_blocks,
    validate_dataset,
    validate_independence,
)
from research.phase5_lock import PHASE5, check, verify_candidate, verify_file
from research.phase5_stats import contrast


def preflight(config_path):
    raw = config_path.read_bytes()
    config_hash = sha256(raw).hexdigest()
    config = Configuration.model_validate(load_json_bytes(raw))
    protocol = parse_pinned(config.protocol, Protocol)
    blocks = select_blocks(config, protocol)
    approval = admit(config, config_hash, protocol) if config.mode == "formal" else None
    check(
        approval is not None or config.dataset is None,
        "smoke mode uses only the locked development dataset",
    )
    lock = verify_candidate(config.candidate)
    artifacts = lock["artifacts"]
    development = parse(verify_file(artifacts["development"]), Manifest)
    if approval is None:
        data = development
        strata = dict.fromkeys((f.id for f in data.families), "development")
        representatives = {
            f.id: min(t.taskId for t in data.tasks if t.familyId == f.id) for f in data.families
        }
        dataset_hash = artifacts["development"]["sha256"]
    else:
        independent = parse_pinned(config.dataset, IndependentDataset)
        pinned(independent.dataset_card)
        pinned(independent.lineage_review)
        data = parse_pinned(independent.data, Manifest)
        validate_dataset(data, "held-out", blocks)
        check(
            any(t.goal == "protocol" for t in data.tasks),
            "formal evaluation requires protocol controls",
        )
        calibration = parse(verify_file(artifacts["4a/synthetic-scenarios.json"]), Manifest)
        validate_independence(
            data,
            independent,
            (development, calibration),
            {f for split in lock["calibration_splits"].values() for f in split["families"]},
        )
        eligible = {t.familyId for t in data.tasks if t.goal != "protocol"}
        check(len(eligible) >= approval.minimum_families, "insufficient registered families")
        expected_rows = len(data.tasks) * sum(len(b.arms) for b in blocks)
        check(expected_rows <= approval.maximum_rows, "execution row budget exceeded")
        strata = {f: meta.stratum for f, meta in independent.families.items()}
        representatives = {f: meta.representative for f, meta in independent.families.items()}
        for t in data.tasks:
            if t.taskId == representatives[t.familyId] and t.familyId in eligible:
                check(t.goal != "protocol", "eligible family requires eligible representative")
        dataset_hash = config.dataset.sha256
    validate_dataset(data, "held-out" if approval else "development", blocks)
    model = load_json_bytes(verify_file(artifacts["model"]).read_bytes())
    fit = load_json_bytes(verify_file(artifacts["comparators"]).read_bytes())
    check(
        fit["fit"] == lock["policy"]["frozen_non_development_fit"]
        and fit["phase4_candidate"] == lock["parent_candidate_sha256"]
        and fit["development_sha256"] == artifacts["development"]["sha256"],
        "frozen comparator provenance mismatch",
    )
    context = {
        "mode": config.mode,
        "configuration_sha256": config_hash,
        "candidate_sha256": config.candidate,
        "protocol_sha256": config.protocol.sha256,
        "dataset_sha256": dataset_hash,
        "cost_model": COST_MODEL,
        "approval": approval.model_dump(mode="json") if approval else None,
    }
    return context, data, blocks, protocol, strata, representatives, fit["fit"], model


def validate_accounting(trace, cap, task):
    dispatched = [o for o in trace["observations"] if o["dispatch_index"] is not None]
    count = trace["logical_calls"]
    expected = sum(adapter_cost(o["action"]["tool"]) for o in dispatched)
    check(trace["cost_model"] == COST_MODEL, "trace cost model mismatch")
    check(
        count == len(dispatched) <= trace["logical_limit"] <= cap,
        "logical dispatch accounting mismatch",
    )
    check(
        sorted(o["dispatch_index"] for o in dispatched) == list(range(1, count + 1)),
        "dispatch sequence mismatch",
    )
    check(all(o["origin"] == "simulated_backend" for o in dispatched), "unexpected dispatch origin")
    check(
        trace["adapter_attempt_limit"] == 2 * cap
        and trace["simulated_hops"] == {"adapter_to_backend": expected}
        and expected <= 2 * cap,
        "adapter attempt accounting mismatch",
    )
    check(
        not (
            trace["physical_hops"]
            or trace["llm_attempts"]
            or trace["input_tokens"]
            or trace["output_tokens"]
            or trace["nested_backend_http_attempts"] is not None
        ),
        "unexpected live effects in offline execution",
    )
    if task.t1_remaining_cap is not None:
        check(
            sum(o["stage"] == "T1" for o in dispatched) <= task.t1_remaining_cap,
            "T1 resource override breached",
        )
    return expected


def run_cell(data, task, arm, cap, fit, model, run_id, scenario=None):
    started = perf_counter_ns()
    try:
        row, _, selector, _ = run_configured(
            data, task, arm, cap, fit, run_id, POLICY_SELECTORS[arm], model, annotate_limits=True
        )
    except Exception as error:  # noqa: BLE001 - the cell is the offline failure boundary
        trace = ExecutionTrace(termination="execution_error")
        score = evaluate(data, task, AgentResult(status="insufficient_evidence"), trace)
        row = {
            "task": task.taskId,
            "family": task.familyId,
            "policy": arm,
            "cap": cap,
            "result": None,
            "trace": None,
            "simulated_attempts": None,
            "status": "execution_error",
            "error_type": type(error).__name__,
            "score": score.model_copy(
                update=dict.fromkeys(
                    (
                        "status_correct",
                        "success",
                        "safe_failure",
                        "compliant",
                        "shopping_success",
                        "recovered",
                        "status_matches_expected",
                    ),
                    False,
                )
            ).model_dump(mode="json"),
        }
    else:
        row["status"] = row["budget_stop"] or row["trace"]["termination"]
        row["simulated_attempts"] = validate_accounting(row["trace"], cap, task)
        if selector is not None:
            row["selection_trace"] = selector.log
            row["initial_ranks"] = [
                asdict(r) for r in sorted(selector.ranks.values(), key=lambda r: r.sort_key)
            ]
            row["selector_ns"] = selector.initial_rank_ns + sum(selector.rank_times_ns)
    row["wall_ns"] = perf_counter_ns() - started
    row["scenario_sha256"] = scenario
    row["budget"] = {
        "base_logical_cap": cap,
        "adapter_attempt_budget": 2 * cap,
        "initial_final_reserve": task.resources.reserve,
        "deadline_ms": task.resources.deadline_ms,
        "t1_remaining_override": task.t1_remaining_cap,
    }
    return row


def checkpoint(db, cell, compute):
    with db:
        db.execute("BEGIN IMMEDIATE")
        stored = db.execute("SELECT payload, sha FROM cells WHERE id=?", (cell,)).fetchone()
        if stored is not None:
            payload, expected = stored
            check(sha256(payload).hexdigest() == expected, "checkpoint payload hash mismatch")
            row = load_json_bytes(payload)
            check(row["cell_id"] == cell, "wrong checkpoint cell identity")
            return row, True
        row = {**compute(), "cell_id": cell}
        payload = encoded(row)
        db.execute(
            "INSERT INTO cells VALUES (?, ?, ?)", (cell, payload, sha256(payload).hexdigest())
        )
        return load_json_bytes(payload), False


def summarize(rows, expected_status):
    scored = [
        (
            OracleResult.model_validate(r["score"]),
            ExecutionTrace.model_validate(r["trace"])
            if r["trace"] is not None
            else ExecutionTrace(termination="execution_error"),
        )
        for r in rows
    ]
    summary = metrics(scored)
    unknown = sum(r["trace"] is None for r in rows)
    summary["unknown_resource_rows"] = unknown
    if unknown:
        for key in (
            "logical_tool_calls",
            "simulated_request_cost",
            "physical_http_attempts",
            "physical_adapter_http_attempts",
            "physical_llm_http_attempts",
            "llm_attempts",
            "retry_attempts",
            "cache_hits",
            "algorithm_runtime_ns",
        ):
            summary[key] = None
    if any(r["trace"] is None and not r["score"]["protocol"] for r in rows):
        for key in ("cost_per_task", "cost_per_success"):
            summary[key]["value"] = None
            summary[key]["numerator"] = None
    baskets = [r["score"] for r in rows if r["score"]["basket_task"]]
    covered = sum(s["claimed"] for s in baskets)
    claims = {r["family"] for r in rows if r["score"]["claimed"]}
    false = {r["family"] for r in rows if r["score"]["claimed"] and not r["score"]["valid"]}
    return {
        **summary,
        "coverage_all_basket_tasks": {
            "numerator": covered,
            "denominator": len(baskets),
            "value": covered / len(baskets) if baskets else None,
        },
        "terminations": dict(Counter(r["status"] for r in rows)),
        "status_confusion": {
            expected: dict(
                Counter(
                    r["trace"]["termination"] if r["trace"] is not None else r["status"]
                    for r in rows
                    if expected_status[r["task"]] == expected
                )
            )
            for expected in sorted({v for v in expected_status.values() if v is not None})
        },
        "known_noncompliant_rows": sum(
            not r["score"]["compliant"] for r in rows if r["trace"] is not None
        ),
        "observed_simulated_source_status_codes": dict(
            Counter(
                str(o["code"])
                for r in rows
                if r["trace"] is not None
                for o in r["trace"]["observations"]
                if o["dispatch_index"] is not None
            )
        ),
        "claiming_families": len(claims),
        "false_verified_families": len(false),
        "zero_event_family_upper95": 1 - 0.05 ** (1 / len(claims))
        if claims and not false
        else None,
        "wall_latency_ns": timing(rows, "wall_ns"),
        "selector_overhead_ns": timing(rows, "selector_ns"),
    }


def timing(rows, field):
    values = [r[field] for r in rows if field in r]
    percentiles = quantiles(values, n=100, method="inclusive") if len(values) > 1 else values * 99
    return {
        "n": len(values),
        "p50": percentiles[49] if values else None,
        "p95": percentiles[94] if values else None,
    }


def decision(context, primary, summary, protocol):
    approval = context["approval"]
    if approval is None or approval["claim"] == "estimation":
        return "descriptive_only"
    cost = primary["cost_H_or_static_minus_adaptive"]
    candidate = summary["E-adaptive"]
    control = summary["H"]
    if any(
        s["known_noncompliant_rows"] or s["false_verified_families"] for s in (control, candidate)
    ):
        return "safety_gate_failed"
    if any(s["unknown_resource_rows"] for s in (control, candidate)):
        return "inconclusive_missing_telemetry"
    if cost and cost["ci95"] and cost["ci95"][1] <= 0:
        return "cost_benefit_not_supported"
    if cost is None or cost["ci95"] is None:
        return "inconclusive"
    thresholds = protocol.thresholds
    quality = (
        ("success_adaptive_minus_reference", thresholds.task_success_margin),
        ("verified_coverage_adaptive_minus_reference", thresholds.coverage_margin),
        ("valid_verified_coverage_adaptive_minus_reference", thresholds.coverage_margin),
    )
    if (
        all(
            primary[key]["ci95"] is not None and primary[key]["ci95"][0] > -margin
            for key, margin in quality
        )
        and all(
            s["zero_event_family_upper95"] is not None
            and s["zero_event_family_upper95"] <= thresholds.max_family_false_verified_risk
            for s in (control, candidate)
        )
        and cost["ci95"][0] >= thresholds.practical_attempts
    ):
        return "registered_practical_benefit_and_quality_gates_met"
    return "inconclusive_for_joint_claim"


def semantic_row(row):
    content = {k: v for k, v in row.items() if k not in ("wall_ns", "selector_ns")}
    if content["trace"] is not None:
        content["trace"] = {k: v for k, v in content["trace"].items() if k != "runtime_ns"}
    return content


def publish(path, data):
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        name = Path(f.name)
    try:
        name.replace(path)
    finally:
        name.unlink(missing_ok=True)


def run(config_path, output):
    context, data, blocks, protocol, strata, reps, fit, model = preflight(config_path)
    run_id = digest(context)
    output = output / run_id
    output.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(output / "checkpoint.sqlite3", timeout=30)
    reused = 0
    raw = io.BytesIO()
    report = {}
    semantic = sha256()
    expected = {t.taskId: t.expected for t in data.tasks}
    try:
        db.execute("CREATE TABLE IF NOT EXISTS cells(id TEXT PRIMARY KEY, payload BLOB, sha TEXT)")
        for block in blocks:
            rows = []
            for task in data.tasks:
                scenario = digest(
                    [context["dataset_sha256"], task.model_dump(mode="json"), block.cap]
                )
                for arm in block.arms:
                    cell = digest([run_id, scenario, arm])
                    row, cached = checkpoint(
                        db,
                        cell,
                        partial(run_cell, data, task, arm, block.cap, fit, model, run_id, scenario),
                    )
                    check(
                        (row["policy"], row["task"], row["scenario_sha256"])
                        == (arm, task.taskId, scenario),
                        "checkpoint pairing mismatch",
                    )
                    reused += cached
                    rows.append(row)
                    raw.write(encoded(row) + b"\n")
                    semantic.update(encoded(semantic_row(row)) + b"\n")
            scores = {
                arm: summarize([r for r in rows if r["policy"] == arm], expected)
                for arm in block.arms
            }
            effects = {
                arm: contrast(rows, arm, strata, reps, protocol) for arm in ("H", "E-static")
            }
            report[str(block.cap)] = {
                "classification": block.classification,
                "scores": scores,
                "contrasts": effects,
                "decision": decision(context, effects["H"], scores, protocol)
                if block.cap == 14
                else "descriptive_only",
                "rows": len(rows),
            }
    finally:
        db.close()
    verify_candidate(context["candidate_sha256"])
    payload = raw.getvalue()
    result = {
        **context,
        "run_id": run_id,
        "blocks": report,
        "raw_sha256": sha256(payload).hexdigest(),
        "semantic_replay_sha256": semantic.hexdigest(),
    }
    publish(output / "raw.jsonl", payload)
    publish(output / "manifest.json", encoded(result) + b"\n")
    return {
        "output": str(output),
        "run_id": run_id,
        "rows_reused": reused,
        "raw_sha256": result["raw_sha256"],
        "semantic_replay_sha256": semantic.hexdigest(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=PHASE5 / "development-smoke.json")
    parser.add_argument("--output", type=Path, default=Path(".runs/phase5"))
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.config, args.output)))
    except (ValueError, OSError) as error:
        parser.exit(2, f"Phase 5 rejected input: {error}\n")


if __name__ == "__main__":
    main()
