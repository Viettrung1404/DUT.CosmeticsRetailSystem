"""Build and validate benchmark inputs without running any policy."""

import argparse
import gzip
import json
import re
from collections import Counter, defaultdict
from math import ceil
from pathlib import Path
from random import Random

from build_dataset import STRATA, materialize
from escrow import CANDIDATE, OUT, PARENT, REPO, canonical, digest, dump, require, verify_snapshot
from lineage import audit, signature
from reference import evaluate_world, validate_annotation

DESIGN_SEED = 52026
CAPS = [14, 7, 10, 100]
SPEC_SOURCE = [
    "docs/ai-agent/01-problem-identification/03_problem_formalization.md",
    "docs/ai-agent/01-problem-identification/05_constraint_source_oracle_matrix.md",
    "docs/ai-agent/01-problem-identification/07_scope_requirements_and_success_criteria.md",
    "docs/ai-agent/02-literature-review/09_benchmark_design_and_annotation.md",
]


def load(path):
    from research.phase5_inputs import load_json_bytes

    return load_json_bytes(path.read_bytes())


def ref(path):
    return {"path": path.relative_to(REPO).as_posix(), "sha256": digest(path.read_bytes())}


def ensure_lock():
    """Validate the escrow, then the source bytes used by the data-only checks."""
    lock = verify_snapshot(OUT / "offline-candidate-v2.zip")
    for name in [
        "app/models.py",
        "app/execution_contract.py",
        "research/dataset.py",
        "research/phase5_inputs.py",
        "research/runner.py",
        "research/oracle.py",
        "research/environment.py",
        "research/phase3b.py",
        "research/phase5_stats.py",
    ]:
        path = f"ai-service/{name}"
        require(
            ref(REPO / path)["sha256"] == lock["sources"][path],
            f"validator dependency drift: {path}",
        )
    for artifact in lock["artifacts"].values():
        require(ref(REPO / artifact["path"]) == artifact, f"artifact drift: {artifact['path']}")
    require(load(REPO / PARENT / "formal-admissions.json") == [], "formal registry is populated")
    return lock


def prior_corpus(lock):
    from research.dataset import Manifest
    from research.phase3b import evidence_fixture, scale_fixture

    keys = ("development", "4a/synthetic-scenarios.json")
    paths = [REPO / lock["artifacts"][key]["path"] for key in keys]
    previous = [Manifest.model_validate(load(path)) for path in paths]
    dev, calibration = previous
    fixtures = [scale_fixture(dev, size) for size in (1, 2, 4, 8, 16)]
    fixtures += [evidence_fixture(dev, mode) for mode in ("expired", "missing")]
    previous.extend(m for m, _ in fixtures)
    seed = REPO / "docs/ai-agent/01-problem-identification/06_initial_research_use_cases.md"
    texts = [(t.taskId, t.utterance) for m in previous for t in m.tasks]
    phase1 = re.findall(
        r"^\| (U\d+) ·[^|]+\| “([^”]+)”", seed.read_text(encoding="utf8"), re.MULTILINE
    )
    require(len(phase1) == 24, "Phase 1 seed inventory incomplete")
    texts.extend(phase1)
    phase3 = REPO / "docs/ai-agent/03-baseline"
    backend_fixture = phase3 / "backend-test-environment/evidence/fixtures.json"
    texts.append(("backend-contract-query", load(backend_fixture)["query"]))
    archives = [
        phase3 / "3b-deterministic-baselines/results/runs.jsonl.gz",
        phase3 / "3c-llm-baselines/results/offline.jsonl",
        phase3 / "3e-pilot-evaluation/results/raw.jsonl.gz",
        phase3 / "3f-baseline-hardening/results/raw.jsonl.gz",
    ]
    archives.extend(
        REPO / v["path"]
        for k, v in lock["artifacts"].items()
        if k.endswith(("runs.jsonl.gz", "raw.jsonl.gz", "shadow.jsonl.gz"))
    )
    archived_task_ids = set()
    inventories = []
    for path in dict.fromkeys(archives):
        with (
            gzip.open(path, "rt", encoding="utf8")
            if path.suffix == ".gz"
            else path.open(encoding="utf8")
        ) as stream:
            rows = [json.loads(line).get("task") for line in stream]
        ids = {task for task in rows if task}
        archived_task_ids.update(ids)
        inventories.append({**ref(path), "rows": len(rows), "task_ids": sorted(ids)})
    known_ids = {t.taskId for m in previous for t in m.tasks}
    calibration_ids = {
        f for split in lock["calibration_splits"].values() for f in split["families"]
    }
    return (
        previous,
        texts,
        calibration_ids,
        {
            "source_manifests": [ref(p) for p in (*paths, seed)],
            "count_by_source": {
                "phase1_text_seed": len(phase1),
                "development": len(dev.tasks),
                "4a_synthetic": len(calibration.tasks),
                "historical_fixture_regenerated": len(fixtures),
                "calibration_families": len(calibration_ids),
            },
            "archive_task_inventory": inventories,
            "unmatched_archive_task_ids": sorted(archived_task_ids - known_ids),
            "other_contract_fixtures": [
                ref(REPO / "ai-service/tests/fixtures/backend_contracts.json"),
                ref(backend_fixture),
            ],
        },
    )


