"""Audit the exact formal matrix and analyze frozen raw results without dispatch."""

import gzip
import json
import sqlite3
import sys
from collections import Counter, defaultdict
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from statistics import mean, median, stdev


def dump(path, value):
    path.write_text(
        json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True) + "\n",
        encoding="utf-8",
        newline="\n",
    )


def load(path):
    return json.loads(path.read_bytes())


def sha(raw):
    return sha256(raw).hexdigest()


def classify(row):
    score, trace = row["score"], row["trace"]
    if trace is None:
        return "execution_failure"
    if score["protocol"]:
        return "protocol_pass" if score["compliant"] else "protocol_failure"
    if score["success"]:
        return "task_success"
    if score["claimed"] and not score["valid"]:
        return "invalid_basket_verification"
    if score["shopping_success"]:
        return "valid_basket_strict_goal_not_met"
    if score["basket_task"] and score["feasible"] and score.get("retrieval_success") is False:
        return "feasible_D_missing_from_C"
    if row["status"] in {"budget_exhausted", "deadline_exhausted"}:
        return "resource_exhaustion"
    if row["status"] == "unavailable":
        return "source_unavailable"
    if row["status"] == "needs_input":
        return "clarification_exact_goal_not_met"
    if row["status"] == "insufficient_evidence":
        return "insufficient_evidence"
    return "other_procedural_or_goal_failure"


def primary_details(rows, reference, candidate):
    arm = {(r["task"], r["policy"]): r for r in rows if not r["score"]["protocol"]}
    pairs = defaultdict(list)
    for (task, policy), row in arm.items():
        if policy == reference:
            other = arm[task, candidate]
            pairs[row["family"]].append(
                None
                if row["simulated_attempts"] is None or other["simulated_attempts"] is None
                else row["simulated_attempts"] - other["simulated_attempts"]
            )
    if any(v is None for delta in pairs.values() for v in delta):
        return {"family_means": None, "reason": "Unknown cost; use registered bounds"}
    per_family = {k: mean(v) for k, v in sorted(pairs.items())}
    values = list(per_family.values())
    spread = stdev(values) if len(values) > 1 else None
    return {
        "family_means": per_family,
        "families": len(per_family),
        "tasks": sum(map(len, pairs.values())),
        "units": "simulated adapter attempts per task, averaged within family",
        "mean": mean(values),
        "median": median(values),
        "sample_sd": spread,
        "paired_cohen_dz": mean(values) / spread if spread else None,
        "favorable": sum(v > 0 for v in values),
        "unfavorable": sum(v < 0 for v in values),
        "tied": values.count(0),
    }


def audit_matrix(evidence, run_dir):
    prereg = load(evidence / "expected-matrix.json")
    runner = load(run_dir / "manifest.json")
    raw = (run_dir / "raw.jsonl").read_bytes()
    expected = {r["cell_id"]: r for r in prereg["cells"]}
    assert runner["raw_sha256"] == sha(raw) and runner["run_id"] == prereg["run_id"]
    assert all(runner[key] == val for key, val in prereg["context"].items())
    rows = [json.loads(line) for line in raw.splitlines()]
    ids = Counter(row["cell_id"] for row in rows)
    duplicates = [k for k, v in ids.items() if v > 1]
    missing = sorted(expected.keys() - ids.keys())
    unexpected = sorted(ids.keys() - expected.keys())
    mismatches = [
        r["cell_id"]
        for r in rows
        if r["cell_id"] in expected
        and any(
            r[k] != expected[r["cell_id"]][k]
            for k in ("scenario_sha256", "task", "family", "policy", "cap")
        )
    ]
    mismatches += [
        r["cell_id"]
        for r in rows
        if r["cell_id"] in expected
        and r["score"]["protocol"] != expected[r["cell_id"]]["protocol_control"]
    ]
    trace_failures = sum(r["trace"] is None for r in rows)
    complete = not (missing or duplicates or unexpected or mismatches) and len(rows) == 2160
    checkpoint = {}
    with sqlite3.connect(
        (run_dir / "checkpoint.sqlite3").resolve().as_uri() + "?mode=ro", uri=True
    ) as db:
        for ident, payload, fingerprint in db.execute("SELECT id,payload,sha FROM cells"):
            assert sha(payload) == fingerprint
            checkpoint[ident] = json.loads(payload)
    assert checkpoint == {r["cell_id"]: r for r in rows}
    assert [r["cell_id"] for r in rows] == list(expected)
    dump(
        evidence / "matrix-completeness.json",
        {
            "complete": complete,
            "registered_cells": len(expected),
            "observed_cells": len(rows),
            "per_cap": dict(Counter(r["cap"] for r in rows)),
            "eligible": sum(not r["score"]["protocol"] for r in rows),
            "protocol": sum(r["score"]["protocol"] for r in rows),
            "execution_failure_rows": trace_failures,
            "missing": missing,
            "duplicates": duplicates,
            "unexpected": unexpected,
            "mismatches": mismatches,
            "checkpoint_matches": len(checkpoint),
        },
    )
    if not complete:
        raise ValueError("Incomplete matrix; no full formal analysis")
    return rows, runner, raw, prereg


