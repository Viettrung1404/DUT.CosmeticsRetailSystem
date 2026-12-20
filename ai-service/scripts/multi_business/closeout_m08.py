"""Execute or resume the M08 archive-only handoff. This command has no agent runner."""

import hashlib
import json
import os
import tempfile
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

from research.multi_business.scope.pilot_audit import packed, resume_or_create
from scripts.multi_business.check_m07 import DOCS, ROOT, digest, read, repo_file, require, verify

OUT = DOCS / "evidence/m08-evaluation-results.json"
MANIFEST = DOCS / "m07-manifest.json"
COST_KEYS = (
    "logical_calls",
    "adapter_attempts",
    "physical_http",
    "model_calls",
    "tokens_in_reserved",
    "tokens_out_reserved",
    "tokens_in_reported",
    "tokens_out_reported",
    "retries",
)


def hash_json(value):
    return hashlib.sha256(packed(value)).hexdigest()


def build_results():
    verify()
    state = read(DOCS / "STATE.json")
    protocol = state["m07_closeout"]
    budget = state["m06_followup"]
    matrix = read(repo_file(protocol["matrix"]))
    milestone = next(step for step in state["steps"] if step["id"] == "M08")
    require(
        state["research_decision"] in {"NO_GO", "INCONCLUSIVE"}
        and protocol["branch"] == "G_DEMO_REPORT"
        and budget["additional_budget_vnd"] == budget["provider_attempts_allocated"] == 0
        and protocol["formal_freeze"] == "NOT_STARTED"
        and milestone.get("formal_run_eligible") is False
        and matrix["m08"]["scheduled_agent_cells"] == 0
        and matrix["m08"]["scheduled_provider_calls"] == 0,
        "this entry point is limited to the archived closeout branch",
    )
    checkpoint = repo_file(budget["audit_checkpoint"])
    require(checkpoint.is_file(), "the M06 checkpoint is required")
    pilot, reused = resume_or_create(checkpoint)
    require(reused, "M06 checkpoint should already exist")
    trace_file = DOCS / "evidence/m05-replay-traces.json"
    trace = read(trace_file)
    cells = {}
    for key, row in trace["cells"].items():
        version, _, _, origin, _, replicate = key.split("/")
        if origin == "m04":
            identity = (row["family"], row["variant"], row["arm"])
            require(identity not in cells, "duplicate pilot cell")
            cells[identity] = (key, version, replicate, row)
    rows = []
    by_family = defaultdict(list)
    totals = defaultdict(Counter)
    used = set()
    for pair in pilot["rows"]:
        family, variant = pair["family"], pair["variant"]
        included = ("G", "S", "F") if variant == "changed" else ("G", "S")
        scores = {}
        for arm in included:
            identity = (family, variant, arm)
            require(identity not in used, "duplicate pair output")
            used.add(identity)
            key, version, replicate, row = cells[identity]
            cost = {k: row["score"]["cost"][k] for k in COST_KEYS}
            scores[arm] = row["score"]["strict_success"]
            totals[arm].update(cost)
            rows.append(
                {
                    "archive_cell_id": key,
                    "experiment_version": version,
                    "family": family,
                    "variant": variant,
                    "arm": arm,
                    "replicate": int(replicate),
                    "plan_id": hash_json(row["initial_plan"]),
                    "strict_success": scores[arm],
                    "reason": row["score"]["error"],
                    "cost": cost,
                }
            )
        require(
            scores["G"] == pair["G"] and scores["S"] == pair["S"],
            "pilot score differs from source trace",
        )
        by_family[family].append(scores["S"] - scores["G"])
    require(
        len(by_family) == pilot["families"]
        and all(len(values) == 2 for values in by_family.values())
        and len(rows) == 2 * pilot["paired_variants"] + pilot["F_changed_only"]["cells"],
        "incomplete archived matrix",
    )
    effect_pp = 100 * mean(mean(values) for values in by_family.values())
    require(effect_pp == pilot["paired_S_minus_G_pp"], "pilot estimand mismatch")
    sources = (MANIFEST, checkpoint, trace_file, DOCS / "m07-run-matrix.json", Path(__file__))
    return {
        "report_version": "m08-closeout-v1",
        "deliverable_status": "COMPLETE",
        "research_decision": pilot["decision"],
        "formal_benchmark_status": "NOT_APPLICABLE",
        "formal_execution": {
            "status": "NOT_RUN",
            "freeze": "NOT_STARTED",
            "families_scheduled": 0,
            "cells_scheduled": 0,
            "cells_completed": 0,
            "missing_cell_ids": [],
            "coverage": None,
            "ci95_pp": None,
            "provider_calls": 0,
            "physical_backend_http": 0,
            "paid_vnd": 0,
            "attempt_ledger": None,
        },
        "archived_pilot": {
            "label": "development_mock_backend_fixture_same_initial_plan_replay",
            "families": len(by_family),
            "paired_variants": pilot["paired_variants"],
            "paired_coverage": 1.0,
            "family_effects_pp": {k: 100 * mean(v) for k, v in by_family.items()},
            "paired_S_minus_G_pp": effect_pp,
            "ci95_pp": None,
            "ci_status": "descriptive ceiling replay; no confirmatory sample or CI",
            "F_scope": "changed_only",
            "outcomes": pilot["outcomes"],
            "cost_by_arm": {arm: {k: cost[k] for k in COST_KEYS} for arm, cost in totals.items()},
            "rows": rows,
        },
        "review": matrix["review"],
        "provenance_sha256": {path.relative_to(ROOT).as_posix(): digest(path) for path in sources},
        "next_step": "M09_G_DEMO_THEN_M10_REPORT",
    }


def execute_or_resume():
    # The archive estimate may be recomputed for validation. No new cell can be scheduled.
    result = build_results()
    if OUT.exists():
        require(read(OUT) == result, "M08 archive checkpoint mismatch; retain existing artifact")
        return result, True
    with tempfile.NamedTemporaryFile(dir=OUT.parent, delete=False, mode="wb") as out:
        tmp = Path(out.name)
        out.write(json.dumps(result, ensure_ascii=False, indent=2).encode("utf-8") + b"\n")
    try:
        os.link(tmp, OUT)
    except FileExistsError:
        require(read(OUT) == result, "concurrent M08 archive checkpoint mismatch")
        return result, True
    finally:
        tmp.unlink()
    return result, False


def main():
    result, reused = execute_or_resume()
    print(
        json.dumps(
            {
                "reused": reused,
                "deliverable_status": result["deliverable_status"],
                "formal_benchmark_status": result["formal_benchmark_status"],
                "formal_cells": result["formal_execution"]["cells_completed"],
                "pilot_pairs": result["archived_pilot"]["paired_variants"],
                "archive_rows": len(result["archived_pilot"]["rows"]),
            }
        )
    )


if __name__ == "__main__":
    main()