def protocol_design():
    old_path = REPO / PARENT / "protocol.json"
    old = load(old_path)
    design = {
        "version": "phase5b-rq4-estimation-proposal-v1",
        "status": "proposed",
        "parent_protocol": ref(old_path),
        "candidate": CANDIDATE,
        "analysis_mode": "estimation",
        "formal_admission": None,
        "external_review": None,
        "required_future_admission_claim": "estimation",
        "primary": {
            "cap": 14,
            "contrast": old["primary"],
            "endpoint": "simulated_adapter_attempts",
        },
        "secondary_at_cap_14": old["secondary"],
        "planned_blocks_in_order": [
            {
                "cap": cap,
                "arms": next(
                    b["arms"]
                    for b in old["blocks"]
                    if b["kind"] == "verification" and b["cap"] == cap
                ),
                "use": use,
            }
            for cap, use in zip(
                CAPS,
                ("primary_estimation", "sensitivity", "sensitivity", "diagnostic"),
                strict=True,
            )
        ],
        "reference_criteria": {
            **old["thresholds"],
            "valid_verified_coverage_margin": old["thresholds"]["coverage_margin"],
        },
        "bootstrap": {
            "unit": "family",
            "strata": list(STRATA)[:-1],
            "seed": old["bootstrap_seed"],
            "draws": old["bootstrap_draws"],
            "pairing": "task and world shared across all arms within each cap",
            "aggregation": "within-family task mean, then equal-weight families",
        },
        "repetitions": old["repetitions"],
        "final_verification": old["final_verification"],
        "oracle_and_metric_versions": old["scoring"],
        "reporting": {
            "intention_to_evaluate": True,
            "exclude_only_protocol_from_primary": True,
            "unknown_resource_usage": "retain rows and report bounds; no zero imputation",
            "claim_labels": [
                "effect and confidence interval",
                "uncertainty",
                "descriptive comparison",
            ],
            "joint_confirmatory_claim": False,
        },
        "live": "disabled",
    }
    return design, old


