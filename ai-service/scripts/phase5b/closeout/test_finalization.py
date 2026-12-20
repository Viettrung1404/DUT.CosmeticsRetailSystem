"""Finalization safeguards using dedicated infrastructure records, never policy outcomes."""

import pytest

from research.dataset import load_manifest
from research.runner import DEFAULT
from scripts.phase5b.closeout import finalize, limited_review, test_closeout
from scripts.phase5b.closeout.annotations import Annotation
from scripts.phase5b.closeout.review import canonical, read, sha, write
from scripts.phase5b.reference import evaluate_world

synthetic_export = test_closeout.synthetic_export


def test_amendment_preserves_matrix_and_dataset():
    config = finalize.validate_drafts()
    assert [cap for _, cap in config.blocks] == [14, 7, 10, 100]
    amendment = read(finalize.AMENDMENT)
    assert amendment["review"]["cohens_kappa"] == "not_applicable"
    assert amendment["owner_route"] == "B" and amendment["scientific_approval"] is None
    assert read(finalize.ADMISSION)["admission_fields"]["approval_record"] is None
    assert finalize.matrix() == {
        "minimum_families": 96,
        "maximum_rows": 2160,
        "eligible_cells": 1920,
        "control_cells": 240,
        "cells_per_cap": 540,
    }
    audit = read(finalize.AUDIT)
    sampled = {f for f, row in audit["families"].items() if row["review_id"]}
    flagged = {f for f, row in audit["families"].items() if row["findings"]}
    assert len(sampled) == 27 and len(audit["families"]) == 108
    assert set(audit["human_follow_up_required"]) == sampled | flagged


def test_amendment_fingerprint_mismatch(tmp_path, monkeypatch):
    tampered = tmp_path / "amendment.json"
    write(tampered, read(finalize.AMENDMENT) | {"candidate_sha256": "0" * 64})
    monkeypatch.setattr(finalize, "AMENDMENT", tampered)
    with pytest.raises(ValueError, match="Amendment lineage or fingerprint mismatch"):
        finalize.validate_drafts()


def test_single_import_checks_declaration_fingerprint_and_completeness(
    monkeypatch, synthetic_export
):
    packet, export, _, save = synthetic_export
    monkeypatch.setattr(limited_review, "review", lambda: packet)
    valid = save("one", export)
    declaration = {
        "reviewer_id": export["annotator_id"],
        "relationship": ["project_owner"],
        "export_sha256": sha(valid.read_bytes()),
        "reviewed_without_gold_or_outcomes": True,
        "disclosure": "Dedicated infrastructure fixture only",
    }
    identity = save("declaration", declaration)
    with pytest.raises(ValueError, match="fingerprint"):
        limited_review.import_review(
            save("wrong-hash", export | {"review_sha256": "1" * 64}), identity
        )
    with pytest.raises(ValueError, match="incomplete"):
        limited_review.import_review(save("empty", export | {"records": []}), identity)
    with pytest.raises(ValueError, match="does not bind"):
        limited_review.import_review(
            valid, save("other-declaration", declaration | {"reviewer_id": "OTHER"})
        )

    # A parsed import passes identity and reaches comparison. No held-out data in this test.
    monkeypatch.setattr(
        limited_review,
        "read",
        lambda path: (
            declaration
            if path == identity
            else {
                "review_sha256": packet["review_sha256"],
                "benchmark_sha256": "2" * 64,
                "review_to_source": {},
            }
        ),
    )
    monkeypatch.setattr(limited_review.Manifest, "model_validate", lambda data: None)
    monkeypatch.setattr(limited_review, "compare", lambda records, *_: {"rows": len(records)})
    assert limited_review.import_review(valid, identity)["rows"] == 1


def test_comparison_reports_material_disagreement_on_development(synthetic_export):
    _, _, row, _ = synthetic_export
    data = load_manifest(DEFAULT)
    original = next(t for t in data.tasks if t.goal == "clarify")
    task = original.model_copy(update={"answer_gold": "role"})
    data = data.model_copy(update={"tasks": [task]})
    sample = Annotation.model_validate(row)
    rid = sample.review_id
    facts = evaluate_world(data, task, 1)
    report = limited_review.compare(
        [sample],
        {rid: {"entities": {}, "baskets": {}, "task_id": task.taskId}},
        data,
        {
            task.taskId: {
                "world_facts": [facts, facts],
                "author_rationale": "Fixture",
                "terminal_evidence": [],
                "authorization_and_privacy": None,
                "certificate_scope": None,
            }
        },
        {rid: {"task": {"utterance": task.utterance}}},
    )
    discrepancy = report["discrepancies"][f"{rid}/missing_slots"]
    assert discrepancy["human_finding"] == ["budget"]
    assert discrepancy["reference_annotation"] == ["role"]
    assert report["descriptive_human_to_reference"]["expected_terminal"]["raw_agreement"] == 1
    assert report["cohens_kappa"] == "not_applicable"


def test_reconciliation_rejects_open_or_missing_decisions():
    report = {"case_facts": {"review-1": {}}, "discrepancies": {"review-1/missing_slots": {}}}
    record = limited_review.Reconciliation.model_validate(
        {
            "report_sha256": sha(canonical(report)),
            "responsible_id": "TEST-ONLY",
            "case_checks": {"review-1": "Dedicated fixture"},
            "decisions": {},
        }
    )
    with pytest.raises(ValueError, match="missing discrepancy"):
        limited_review.verify_reconciliation(report, record)
    decision = limited_review.Resolution(
        classification="unresolved_semantic_disagreement",
        disposition="unresolved",
        evidence="Test",
        rationale="Test",
    )
    record.decisions["review-1/missing_slots"] = decision
    with pytest.raises(ValueError, match="Unresolved discrepancy"):
        limited_review.verify_reconciliation(report, record)
    record.decisions["review-1/missing_slots"] = decision.model_copy(
        update={"classification": "annotation_error", "disposition": "retain_reference"}
    )
    limited_review.verify_reconciliation(report, record)


def test_human_lineage_requires_all_sampled_and_flagged_families():
    audit = {"human_follow_up_required": ["sampled", "flagged"]}
    decision = limited_review.LineageDecision(
        known_provenance="Test",
        paraphrase_or_duplicate="Test",
        structural_overlap="Test",
        semantic_intent="Test",
        evidence="Test",
        disposition="accepted",
    )
    record = limited_review.HumanLineage(
        automated_lineage_sha256="1" * 64,
        reviewer_id="TEST-ONLY",
        family_decisions={"sampled": decision},
    )
    with pytest.raises(ValueError, match="missing sampled or flagged"):
        limited_review.verify_lineage(audit, record, "1" * 64)
    record.family_decisions["flagged"] = decision.model_copy(update={"disposition": "unresolved"})
    with pytest.raises(ValueError, match="Unresolved lineage"):
        limited_review.verify_lineage(audit, record, "1" * 64)
    record.family_decisions["flagged"] = decision
    limited_review.verify_lineage(audit, record, "1" * 64)


def test_formal_preflight_rejects_missing_approval_and_bad_hash(tmp_path):
    with pytest.raises(ValueError, match="HUMAN_REVIEW_PENDING"):
        finalize.evidence()
    with pytest.raises(ValueError, match="SCIENTIFIC_APPROVAL_PENDING"):
        finalize.check_approval(finalize.FORMAL, None, {})
    receipt = finalize.isolated(tmp_path / "snapshot")
    assert (
        receipt["proposed"]
        == receipt["missing_exact_approval"]
        == receipt["mismatched_protocol_hash"]
        == "rejected"
    )
    assert receipt["estimation_mode"] == "descriptive_only"
