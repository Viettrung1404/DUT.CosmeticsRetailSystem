"""Prepare amendment inputs or check review/seal evidence without dispatch or registration."""

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Literal

from research.phase5_inputs import (
    Admission,
    Configuration,
    IndependentDataset,
    Protocol,
    Ref,
    pinned,
    select_blocks,
)
from scripts.phase5b.closeout import semantic_review
from scripts.phase5b.closeout.final_audit import FINAL
from scripts.phase5b.closeout.limited_review import (
    Closed,
    Hash,
    HumanLineage,
    Note,
    Reconciliation,
    Reviewer,
    checksum,
    import_review,
    verify_lineage,
    verify_reconciliation,
)
from scripts.phase5b.closeout.review import (
    OLD_FINGERPRINT,
    OUT,
    REPO,
    canonical,
    check_integrity,
    read,
    require,
    sha,
    write,
)
from scripts.phase5b.closeout.setup import CAPS, CONFIG, PROTOCOL, prepare, ref
from scripts.phase5b.escrow import CANDIDATE, PARENT

AMENDMENT = FINAL / "protocol-amendment.json"
AUDIT = FINAL / "automated-lineage.json"
VALIDATION = FINAL / "automated-validation.json"
PENDING_LINEAGE = FINAL / "limited-lineage-pending.json"
DATASET = FINAL / "benchmark-manifest-draft.json"
SUCCESSOR = FINAL / "phase5c-protocol-proposed.json"
FORMAL = FINAL / "phase5c-formal-config-draft.json"
SEAL = FINAL / "benchmark-seal-draft.json"
ADMISSION = FINAL / "formal-admission-draft.json"
PACKET_HASH = "2a59441e4f3a15f084145cbe968c90f7ae8b9fea1c19d709e3721f627c0a5db9"
SEMANTIC_DATASET = FINAL / "benchmark-manifest-draft-v2.json"
SEMANTIC_CONFIG = FINAL / "phase5c-formal-config-draft-v2.json"
SEMANTIC_CARD = FINAL / "dataset-card-v2.md"
SEMANTIC_SEAL = FINAL / "benchmark-seal-draft-v2.json"
SEMANTIC_ADMISSION = FINAL / "formal-admission-draft-v2.json"


class SealRecord(Closed):
    status: Literal["sealed"]
    confirmed_by: Reviewer
    evidence_sha256: Hash
    dataset_manifest_sha256: Hash
    rationale: Note


class ApprovalRecord(Closed):
    decision: Literal["approved"]
    approved_by: Reviewer
    decision_date: Note
    rationale: Note
    config: Hash
    candidate: Hash
    protocol: Hash
    dataset: Hash
    claim: Literal["estimation"]
    amendment_sha256: Hash
    seal: Ref


def amendment_body():
    return {
        "version": "phase5b-controlled-synthetic-amendment-v1",
        "recorded_on": "2026-12-02",
        "state": "proposed_for_scientific_approval",
        "owner_route": "B",
        "evaluation_method": "Controlled Synthetic Benchmark with Independent Reference Validation and Limited Human Review",
        "parent_protocol": ref(REPO / PARENT / "protocol.json"),
        "parent_estimation_design": ref(OUT / "estimation-protocol.json"),
        "parent_executable_protocol": ref(PROTOCOL),
        "technical_runner_version": "phase5-rq4-v1",
        "candidate_sha256": CANDIDATE,
        "benchmark_parent_sha256": OLD_FINGERPRINT,
        "review_packet_sha256": PACKET_HASH,
        "review": {
            "human_reviewers": 1,
            "seed": 52026,
            "cases": 27,
            "per_eligible_stratum": 4,
            "protocol_controls": 3,
            "first_pass": "Independent of gold and policy outputs; hash the original export before reconciliation.",
            "lineage": "Automated checks on all 108 families plus human review on all sampled and flagged families.",
            "reconciliation": "Document evidence, classification, responsibility and disposition for every discrepancy and check all sampled cases.",
            "inter_rater_reliability": "not_applicable",
            "cohens_kappa": "not_applicable",
        },
        "rationale": "Project resource constraints and explicit ground truth over controlled finite synthetic worlds support exhaustive independent reference validation and a scoped human review of semantics and gold.",
        "interpretation": "Estimation on this synthetic cohort and its declared finite D/C only. Limited review and potential owner/author bias remain; no estimate of inter-rater reliability, no real-world population generalization, no joint superiority or non-inferiority claim.",
        "unchanged_design": read(OUT / "estimation-protocol.json"),
        "unchanged_candidate_contract": [
            "AEACV",
            "three-valued logic",
            "operational H",
            "research E-adaptive",
            "frozen H/F/M1",
            "A",
            "E-static",
            "TTL and invalidation",
            "feature schema",
            "solver and repair",
            "final verification",
            "oracle",
            "cost model",
        ],
        "scientific_approval": None,
        "policy_runs_on_benchmark": 0,
        "live_requests": 0,
    }