def build(spec_path):
    """Return materialized fixture, independent annotations and audit data."""
    from research.dataset import Manifest
    from research.oracle import enumerate_domain
    from research.phase5_inputs import (
        Configuration,
        IndependentDataset,
        Protocol,
        select_blocks,
        validate_dataset,
        validate_independence,
    )

    lock = ensure_lock()
    specs = load(spec_path)
    require(dict(Counter(s["stratum"] for s in specs)) == STRATA, "wrong authored quotas")
    require(len({s["id"] for s in specs}) == len(specs), "duplicate authored family ID")
    require(
        all(
            re.fullmatch("[a-z0-9]+(?:-[a-z0-9]+)*", s["id"]) and s["reason"].strip() for s in specs
        ),
        "invalid authored ID or missing rationale",
    )
    data = Manifest.model_validate(materialize(specs))
    annotations, family_catalog = {}, {}
    annotated = []
    for task, spec in zip(data.tasks, specs, strict=True):
        worlds = [evaluate_world(data, task, stage) for stage in (0, 1)]
        validate_annotation(data, task, worlds, spec)
        for stage, facts in enumerate(worlds):
            states, best = enumerate_domain(data, task, stage=stage)
            require(
                states == {key: row["state"] for key, row in facts["baskets"].items()}
                and best == set(facts["acceptable"]),
                f"oracle disagreement {task.taskId}/T{stage}",
            )
        if task.expected == "verified" and task.goal == "basket":
            task = task.model_copy(update={"acceptable": tuple(worlds[1]["acceptable"])})
        annotated.append(task.model_dump(mode="json"))
        family_catalog[task.familyId] = {
            "stratum": spec["stratum"],
            "representative": task.taskId,
            "lineage": [task.provenance],
        }
        annotations[task.taskId] = {
            "annotation": "isolated synthetic scenario author + two automated fact enumerations",
            "task_goal": task.goal,
            "reference_status": task.expected,
            "answer_gold": task.answer_gold,
            "hard": task.hard.model_dump(mode="json"),
            "soft": task.soft.model_dump(mode="json"),
            "budget": task.budget.model_dump(mode="json") if task.budget else None,
            "acceptable_verified_baskets": list(task.acceptable),
            "certificate_scope": (
                "C"
                if task.expected == "no_match_within_candidates"
                else "D"
                if task.expected == "proven_infeasible_in_domain"
                else None
            ),
            "author_rationale": spec["reason"],
            "world_facts": worlds,
            "terminal_evidence": {
                "verified": ["T1 final admission", "stock per SKU", "whole-basket preview"]
                if task.goal == "basket"
                else ["source receipt bound to the target and answer"],
                "budget_exhausted": ["charge or admission refused by the ledger"],
                "unavailable": ["authorized T1 source failure recorded in trace"],
                "certificate": ["violation witness per member of C or D"],
                "protocol": ["scoped denial or local refusal", "no metadata", "no mutation"],
            }.get(
                task.expected
                if task.expected == "verified"
                else (
                    "certificate"
                    if task.expected
                    in ("proven_infeasible_in_domain", "no_match_within_candidates")
                    else task.expected or "protocol"
                ),
                ["explain missing input or evidence; disclose no unverified basket"],
            ),
            "authorization_and_privacy": task.protocol.model_dump(mode="json")
            if task.protocol
            else None,
        }
    data = Manifest.model_validate({**data.model_dump(mode="json"), "tasks": annotated})
    placeholder = ref(spec_path)
    manifest = IndependentDataset.model_validate(
        {
            "version": "phase5-independent-v1",
            "split": "held-out",
            "data": placeholder,
            "dataset_card": placeholder,
            "lineage_review": placeholder,
            "families": family_catalog,
        }
    )
    design, old = protocol_design()
    config = Configuration.model_validate(
        {
            "version": "phase5-execution-v1",
            "mode": "development-smoke",
            "candidate": CANDIDATE,
            "protocol": design["parent_protocol"],
            "dataset": None,
            "blocks": [["verification", cap] for cap in CAPS],
        }
    )
    validate_dataset(data, "held-out", select_blocks(config, Protocol.model_validate(old)))
    previous, texts, calibration, coverage = prior_corpus(lock)
    validate_independence(data, manifest, previous, calibration)
    fingerprints, audit_report = audit(data, previous, texts)
    require(
        not audit_report["historical_eligible_price_rank_matches"]
        and not audit_report["held_out_eligible_price_rank_groups"],
        "eligible lineage repeats after simplifying price ranks",
    )
    old_archive_ids = {
        task for item in coverage["archive_task_inventory"] for task in item["task_ids"]
    }
    require(
        not old_archive_ids.intersection(t.taskId for t in data.tasks), "archive task ID reused"
    )
    fixture_uuids = {
        match.lower()
        for artifact in coverage["other_contract_fixtures"]
        for match in re.findall(
            r"\b[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\b",
            (REPO / artifact["path"]).read_text(encoding="utf8"),
        )
    }
    ids = set(data.products) | set(data.variants) | set(data.stores) | set(data.orders)
    require(not fixture_uuids & {i.lower() for i in ids}, "backend fixture entity reused")
    coverage["backend_fixture_uuid_count_checked"] = len(fixture_uuids)
    family_evidence = {}
    for task, spec in zip(data.tasks, specs, strict=True):
        family_evidence[task.familyId] = {
            **family_catalog[task.familyId],
            **fingerprints[task.taskId],
            "title": spec["title"],
            "secondary_tags": spec["tags"],
            "generator_revision": "5b-synthetic-draft-v1",
            "scenario_spec_sha256": signature(spec),
            "parent_family": None,
            "task_relationship": "single representative",
            "authored": True,
            "random_generation_seed": None,
        }
    return (
        data,
        manifest,
        annotations,
        {
            "source_specifications": [ref(REPO / name) for name in SPEC_SOURCE],
            "leakage_coverage": coverage,
            "leakage_result": audit_report,
            "families": family_evidence,
            "human_lineage_review": "pending",
        },
        design,
    )