def explain(row):
    trace = row["trace"] or {}
    return {
        "task": row["task"],
        "family": row["family"],
        "terminal": row["status"],
        "goal_success": row["score"]["success"],
        "basket_claim": row["score"]["claimed"],
        "attempts": row["simulated_attempts"],
        "logical_calls": trace.get("logical_calls"),
        "action_sequence": [
            {k: obs.get(k) for k in ("stage", "action", "code", "data", "admission_id")}
            for obs in trace.get("observations", ())
        ],
        "final_admissions": trace.get("final_admissions"),
        "remaining_calls": trace.get("remaining_calls"),
        "final_reserved": trace.get("final_reserved"),
        "selector_decisions": row.get("selection_trace", []),
        "baseline_decisions": row.get("decisions"),
        "score": row["score"],
        "budget": row["budget"],
    }


def main():
    scratch, evidence, run_dir, repo = (Path(v).resolve() for v in sys.argv[1:])
    sys.path.insert(0, str(scratch / "ai-service"))
    from research.dataset import Manifest
    from research.phase5_inputs import Protocol
    from research.phase5_lock import ROOT
    from research.phase5_stats import contrast

    assert ROOT == scratch / "ai-service"
    rows, runner, raw, prereg = audit_matrix(evidence, run_dir)
    assert all(b["decision"] == "descriptive_only" for b in runner["blocks"].values())
    report = load(evidence / "approval-receipt.json")
    grouped = next(
        (scratch / "docs/ai-agent/05-experimental-evaluation").rglob("held-out-grouped.json")
    )
    assert sha(grouped.read_bytes()) == report["fingerprints"]["data"]
    data = Manifest.model_validate(load(grouped))
    protocol = Protocol.model_validate(load(evidence / "phase5c-protocol-authorized.json"))
    manifest = load(grouped.parent / "independent-dataset.json")
    specs = manifest["families"]
    strata = {k: v["stratum"] for k, v in specs.items()}
    reps = {k: v["representative"] for k, v in specs.items()}
    tasks = {t.taskId: t for t in data.tasks}
    metric = load(grouped.parent / "supplemental-metric.json")
    module_path = repo / metric["logic"]["path"]
    assert sha(module_path.read_bytes()) == metric["logic"]["sha256"]
    loader = spec_from_file_location("approved_supplemental", module_path)
    supplemental = module_from_spec(loader)
    loader.loader.exec_module(supplemental)
    supplemental_results = supplemental.summarize(data, rows, set(metric["eligible_intent_tasks"]))
    with (evidence / "raw.jsonl.gz").open("wb") as f:
        f.write(gzip.compress(raw, mtime=0))
    dump(evidence / "runner-manifest.json", runner)
    dump(
        evidence / "supplemental-results.json",
        {
            "classification": "descriptive_exploratory",
            "registered_tasks": metric["eligible_intent_tasks"],
            "source_sha256": metric["logic"]["sha256"],
            "results": supplemental_results,
            "world_optimality": "Shopping-verified basket in world-optimal C; outcomes include failures",
        },
    )
    block_extra = {}
    for cap in (14, 7, 10, 100):
        subset = [r for r in rows if r["cap"] == cap]
        recorded = runner["blocks"][str(cap)]
        comparisons = {
            ref: {
                "classification": "primary_estimation"
                if cap == 14 and ref == "H"
                else "mechanism_secondary"
                if cap == 14 and ref == "E-static"
                else "supplementary"
                if cap == 14
                else "sensitivity"
                if cap in (7, 10)
                else "diagnostic",
                "detail": primary_details(subset, ref, "E-adaptive"),
                "registered": recorded["contrasts"][ref]
                if ref in recorded["contrasts"]
                else contrast(subset, ref, strata, reps, protocol),
            }
            for ref in ("H", "E-static", "A", "F")
        }
        # Each stratum preserves complete pairs and frozen statistic definitions.
        subgroup = {}
        for stratum in prereg["strata"]:
            sample = [r for r in subset if strata[r["family"]] == stratum]
            subgroup[stratum] = {
                "classification": "exploratory_small_group",
                "H_minus_E_adaptive": primary_details(sample, "H", "E-adaptive"),
                "intervals": contrast(sample, "H", strata, reps, protocol),
            }
        basket = [r for r in subset if tasks[r["task"]].goal == "basket"]
        safety, diagnostics = {}, {}
        for arm, scores in recorded["scores"].items():
            samples = [r for r in subset if r["policy"] == arm]
            claims = [r for r in samples if r["score"]["claimed"]]
            # The oracle's checks include evidence scope, price and final admission.
            predicates = Counter(v for r in claims for v in r["score"]["hard_checks"])
            controls = [r for r in samples if r["score"]["protocol"]]
            privacy = sum(bool((r["trace"] or {}).get("privacy_violation")) for r in samples)
            safety[arm] = {
                "basket_claims": len(claims),
                "claiming_families": scores["claiming_families"],
                "false_verified_claims": scores["false_verified_rate"],
                "false_verified_families": scores["false_verified_families"],
                "zero_event_one_sided_upper95": scores["zero_event_family_upper95"],
                "protocol_compliance_out_of_12": scores["protocol_compliance"],
                "contract_groups_covered_by_controls": 5,
                "known_noncompliant_rows": scores["known_noncompliant_rows"],
                "privacy_violation_rows": privacy,
                "protocol_noncompliant_rows": sum(not r["score"]["compliant"] for r in controls),
                "hard_checks": dict(predicates),
                "complete_non_unknown_claim_checks": {
                    "numerator": sum(predicates.values()) - predicates["UNKNOWN"],
                    "denominator": sum(predicates.values()),
                },
            }
            clarification = [r for r in samples if tasks[r["task"]].goal == "clarify"]
            bs = [r for r in basket if r["policy"] == arm]
            selected = [ev for r in samples for ev in r.get("selection_trace", ())]
            diagnostics[arm] = {
                "classified_terminal_or_goal_failure": dict(Counter(map(classify, samples))),
                "clarification_diagnostic": {
                    "n": len(clarification),
                    "correct_terminal": sum(
                        r["score"]["status_matches_expected"] is True for r in clarification
                    ),
                    "exact_missing_slot": sum(
                        (r["result"] or {}).get("answer") == tasks[r["task"]].answer_gold
                        for r in clarification
                    ),
                },
                "basket_only": {
                    "n": len(bs),
                    "strict_task_success": sum(r["score"]["success"] for r in bs),
                },
                "source_errors": scores["observed_simulated_source_status_codes"],
                "selector_decision_count": len(selected),
                "selector_invalidation_entry_count": sum(
                    bool(ev.get("invalidated_keys")) for ev in selected
                ),
                "resource_exhausted_tasks": sum(
                    bool((r["trace"] or {}).get("exhausted")) for r in samples
                ),
                "observed_final_admissions": sum(
                    len((r["trace"] or {}).get("final_admissions", [])) for r in samples
                ),
                "physical_attempts": scores["physical_http_attempts"],
                "llm_attempts": scores["llm_attempts"],
                "input_tokens": sum((r["trace"] or {}).get("input_tokens", 0) for r in samples),
                "output_tokens": sum((r["trace"] or {}).get("output_tokens", 0) for r in samples),
            }
        block_extra[str(cap)] = {
            "comparisons": comparisons,
            "strata": subgroup,
            "safety": safety,
            "failure_and_mechanism_diagnostics": diagnostics,
            "basket_only_paired_H_vs_adaptive": contrast(basket, "H", strata, reps, protocol),
        }
    dump(
        evidence / "results.json",
        {
            "run_id": runner["run_id"],
            "decision": "descriptive_only",
            "counts": {
                "tasks": 108,
                "eligible_tasks": 96,
                "eligible_families": 94,
                "basket_tasks": 84,
                "basket_families": 82,
                "feasible_d_families": 64,
                "feasible_c_families": 53,
                "protocol_controls": 12,
                "cells": len(rows),
            },
            "protocol": {
                "seed": protocol.bootstrap_seed,
                "draws": protocol.bootstrap_draws,
                "reference_thresholds": protocol.thresholds.model_dump(mode="json"),
            },
            "units": {
                "simulated_request_cost": "simulated adapter attempts, all rows",
                "cost_per_task": "simulated adapter attempts, eligible tasks",
                "wall_latency_ns": "ns, wall-clock instrumentation; no network latency",
                "quality_rates": "proportions with metric-specific numerator and denominator",
            },
            "aggregate": runner["blocks"],
            "additional": block_extra,
        },
    )
    p = block_extra["14"]["comparisons"]["H"]["detail"]["family_means"]
    assert p is not None
    examples = []
    for label, matches in (
        ("cost_favorable", [k for k, v in p.items() if v > 0]),
        ("cost_unfavorable", [k for k, v in p.items() if v < 0]),
        ("cost_tied", [k for k, v in p.items() if not v]),
    ):
        if not matches:
            continue
        family = min(matches, key=lambda f: (-abs(p[f]), f))
        examples.append(
            {
                "type": label,
                "family": family,
                "family_cost_difference": p[family],
                "traces": [
                    explain(r)
                    for r in rows
                    if r["cap"] == 14
                    and r["family"] == family
                    and r["policy"] in {"H", "E-static", "E-adaptive"}
                ],
            }
        )
    cap14 = {(r["task"], r["policy"]): r for r in rows if r["cap"] == 14}
    for winning_arm, losing_arm in (("E-adaptive", "H"), ("H", "E-adaptive")):
        candidates = [
            t
            for t in sorted(tasks)
            if cap14[t, winning_arm]["score"]["success"]
            and not cap14[t, losing_arm]["score"]["success"]
        ]
        if candidates:
            task_id = candidates[0]
            examples.append(
                {
                    "type": f"strict_goal_win_{winning_arm}",
                    "family": tasks[task_id].familyId,
                    "traces": [
                        explain(cap14[task_id, arm]) for arm in ("H", "E-static", "E-adaptive")
                    ],
                }
            )
    dump(
        evidence / "representative-traces.json",
        {
            "selection": "Cap 14, greatest absolute cost difference within sign; lexical tie-break. First strict discordance in each direction.",
            "examples": examples,
        },
    )
    print(json.dumps(block_extra["14"]["comparisons"]["H"]["detail"] | {"family_means": None}))


if __name__ == "__main__":
    main()