def matrix():
    audit = read(VALIDATION)
    counts = audit["counts"]
    require(
        (audit["tasks"], counts["families"], counts["eligible"], counts["controls"])
        == (108, 108, 96, 12),
        "Registered cohort changed",
    )
    verification = [b for b in read(PROTOCOL)["blocks"] if b["kind"] == "verification"]
    require(
        tuple(b["cap"] for b in verification) == CAPS
        and all(len(b["arms"]) == 5 for b in verification),
        "Verification matrix drift",
    )
    per_task = sum(len(b["arms"]) for b in verification)
    return {
        "minimum_families": counts["eligible"],
        "maximum_rows": audit["tasks"] * per_task,
        "eligible_cells": counts["eligible"] * per_task,
        "control_cells": counts["controls"] * per_task,
        "cells_per_cap": audit["tasks"] * len(verification[0]["arms"]),
    }


def validate_drafts():
    check_integrity()
    body = amendment_body()
    require(
        read(AMENDMENT) == {**body, "amendment_sha256": sha(canonical(body))},
        "Amendment lineage or fingerprint mismatch",
    )
    protocol = Protocol.model_validate(read(SUCCESSOR))
    require(
        protocol.status == "proposed" and read(SUCCESSOR) == read(PROTOCOL),
        "Frozen experimental design changed",
    )
    config = Configuration.model_validate(read(FORMAL))
    require(
        config.mode == "formal"
        and config.candidate == CANDIDATE
        and config.protocol.model_dump() == ref(SUCCESSOR)
        and config.dataset is not None
        and config.dataset.model_dump() == ref(DATASET)
        and tuple(block.cap for block in select_blocks(config, protocol)) == CAPS,
        "Formal draft configuration or hash mismatch",
    )
    dataset = IndependentDataset.model_validate(read(DATASET))
    parent = read(OUT / "benchmark-manifest.json")
    audit = read(AUDIT)
    require(
        dataset.families.keys() == parent["families"].keys()
        and dataset.model_dump(mode="json")["families"] == parent["families"]
        and dataset.data.model_dump() == parent["data"]
        and dataset.dataset_card.model_dump() == ref(FINAL / "dataset-card.md")
        and dataset.lineage_review.model_dump() == ref(PENDING_LINEAGE),
        "Draft dataset content or review reference changed",
    )
    require(
        read(PENDING_LINEAGE)
        == {
            "version": "phase5b-limited-lineage-v1",
            "status": "human_review_pending",
            "automated_audit": ref(AUDIT),
            "human_review": None,
            "required_families": len(audit["human_follow_up_required"]),
        }
        and audit["benchmark_sha256"] == OLD_FINGERPRINT
        and audit["review_packet_sha256"] == PACKET_HASH,
        "Automated lineage scope or fingerprint mismatch",
    )
    require(
        read(REPO / PARENT / "formal-admissions.json") == [],
        "Repository admission registry is open",
    )
    return config