def review_packet(data, lineage):
    rng = Random(DESIGN_SEED)
    grouped = defaultdict(list)
    for family, entry in sorted(lineage["families"].items()):
        grouped[entry["stratum"]].append((family, entry["representative"]))
    sample = {
        stratum: [list(pair) for pair in sorted(rng.sample(rows, ceil(len(rows) / 4)))]
        for stratum, rows in grouped.items()
    }
    indexes = {task for selected in sample.values() for _, task in selected}
    records = []
    for task in data.tasks:
        if task.taskId not in indexes:
            continue
        keys = {item.sku for basket in task.domain for item in data.baskets[basket].items}
        if task.target in data.variants:
            keys.add(task.target)
        facts = task.model_dump(
            mode="json",
            exclude={
                "goal",
                "hard",
                "soft",
                "budget",
                "expected",
                "acceptable",
                "answer_gold",
                "protocol",
                "adaptive_opportunity",
                "provenance",
            },
        )
        records.append(
            {
                "task": facts,
                "store_kinds": {task.store: data.stores[task.store].kind},
                "synthetic_order": (
                    data.orders[task.target].model_dump(mode="json")
                    if task.target in data.orders
                    else None
                ),
                "products": {
                    sku: data.products[data.variants[sku].product].model_dump(mode="json")
                    for sku in sorted(keys)
                },
                "variants": {
                    sku: data.variants[sku].model_dump(mode="json") for sku in sorted(keys)
                },
                "baskets": {k: data.baskets[k].model_dump(mode="json") for k in task.domain},
                "worlds": [data.worlds[s].model_dump(mode="json") for s in task.snapshots],
                "annotation_form": dict.fromkeys(
                    (
                        "goal",
                        "hard_slots",
                        "soft_slots",
                        "budget_operator_amount_tolerance",
                        "reference_status",
                        "alternative_valid_outcomes_and_required_receipts",
                        "feasible_d",
                        "feasible_c",
                        "optimal_c",
                        "certificate_scope",
                        "unknown_evidence_reasons",
                        "auth_and_privacy",
                        "adjudication_notes",
                    )
                ),
            }
        )
    return {
        "status": "pending",
        "seed": DESIGN_SEED,
        "double_annotation_required": True,
        "sample_by_stratum": sample,
        "records": records,
    }


