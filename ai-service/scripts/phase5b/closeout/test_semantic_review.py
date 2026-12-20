"""Regression coverage for assisted reference projection and human record safeguards."""

import pytest

from scripts.phase5b.closeout import finalize
from scripts.phase5b.closeout.annotations import review
from scripts.phase5b.closeout.review import write
from scripts.phase5b.closeout.semantic_review import (
    DATA,
    FORM_FIELDS,
    build_reference,
    bundle_bytes,
    discrepancy_report,
    load_export,
    verify_resolutions,
)


def test_assisted_view_preserves_order_scope_and_frozen_design():
    packet = review()
    reference = build_reference()
    amended = finalize.validate_assisted(reference)
    assert amended["human_review"]["blind_human_annotation"] is False
    assert amended["scientific_approval"] is None
    assert reference["review_order"] == [item["review_id"] for item in packet["records"]]
    assert len(reference["review_order"]) == 27 and reference["selection_seed"] == 52026
    assert DATA.read_bytes() == bundle_bytes(reference)
    for item in packet["records"]:
        for stage in reference["records"][item["review_id"]]["stages"]:
            assert set(stage["baskets"]) == set(item["task"]["domain"])
            assert set(stage["feasible_d"]) & set(item["task"]["candidates"]) == set(
                stage["feasible_c"]
            )
            assert set(stage["optimal_c"]) <= set(stage["feasible_c"])


def test_assisted_import_and_reconciliation_use_original_hash_and_require_reasons(tmp_path):
    # Isolated infrastructure row, unrelated to benchmark families.
    review_id = "R-test"
    reference = {
        "review_sha256": "1" * 64,
        "reference_sha256": "2" * 64,
        "review_order": [review_id],
        "records": {review_id: {"goal": "clarify"}},
    }
    row = {key: {"decision": "agree", "note": None} for key in FORM_FIELDS}
    row["intent"] = {"decision": "unsure", "note": "Fixture note"}
    payload = {
        "schema_version": "phase5b-semantic-review-v1",
        "reference_visible": True,
        "review_sha256": "1" * 64,
        "reference_sha256": "2" * 64,
        "reviewer_id": "TEST-REVIEW",
        "relationship": "team_member",
        "disclosure": None,
        "records": {review_id: row},
    }
    bad_reference = tmp_path / "wrong-reference.json"
    write(bad_reference, {**payload, "reference_sha256": "3" * 64})
    with pytest.raises(ValueError, match="fingerprint"):
        load_export(bad_reference, reference)
    no_reason = tmp_path / "missing-reason.json"
    write(
        no_reason,
        {
            **payload,
            "records": {review_id: {**row, "intent": {"decision": "unsure", "note": None}}},
        },
    )
    with pytest.raises(ValueError, match="Missing reason"):
        load_export(no_reason, reference)
    incomplete = tmp_path / "missing-case.json"
    write(incomplete, {**payload, "records": {}})
    with pytest.raises(ValueError, match="selected cases"):
        load_export(incomplete, reference)
    saved = tmp_path / "valid.json"
    write(saved, payload)
    issues = discrepancy_report(load_export(saved, reference), reference)
    assert set(issues) == {f"{review_id}/intent"}
    reconciliation = {
        "schema_version": "phase5b-semantic-reconciliation-v1",
        "export_sha256": finalize.checksum(saved),
        "responsible_id": "TEST-COORD",
        "decisions": {},
    }
    empty = tmp_path / "unanswered.json"
    write(empty, reconciliation)
    with pytest.raises(ValueError, match="Missing or unknown"):
        verify_resolutions(empty, saved, issues)
    decision = {
        "classification": "ambiguous_utterance",
        "disposition": "unresolved",
        "evidence": "Fixture",
        "rationale": "Fixture",
    }
    reconciliation["decisions"] = {f"{review_id}/intent": decision}
    pending = tmp_path / "pending.json"
    write(pending, reconciliation)
    with pytest.raises(ValueError, match="Unresolved"):
        verify_resolutions(pending, saved, issues)
    decision["disposition"] = "retain_reference"
    final = tmp_path / "resolved.json"
    write(final, reconciliation)
    verify_resolutions(final, saved, issues)
    changed = tmp_path / "changed-bytes.json"
    changed.write_bytes(saved.read_bytes() + b"\n")
    with pytest.raises(ValueError, match="fingerprint"):
        verify_resolutions(final, changed, issues)