def prepare_drafts():
    check_integrity()
    lineage = read(AUDIT)
    validation = read(VALIDATION)
    require(
        lineage["benchmark_sha256"] == validation["benchmark_source_sha256"] == OLD_FINGERPRINT
        and lineage["review_packet_sha256"] == validation["review"]["sha256"] == PACKET_HASH,
        "Audit does not match the pinned sample or benchmark",
    )
    body = amendment_body()
    write(AMENDMENT, {**body, "amendment_sha256": sha(canonical(body))})
    # Frozen protocol schema cannot hold lineage metadata. The dedicated successor has
    # identical scientific content and a separate byte hash and path.
    SUCCESSOR.write_bytes(
        (Protocol.model_validate(read(PROTOCOL)).model_dump_json(indent=2) + "\n").encode()
    )
    write(
        PENDING_LINEAGE,
        {
            "version": "phase5b-limited-lineage-v1",
            "status": "human_review_pending",
            "automated_audit": ref(AUDIT),
            "human_review": None,
            "required_families": len(lineage["human_follow_up_required"]),
        },
    )
    write(
        DATASET,
        {
            **read(OUT / "benchmark-manifest.json"),
            "dataset_card": ref(FINAL / "dataset-card.md"),
            "lineage_review": ref(PENDING_LINEAGE),
        },
    )
    write(FORMAL, {**read(CONFIG), "protocol": ref(SUCCESSOR), "dataset": ref(DATASET)})
    validate_drafts()
    write(
        SEAL,
        {
            "version": "phase5b-benchmark-seal-v1",
            "status": "draft_pending_human_review",
            "parent_benchmark_sha256": OLD_FINGERPRINT,
            "runtime_data": read(DATASET)["data"],
            "draft_benchmark_manifest": ref(DATASET),
            "sealed_benchmark_manifest": None,
            "review_packet_sha256": PACKET_HASH,
            "human_review_export_sha256": None,
            "reference_reconciliation_sha256": None,
            "automated_lineage_audit": ref(AUDIT),
            "human_lineage_review_sha256": None,
            "protocol_amendment": ref(AMENDMENT),
            "candidate_sha256": CANDIDATE,
            "seal_confirmation": None,
        },
    )
    counts = matrix()
    fields = {
        "config": checksum(FORMAL),
        "candidate": CANDIDATE,
        "protocol": checksum(SUCCESSOR),
        "dataset": checksum(DATASET),
        "approval_record": None,
        "minimum_families": counts["minimum_families"],
        "maximum_rows": counts["maximum_rows"],
        "claim": "estimation",
    }
    require(set(fields) == Admission.model_fields.keys(), "Frozen Admission schema changed")
    write(
        ADMISSION,
        {
            "status": "draft_not_registrable",
            "admission_fields": fields,
            "matrix": counts,
            "pending": "Rebind config/protocol/dataset after actual review, seal and exact scientific approval. Approval reference must be a real pinned document.",
        },
    )


def assisted_amendment(reference):
    return {
        "version": "phase5b-controlled-synthetic-amendment-v2",
        "state": "proposed_for_scientific_approval",
        "recorded_on": "2026-12-02",
        "parent_amendment": ref(AMENDMENT),
        "parent_amendment_sha256": read(AMENDMENT)["amendment_sha256"],
        "technical_protocol": ref(SUCCESSOR),
        "method": "Reference-assisted Semantic Review",
        "candidate_sha256": CANDIDATE,
        "benchmark_sha256": OLD_FINGERPRINT,
        "review_packet_sha256": PACKET_HASH,
        "reference_sha256": reference["reference_sha256"],
        "scope": {
            "cases": 27,
            "selection_seed": 52026,
            "per_eligible_stratum": 4,
            "protocol_controls": 3,
        },
        "human_review": {
            "reviewers": 1,
            "focus": list(semantic_review.FORM_FIELDS),
            "reference_visible": True,
            "blind_human_annotation": False,
            "reviewer_relationship_disclosed": True,
            "independence_limit": "Showing the expected interpretation can anchor judgments. A project owner, author or team member may share the assumptions under review.",
            "inter_rater_reliability": "not_applicable",
            "cohens_kappa": "not_applicable",
        },
        "validation": {
            "arithmetic_predicates_and_witnesses": "Independent reference checker; no manual recomputation.",
            "lineage": "Automated screening for all 108; case-level human judgments for the original 27 plus separate follow-up on flagged families outside the sample.",
            "reconciliation": "Separate human record tied to the export bytes. Missing decisions, unresolved disagreement and required revision block sealing.",
        },
        "research_design": "Unchanged from parent, including all estimation settings, thresholds, comparators, oracle and benchmark data.",
        "scientific_approval": None,
        "policy_runs_on_benchmark": 0,
        "live_requests": 0,
    }