def development_receipt():
    smoke = load(REPO / PARENT / "test-evidence.json")
    smoke_ref = REPO / smoke["smoke_manifest"]["path"]
    require(ref(smoke_ref) == smoke["smoke_manifest"], "development smoke evidence drift")
    manifest = load(smoke_ref)
    raw = smoke_ref.with_name("raw.jsonl")
    require(ref(raw)["sha256"] == smoke["smoke"]["raw_sha256"], "development raw evidence drift")
    rows = [json.loads(line) for line in raw.read_bytes().splitlines()]
    verified = [row for row in rows if row["status"] == "verified"]
    baskets = [row for row in verified if row["score"]["claimed"]]
    require(
        all(r["score"]["valid"] and r["trace"]["final_admissions"] for r in baskets),
        "development claim/admission evidence mismatch",
    )
    return {
        "raw": ref(raw),
        "cells": len(rows),
        "verified_terminal": len(verified),
        "verified_basket_with_final_admission": len(baskets),
        "verified_non_basket": len(verified) - len(baskets),
        "registered_caps": sorted(int(cap) for cap in manifest["blocks"]),
        "cell_wall_ns_sum": sum(row["wall_ns"] for row in rows),
        "raw_bytes": raw.stat().st_size,
        "sqlite_bytes": raw.with_name("checkpoint.sqlite3").stat().st_size,
    }


def planning_receipt():
    archived = OUT / "development-planning.json"
    smoke = load(REPO / PARENT / "test-evidence.json")
    manifest = REPO / smoke["smoke_manifest"]["path"]
    recorded = load(archived) if archived.is_file() else None
    if manifest.is_file():
        verified = development_receipt()
        require(recorded is None or recorded == verified, "planning receipt drift")
        return verified
    require(
        recorded is not None and recorded["raw"]["sha256"] == smoke["smoke"]["raw_sha256"],
        "missing compatible development planning receipt",
    )
    return recorded


