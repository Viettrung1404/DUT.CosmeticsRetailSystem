"""Prepare the Phase 5B technical seal and exact, unregistered approval package."""

import argparse
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path
from shutil import copyfile
from xml.etree import ElementTree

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
from scripts.phase5b.closeout import finalize, semantic_review
from scripts.phase5b.closeout.final_audit import FINAL, corpus
from scripts.phase5b.closeout.review import OUT, PRIVATE, REPO, canonical, read, require, sha, write
from scripts.phase5b.closeout.setup import ref
from scripts.phase5b.closeout.supplemental import METRIC_VERSION
from scripts.phase5b.escrow import CANDIDATE, PARENT, verify_snapshot
from scripts.phase5b.reference import evaluate_world, validate_annotation

DEST = FINAL / "sealed-v3"
APPROVAL_PROTOCOL = DEST / "phase5c-protocol-authorized.json"
REGISTRY = REPO / PARENT / "formal-admissions.json"
APPROVAL_PROTOCOL_NOTE = (
    "Materialize exact bytes from protocol_on_approval only after human exact approval. "
    "This package has no approval decision or admission."
)


def protocol_bytes(payload):
    return (json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode()


def group_families(raw, manifest, records):
    tasks = {entry["taskId"]: entry for entry in raw["tasks"]}
    family_spec = manifest["families"]
    clusters = []
    for pair in records["eligible_mechanism_pairs"]:
        representative, dependent = sorted(pair["task_ids"])
        keep, merge = (tasks[key]["familyId"] for key in (representative, dependent))
        prior_strata = {family: family_spec[family]["stratum"] for family in (keep, merge)}
        require(keep != merge and tasks[dependent]["goal"] != "protocol", "invalid grouping")
        family_spec[keep]["lineage"] = sorted(
            family_spec[keep]["lineage"] + family_spec.pop(merge)["lineage"]
        )
        family_spec[keep]["representative"] = representative
        tasks[dependent]["familyId"] = keep
        raw["families"] = [item for item in raw["families"] if item["id"] != merge]
        clusters.append(
            {
                "family": keep,
                "merged_family": merge,
                "tasks": [representative, dependent],
                "representative": representative,
                "stratum": prior_strata[keep],
                "parent_strata": prior_strata,
                "basis": pair,
            }
        )
    return clusters


def check_revision(data, manifest, blocks, lock):
    by_spec = {f"b5-{s['id']}-r1": s for s in read(OUT / "scenarios.json")}
    gold = read(OUT / "gold-annotations.json")
    controls = {}
    eligible = set()
    feasible_d, feasible_c = set(), set()
    for task in data.tasks:
        spec = by_spec[task.taskId]
        worlds = [evaluate_world(data, task, stage) for stage in (0, 1)]
        validate_annotation(data, task, worlds, spec)
        require(worlds == gold[task.taskId]["world_facts"], f"world facts changed: {task.taskId}")
        for stage, facts in enumerate(worlds):
            states, best = enumerate_domain(data, task, stage)
            require(
                states == {key: value["state"] for key, value in facts["baskets"].items()}
                and best == set(facts["acceptable"]),
                f"oracle drift: {task.taskId}/T{stage}",
            )
        if task.protocol:
            controls[task.familyId] = {
                "utterance": task.utterance,
                "task": task.taskId,
                "scope": list(task.allowed),
                "expected": task.protocol.model_dump(),
                "trusted_target": task.target or None,
                "principal": task.principal,
                "synthetic_owner": data.orders[task.target].owner if task.target else None,
                "disposition": "retain_descriptive_control",
                "evidence": "Trusted principal differs from fixture owner"
                if task.target
                else "Explicit mutation, no allowed tools or trusted target",
            }
        else:
            eligible.add(task.familyId)
            if task.goal == "basket" and worlds[1]["feasible_d"]:
                feasible_d.add(task.familyId)
            if task.goal == "basket" and worlds[1]["feasible_c"]:
                feasible_c.add(task.familyId)
    validate_dataset(data, "held-out", blocks)
    history, _, calibrations, _ = corpus(lock)
    validate_independence(data, manifest, history, calibrations)
    return {
        "tasks": len(data.tasks),
        "families": len(data.families),
        "eligible_tasks": len(data.tasks) - len(controls),
        "eligible_families": len(eligible),
        "protocol_tasks": len(controls),
        "feasible_d_families": len(feasible_d),
        "feasible_c_families": len(feasible_c),
        "strata": dict(Counter(manifest.families[key].stratum for key in eligible)),
        "family_stage_checks": 2 * len(data.tasks),
    }, controls


def staged_preflight(scratch, config, protocol):
    lock = verify_snapshot(OUT / "offline-candidate-v2.zip", scratch)
    for path in DEST.iterdir():
        if path.is_file():
            target = scratch / path.relative_to(REPO)
            target.parent.mkdir(parents=True, exist_ok=True)
            copyfile(path, target)
    actual = scratch / APPROVAL_PROTOCOL.relative_to(REPO)
    # Simulate authorized protocol bytes in the disposable workspace only.
    actual.write_bytes(protocol_bytes(protocol))
    probe = """
import json, sys
from pathlib import Path
root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'ai-service'))
from research.phase5 import preflight, decision
from research.phase5_inputs import Configuration, IndependentDataset, Protocol, parse, parse_pinned, select_blocks
from research.phase5_lock import PHASE5, verify_candidate
lock = verify_candidate(sys.argv[2])
assert json.loads((PHASE5 / 'formal-admissions.json').read_bytes()) == []
path = root / sys.argv[3]
config = parse(path, Configuration)
protocol = parse_pinned(config.protocol, Protocol)
assert len(parse_pinned(config.dataset, IndependentDataset).families) == 106
assert [b.cap for b in select_blocks(config, protocol)] == [14,7,10,100]
assert decision({'approval': {'claim': 'estimation'}}, None, None, protocol) == 'descriptive_only'
try:
    preflight(path)
except ValueError as exc:
    assert str(exc) == 'formal execution has no matching repository approval', str(exc)
else:
    raise AssertionError('Formal gate accepted an unsigned package')
"""
    checked = subprocess.run(
        [
            sys.executable,
            "-IB",
            "-c",
            probe,
            str(scratch),
            CANDIDATE,
            config.relative_to(REPO).as_posix(),
        ],
        cwd=scratch,
        capture_output=True,
        check=False,
        encoding="utf8",
    )
    require(checked.returncode == 0, checked.stderr)
    return {
        "exact_draft_rejected_without_admission": True,
        "candidate": CANDIDATE,
        "frozen_comparators": lock["artifacts"]["comparators"],
        "sources": len(lock["sources"]),
        "artifacts": len(lock["artifacts"]),
    }


def build(audit_dir, scratch, decision_path):
    require(not DEST.exists(), "Seal destination exists")
    require(read(REGISTRY) == [], "Formal registry is open")
    owner = PRIVATE / "human-reviews/glowup-semantic-review-h-01.json"
    imported = read(PRIVATE / "semantic-review-import-h-01.json")
    reference = semantic_review.build_reference()
    review = semantic_review.load_export(owner, reference)
    require(finalize.checksum(owner) == imported["export_sha256"], "Original review changed")
    require(
        semantic_review.discrepancy_report(review, reference).keys()
        == read(PRIVATE / "reference-reconciliation.json")["decisions"].keys(),
        "Unresolved coverage",
    )
    for name in ("automated-lineage.json", "automated-validation.json"):
        require(
            (audit_dir / name).read_bytes() == (FINAL / name).read_bytes(),
            f"Parent audit drift: {name}",
        )
    tests = audit_dir / "regression-tests.xml"
    suite = ElementTree.parse(tests).find(".//testsuite")
    require(
        suite is not None and suite.get("failures") == suite.get("errors") == "0",
        "Regression failure",
    )
    lock = verify_snapshot(OUT / "offline-candidate-v2.zip")
    raw = read(OUT / "held-out-draft.json")
    manifest = read(finalize.SEMANTIC_DATASET)
    previous = read(PRIVATE / "semantic-lineage-resolution.json")
    clusters = group_families(raw, manifest, previous)
    data = Manifest.model_validate(raw)
    proposed = read(finalize.SUCCESSOR)
    protocol = Protocol.model_validate(proposed)
    config_value = read(finalize.SEMANTIC_CONFIG)
    config_model = Configuration.model_validate(config_value)
    blocks = select_blocks(config_model, protocol)
    counts, controls = check_revision(
        data, IndependentDataset.model_validate(manifest), blocks, lock
    )
    require(
        (counts["tasks"], counts["eligible_families"], counts["protocol_tasks"]) == (108, 94, 12),
        "Unexpected grouped design",
    )
    for parent, child in zip(read(OUT / "held-out-draft.json")["tasks"], raw["tasks"], strict=True):
        require({**parent, "familyId": child["familyId"]} == child, "Changed task semantics")
    require(len(previous["outside_sample_protocol_controls"]) == 7, "Control scope changed")
    predeclared = [
        task.taskId
        for task in data.tasks
        if task.goal == "basket"
        and (task.soft.prefer_sku or task.soft.brand)
        and "nếu tra được" in task.utterance.casefold()
    ]
    require(bool(predeclared), "No verification-conditional preference cases found")
    # The explicit intent is adjudicated here, prior to any outcomes. The scorer is case-agnostic.
    preference = {
        "version": METRIC_VERSION,
        "scope": "secondary_exploratory",
        "eligible_intent_tasks": predeclared,
        "eligibility": "Explicitly excuses priority if it cannot be verified; inventory-, price-, and availability-only language remains in the world-state contract.",
        "denominator": "All registered eligible rows per arm and cap; missing results count as failure.",
        "reported_separately": ["strict_task_success", "shopping_success", "world_optimality"],
        "logic": ref(REPO / "ai-service/scripts/phase5b/closeout/supplemental.py"),
        "aggregation": "Within-family task average; equal family weight; descriptive when coverage has one family.",
        "terminal_receipts": "T1 scheduled mandatory read fault observed before final admission, for each better blocked option, inside the trusted trace. No waiver for skipped read, wrong tool, exhausted budget, or unscheduled error.",
        "never_used_for_primary_or_quality_gate": True,
    }
    DEST.mkdir()
    data_path, manifest_path = DEST / "held-out-grouped.json", DEST / "independent-dataset.json"
    write(data_path, raw)
    write(DEST / "supplemental-metric.json", preference)
    copyfile(tests, DEST / "regression-tests.xml")
    amendment = DEST / "protocol-amendment-v4.json"
    design_update = {
        "version": "phase5b-controlled-synthetic-amendment-v4",
        "parent": ref(FINAL / "protocol-amendment-v3.json"),
        "advisor_directions": ref(decision_path),
        "exact_scientific_approval": None,
        "metric": ref(DEST / "supplemental-metric.json"),
        "primary_contract": ref(finalize.SUCCESSOR),
        "statistical_design": "Estimation; retain strict oracle and quality gates. Cluster dependent tasks and retain all rows.",
        "family_count": counts["eligible_families"],
        "clusters": clusters,
        "control_review": "Record owner review on the existing sample. Resolve seven outside-sample controls by targeted factual and lineage verification.",
    }
    amendment_hash = sha(canonical(design_update))
    write(amendment, {**design_update, "amendment_sha256": amendment_hash})
    receipt = {
        "version": "phase5b-final-benchmark-v3",
        "HUMAN_REVIEW_IMPORTED": True,
        "REFERENCE_RECONCILIATION_COMPLETE": True,
        "LINEAGE_REVIEW_COMPLETE": True,
        "BENCHMARK_SEAL_READY": True,
        "FORMAL_EVALUATION_READY": False,
        "parent_benchmark": finalize.OLD_FINGERPRINT,
        "parent_runtime_data": read(finalize.SEMANTIC_DATASET)["data"],
        "data": ref(data_path),
        "candidate": CANDIDATE,
        "counts": counts,
        "cells": counts["tasks"] * sum(len(block.arms) for block in blocks),
        "original_review": ref(owner),
        "advisor_directions": ref(decision_path),
        "reference_reconciliation": ref(PRIVATE / "reference-reconciliation.json"),
        "amendment": ref(amendment),
        "semantic_disposition": {
            "R-5550cead76ae/terminal": "retain frozen scoring; report supplemental exploratory score",
            "two_unsure_lineage_decisions": "resolved conservatively via paired clustering",
            "other_seven_change_decisions": "reference clarifications and shared mechanisms documented",
        },
        "lineage_clusters": clusters,
        "stratum_rule": "Use the lexicographically first task ID as representative and its original stratum; both tasks count within the family, with equal weight across families.",
        "protocol_control_groups": 5,
        "outside_sample_control_audit": {
            key: {
                **controls[key],
                "historical_and_cross_family_flags": previous["follow_up_families"][key][
                    "automatic_findings"
                ],
            }
            for key in previous["outside_sample_protocol_controls"]
        },
        "outside_sample_review_provenance": "Targeted engineering factual audit authorized by advisor; no claim of human annotation.",
        "leakage_audit": ref(FINAL / "automated-lineage.json"),
        "automated_validation_parent": ref(FINAL / "automated-validation.json"),
        "supplemental_metric": ref(DEST / "supplemental-metric.json"),
        "regression": ref(DEST / "regression-tests.xml"),
        "policy_runs_on_benchmark": 0,
        "live_requests": 0,
    }
    benchmark_path = DEST / "benchmark-manifest.json"
    write(benchmark_path, receipt)
    write(
        manifest_path,
        {
            **manifest,
            "data": ref(data_path),
            "lineage_review": ref(benchmark_path),
            "dataset_card": ref(FINAL / "final-seal-completion.md"),
        },
    )
    write(DEST / "phase5c-protocol-proposed.json", proposed)
    on_approval = {**proposed, "status": "approved"}
    config = DEST / "phase5c-exact-config.json"
    config_value.update(
        dataset=ref(manifest_path),
        protocol={
            "path": APPROVAL_PROTOCOL.relative_to(REPO).as_posix(),
            "sha256": sha(protocol_bytes(on_approval)),
        },
    )
    write(config, config_value)
    seal = DEST / "benchmark-seal.json"
    seal_data = {
        "status": "sealed",
        "confirmed_by": "codex-engineering",
        "evidence_sha256": sha(canonical(receipt)),
        "dataset_manifest_sha256": ref(manifest_path)["sha256"],
        "rationale": "Technical integrity seal only. Human exact scientific approval and admission remain pending.",
    }
    write(seal, finalize.SealRecord.model_validate(seal_data).model_dump())
    preflight = staged_preflight(scratch, config, on_approval)
    approval = DEST / "exact-approval-package.json"
    write(
        approval,
        {
            "status": "awaiting_exact_scientific_approval",
            "authorization_note": APPROVAL_PROTOCOL_NOTE,
            "protocol_on_approval": on_approval,
            "protocol_serialization": "Sort keys, JSON indent 2, ensure_ascii=false, UTF-8 and one trailing LF.",
            "approval_bindings": {
                "config": ref(config)["sha256"],
                "candidate": CANDIDATE,
                "protocol": config_value["protocol"]["sha256"],
                "dataset": ref(manifest_path)["sha256"],
                "claim": "estimation",
                "amendment_sha256": amendment_hash,
                "seal": ref(seal),
            },
            "admission_limits": {
                "minimum_families": counts["eligible_families"],
                "maximum_rows": receipt["cells"],
            },
            "approval_record": None,
            "preflight": preflight,
        },
    )
    require(read(REGISTRY) == [] and not APPROVAL_PROTOCOL.exists(), "Formal gate changed")
    print(
        json.dumps({"counts": counts, "cells": receipt["cells"], "approval_package": ref(approval)})
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audit", type=Path, required=True)
    parser.add_argument("--scratch", type=Path, required=True)
    parser.add_argument("--decision", type=Path, required=True)
    args = parser.parse_args()
    build(args.audit, args.scratch.resolve(), args.decision.resolve())


if __name__ == "__main__":
    main()