def validate_assisted(reference):
    body = assisted_amendment(reference)
    revision = read(semantic_review.ASSISTED_AMENDMENT)
    require(
        revision == {**body, "amendment_sha256": sha(canonical(body))},
        "Assisted amendment fingerprint mismatch",
    )
    require(
        semantic_review.DATA.read_bytes() == semantic_review.bundle_bytes(reference),
        "Reference view fingerprint mismatch",
    )
    expected_dataset = {**read(DATASET), "dataset_card": ref(SEMANTIC_CARD)}
    prepared = read(SEMANTIC_DATASET)
    require(prepared == expected_dataset, "Assisted dataset manifest fingerprint mismatch")
    IndependentDataset.model_validate(prepared)
    prepared_config = read(SEMANTIC_CONFIG)
    require(
        prepared_config == {**read(FORMAL), "dataset": ref(SEMANTIC_DATASET)},
        "Assisted configuration fingerprint mismatch",
    )
    return revision


def prepare_assisted():
    validate_drafts()
    reference = semantic_review.build_reference()
    require(
        semantic_review.DATA.read_bytes() == semantic_review.bundle_bytes(reference),
        "Build the reference view first",
    )
    body = assisted_amendment(reference)
    write(semantic_review.ASSISTED_AMENDMENT, {**body, "amendment_sha256": sha(canonical(body))})
    write(SEMANTIC_DATASET, {**read(DATASET), "dataset_card": ref(SEMANTIC_CARD)})
    write(SEMANTIC_CONFIG, {**read(FORMAL), "dataset": ref(SEMANTIC_DATASET)})
    validate_assisted(reference)
    write(
        SEMANTIC_SEAL,
        {
            **read(SEAL),
            "version": "phase5b-benchmark-seal-v2",
            "review_mode": "reference_assisted",
            "draft_benchmark_manifest": ref(SEMANTIC_DATASET),
            "protocol_amendment": ref(semantic_review.ASSISTED_AMENDMENT),
            "reference_sha256": reference["reference_sha256"],
        },
    )
    opening = read(ADMISSION)
    opening["admission_fields"].update(
        config=checksum(SEMANTIC_CONFIG), dataset=checksum(SEMANTIC_DATASET)
    )
    write(SEMANTIC_ADMISSION, opening)


def evidence(
    export=None,
    declaration=None,
    reconciliation=None,
    lineage_review=None,
    *,
    mode="reference-assisted",
):
    validate_drafts()
    require(export is not None, "HUMAN_REVIEW_PENDING: original export required")
    audit = read(AUDIT)
    if mode == "reference-assisted":
        reference = semantic_review.build_reference()
        amendment = validate_assisted(reference)
        review_export = semantic_review.load_export(export, reference)
        report = semantic_review.discrepancy_report(review_export, reference)
        review_details = {
            "review_mode": mode,
            "reference_sha256": reference["reference_sha256"],
            "reviewer_id": review_export.reviewer_id,
            "relationship": review_export.relationship,
            "disclosure": review_export.disclosure,
        }
        audit = {
            **audit,
            "human_follow_up_required": [
                key
                for key in audit["human_follow_up_required"]
                if not audit["families"][key]["review_id"]
            ],
        }
    else:
        require(
            mode == "blind-historical" and declaration is not None,
            "Historical blind workflow requires a declaration",
        )
        amendment = read(AMENDMENT)
        report = import_review(export, declaration)
        review_details = {"review_mode": mode, "declaration_sha256": checksum(declaration)}
    require(
        reconciliation is not None,
        "REFERENCE_RECONCILIATION_PENDING: responsible review record required",
    )
    if mode == "reference-assisted":
        semantic_review.verify_resolutions(reconciliation, export, report)
    else:
        verify_reconciliation(report, Reconciliation.model_validate(read(reconciliation)))
    require(
        lineage_review is not None, "HUMAN_LINEAGE_PENDING: review sampled and flagged families"
    )
    verify_lineage(audit, HumanLineage.model_validate(read(lineage_review)), checksum(AUDIT))
    return {
        "version": "phase5b-limited-review-evidence-v1",
        "state": "records_validated_awaiting_human_seal",
        "benchmark_sha256": OLD_FINGERPRINT,
        "candidate": CANDIDATE,
        "review_packet_sha256": PACKET_HASH,
        "amendment_sha256": amendment["amendment_sha256"],
        "runtime_data": read(DATASET)["data"],
        "human_review_export_sha256": checksum(export),
        **review_details,
        "reference_comparison_sha256": sha(canonical(report)),
        "reconciliation_sha256": checksum(reconciliation),
        "automated_lineage_sha256": checksum(AUDIT),
        "human_lineage_sha256": checksum(lineage_review),
    }