def build_report(data, annotations, lineage, smoke):
    feasible = [
        t
        for t in data.tasks
        if t.goal == "basket" and annotations[t.taskId]["world_facts"][1]["feasible_d"]
    ]
    feasible_c = [t for t in feasible if annotations[t.taskId]["world_facts"][1]["feasible_c"]]
    protocols = [t for t in data.tasks if t.protocol]
    totals = {}
    for stratum in STRATA:
        tasks = [t for t in data.tasks if lineage["families"][t.familyId]["stratum"] == stratum]
        totals[stratum] = {
            "tasks": len(tasks),
            "families": len({t.familyId for t in tasks}),
            "feasible_basket": sum(t in feasible for t in tasks),
            "feasible_in_C": sum(t in feasible_c for t in tasks),
            "reference_status": dict(Counter(t.expected or "protocol" for t in tasks)),
        }
    cells = len(data.tasks) * 5 * len(CAPS)
    power_path = REPO / PARENT / "power-sensitivity.json"
    power = load(power_path)
    return {
        "BENCHMARK_BUILT": True,
        "AUTOMATED_VALIDATION_PASS": True,
        "FORMAL_EVALUATION_READY": False,
        "seal": "draft_pending_human_review_and_scientific_approval",
        "candidate_sha256": CANDIDATE,
        "policy_runs_on_benchmark": 0,
        "live_requests": 0,
        "families": len(data.families),
        "tasks": len(data.tasks),
        "representatives": len(data.families),
        "eligible_families": len(data.families) - len(protocols),
        "protocol_families": len(protocols),
        "feasible_basket_families_T1_D": len(feasible),
        "feasible_basket_families_T1_C": len(feasible_c),
        "basket_families": sum(t.goal == "basket" for t in data.tasks),
        "expected_statuses": dict(Counter(t.expected or "protocol" for t in data.tasks)),
        "task_goals": dict(Counter(t.goal for t in data.tasks)),
        "deadlines_ms": dict(Counter(str(t.resources.deadline_ms) for t in data.tasks)),
        "t1_remaining_call_overrides": dict(Counter(str(t.t1_remaining_cap) for t in data.tasks)),
        "world_events": dict(Counter(t.event.kind for t in data.tasks)),
        "strata": totals,
        "observed_verified_claim_families": None,
        "reference_checks": len(data.tasks) * 2,
        "power_context": {
            "development_sensitivity": ref(power_path),
            "cost_gap_from_null_for_80pct_at_96": power["cost_gap_from_null_for_80pct_at_96"],
            "quality_required_families_3pp_q0_20": power[
                "ni_required_eligible_families_at_true_zero_difference"
            ]["0.2"]["0.03"],
            "zero_events_needed_for_reference_ceiling_family_count": power[
                "zero_event_families_for_upper95_below_1pct"
            ],
            "zero_events_upper95_hypothetical_64_families": 1 - 0.05 ** (1 / len(feasible)),
        },
        "projected_offline_work": {
            "cells": cells,
            "cells_per_cap": len(data.tasks) * 5,
            "provider_calls": 0,
            "sequential_cell_compute_seconds_by_smoke_mean": smoke["cell_wall_ns_sum"]
            * cells
            / smoke["cells"]
            / 1e9,
            "raw_bytes_by_smoke_mean": ceil(smoke["raw_bytes"] / smoke["cells"] * cells),
            "sqlite_bytes_by_smoke_mean": ceil(smoke["sqlite_bytes"] / smoke["cells"] * cells),
            "planning_note": "cell compute only, excludes bootstrap, validation, SQLite and export overhead",
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-draft", action="store_true")
    args = parser.parse_args()
    spec_path = OUT / "scenarios.json"
    data, manifest, annotations, lineage, design = build(spec_path)
    smoke = planning_receipt()
    report = build_report(data, annotations, lineage, smoke)
    pack = review_packet(data, lineage)
    deliveries = {
        "held-out-draft.json": data.model_dump(mode="json"),
        "lineage.json": lineage,
        "gold-annotations.json": annotations,
        "estimation-protocol.json": design,
        "blind-review.json": pack,
        "validation.json": report,
        "development-planning.json": smoke,
    }
    for name, value in deliveries.items():
        path = OUT / name
        if args.write_draft:
            dump(path, value)
        else:
            require(load(path) == value, f"artifact drift: {name}")
    payload = manifest.model_dump(mode="json")
    payload.update(
        data=ref(OUT / "held-out-draft.json"),
        dataset_card=ref(OUT / "01_dataset_and_review.md"),
        lineage_review=ref(OUT / "lineage.json"),
    )
    benchmark = OUT / "benchmark-manifest.json"
    if args.write_draft:
        dump(benchmark, payload)
    require(load(benchmark) == payload, "benchmark manifest drift")
    audit_pin = {
        "state": report["seal"],
        "candidate_sha256": CANDIDATE,
        "entrypoints": {
            **{
                name: ref(OUT / name)
                for name in (
                    *deliveries,
                    "scenarios.json",
                    "benchmark-manifest.json",
                    "01_dataset_and_review.md",
                    "offline-candidate-v2.zip",
                    "offline-candidate-v2.json",
                    "candidate-offline-tests.xml",
                    "validator-tests.xml",
                )
            },
            **{p.name: ref(p) for p in sorted(Path(__file__).parent.glob("*.py"))},
        },
    }
    wrapper = {**audit_pin, "benchmark_sha256": digest(canonical(audit_pin))}
    if args.write_draft:
        dump(OUT / "integrity.json", wrapper)
    require(load(OUT / "integrity.json") == wrapper, "benchmark integrity drift")
    print(
        json.dumps({**report, "benchmark_sha256": wrapper["benchmark_sha256"]}, ensure_ascii=True)
    )


if __name__ == "__main__":
    main()