def check_approval(config_path, approval_path, evidence_receipt):
    require(
        approval_path is not None,
        "SCIENTIFIC_APPROVAL_PENDING: real exact approval record required",
    )
    require(
        evidence_receipt.get("review_mode") == "reference-assisted",
        "Current amendment requires assisted-review evidence",
    )
    require(
        config_path.is_relative_to(REPO) and approval_path.is_relative_to(REPO),
        "Approval and configuration must be repository references",
    )
    raw = read(config_path)
    config = Configuration.model_validate(raw)
    protocol_path = pinned(config.protocol)
    protocol = Protocol.model_validate(read(protocol_path))
    require(
        protocol.status == "approved"
        and read(protocol_path) == {**read(SUCCESSOR), "status": "approved"},
        "Protocol requires exact approved successor",
    )
    selected = select_blocks(config, protocol)
    require(
        config.mode == "formal"
        and config.candidate == CANDIDATE
        and tuple(b.cap for b in selected) == CAPS
        and config.dataset is not None,
        "Wrong approved formal configuration",
    )
    manifest = IndependentDataset.model_validate(read(pinned(config.dataset)))
    draft = IndependentDataset.model_validate(read(SEMANTIC_DATASET))
    pinned(manifest.data)
    pinned(manifest.dataset_card)
    require(
        manifest.data == draft.data
        and manifest.dataset_card == draft.dataset_card
        and manifest.families == draft.families,
        "Approved runtime dataset or families mismatch",
    )
    require(
        read(pinned(manifest.lineage_review)) == evidence_receipt,
        "Approved dataset must pin the validated limited review evidence",
    )
    approval = ApprovalRecord.model_validate(read(approval_path))
    seal = SealRecord.model_validate(read(pinned(approval.seal)))
    require(
        seal.evidence_sha256 == sha(canonical(evidence_receipt))
        and seal.dataset_manifest_sha256 == config.dataset.sha256,
        "Seal evidence or dataset fingerprint mismatch",
    )
    identity = {
        "config": checksum(config_path),
        "candidate": CANDIDATE,
        "protocol": config.protocol.sha256,
        "dataset": config.dataset.sha256,
        "claim": "estimation",
    }
    require(
        all(getattr(approval, key) == value for key, value in identity.items())
        and approval.amendment_sha256 == evidence_receipt["amendment_sha256"],
        "Exact approval fingerprint mismatch",
    )
    counts = matrix()
    return Admission.model_validate(
        {
            **identity,
            "approval_record": ref(approval_path),
            "minimum_families": counts["minimum_families"],
            "maximum_rows": counts["maximum_rows"],
        }
    )


ISOLATED = """
import json, sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from unittest.mock import patch
root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'ai-service'))
from research.phase5 import decision, preflight
from research.phase5_inputs import Configuration, IndependentDataset, Protocol, parse, parse_pinned, select_blocks
from research.phase5_lock import PHASE5, verify_candidate
verify_candidate(sys.argv[2])
assert json.loads((PHASE5 / 'formal-admissions.json').read_bytes()) == []
path = root / sys.argv[3]
config = parse(path, Configuration)
protocol = parse_pinned(config.protocol, Protocol)
dataset = parse_pinned(config.dataset, IndependentDataset)
assert len(dataset.families) == 108 and protocol.status == 'proposed'
assert [b.cap for b in select_blocks(config, protocol)] == [14, 7, 10, 100]
assert decision({'approval': {'claim': 'estimation'}}, None, None, protocol) == 'descriptive_only'
def rejected(filename, error):
    try:
        preflight(filename)
    except ValueError as exc:
        assert str(exc).startswith(error), str(exc)
    else:
        raise AssertionError('Input reached formal preflight acceptance')
rejected(path, 'formal mode requires an approved protocol')
# Exercise the approval branch in memory; the actual protocol and registry remain unchanged.
def approved_in_memory(ref, schema):
    assert schema is Protocol, 'Dataset must not be read before admission'
    return parse_pinned(ref, schema).model_copy(update={'status': 'approved'})
with patch('research.phase5.parse_pinned', side_effect=approved_in_memory):
    rejected(path, 'formal execution has no matching repository approval')
bad = config.model_dump(mode='json')
bad['protocol']['sha256'] = '0' * 64
with NamedTemporaryFile(dir=root, suffix='.json', delete_on_close=False) as stream:
    stream.write(json.dumps(bad).encode())
    stream.close()
    rejected(Path(stream.name), 'artifact hash mismatch:')
print(json.dumps({'proposed': 'rejected', 'missing_exact_approval': 'rejected', 'mismatched_protocol_hash': 'rejected', 'estimation_mode': 'descriptive_only'}))
"""


def isolated(scratch, *, mode="reference-assisted"):
    config = validate_drafts()
    scratch = scratch.resolve()
    original = prepare(scratch)
    sources = [
        FORMAL,
        SUCCESSOR,
        DATASET,
        PENDING_LINEAGE,
        FINAL / "dataset-card.md",
        AMENDMENT,
        AUDIT,
    ]
    configuration = FORMAL
    if mode == "reference-assisted":
        validate_assisted(semantic_review.build_reference())
        sources += [
            SEMANTIC_CONFIG,
            SEMANTIC_DATASET,
            SEMANTIC_CARD,
            semantic_review.ASSISTED_AMENDMENT,
        ]
        configuration = SEMANTIC_CONFIG
    for path in sources:
        dest = scratch / path.relative_to(REPO)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open("xb") as stream:
            stream.write(path.read_bytes())
    checked = subprocess.run(
        [
            sys.executable,
            "-IB",
            "-c",
            ISOLATED,
            str(scratch),
            config.candidate,
            configuration.relative_to(REPO).as_posix(),
        ],
        cwd=scratch,
        capture_output=True,
        check=False,
        encoding="utf-8",
    )
    require(checked.returncode == 0, "Amendment preflight failed: " + checked.stderr.strip())
    return {
        "historical_setup": original,
        "staged": [ref(p) for p in sources],
        **json.loads(checked.stdout),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("prepare-drafts")
    commands.add_parser("prepare-assisted")
    stage = commands.add_parser("preflight")
    stage.add_argument("--scratch", type=Path, required=True)
    stage.add_argument("--output", type=Path, required=True)
    stage.add_argument(
        "--review-mode",
        choices=("reference-assisted", "blind-historical"),
        default="reference-assisted",
    )
    for action in ("check-review", "check-admission"):
        command = commands.add_parser(action)
        command.add_argument("--export", type=Path)
        command.add_argument("--declaration", type=Path)
        command.add_argument("--reconciliation", type=Path)
        command.add_argument("--lineage-review", type=Path)
        command.add_argument("--output", type=Path, required=True)
        command.add_argument(
            "--review-mode",
            choices=("reference-assisted", "blind-historical"),
            default="reference-assisted",
        )
        if action == "check-admission":
            command.add_argument("--configuration", type=Path, required=True)
            command.add_argument("--approval", type=Path)
    args = parser.parse_args()
    if args.action == "prepare-drafts":
        prepare_drafts()
    elif args.action == "prepare-assisted":
        prepare_assisted()
    elif args.action == "preflight":
        write(args.output, isolated(args.scratch, mode=args.review_mode))
    else:
        report = evidence(
            args.export,
            args.declaration,
            args.reconciliation,
            args.lineage_review,
            mode=args.review_mode,
        )
        if args.action == "check-admission":
            admission = check_approval(
                args.configuration.resolve(),
                args.approval.resolve() if args.approval else None,
                report,
            )
            report = {
                "status": "checked_unregistered",
                "admission": admission.model_dump(mode="json"),
            }
        write(args.output, report)


if __name__ == "__main__":
    main()
