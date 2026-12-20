import json
from copy import deepcopy

import pytest

from research.multi_business.scope.pilot_audit import pair, resume_or_create


def sample(*, success=0, complete=0, stale=0, scope_update=False):
    return {
        "reply": None,
        "failures": [{"category": "scope_update"}] if scope_update else [],
        "score": {
            "strict_success": success,
            "goals": {"stock": complete},
            "diagnostics": {"stale": stale, "wrong_entity": 0},
            "cost": dict.fromkeys(
                (
                    "logical_calls",
                    "adapter_attempts",
                    "model_calls",
                    "retries",
                    "tokens_in_reserved",
                    "tokens_out_reserved",
                ),
                0,
            ),
        },
    }


def test_partial_and_harm_and_scope_rescue_are_distinct():
    partial = pair(sample(stale=1), sample(complete=1))
    assert partial["outcome"] == "tie_fail"
    assert partial["target_failure_candidate"]
    assert partial["partial_improvement_without_strict"]
    clean = sample(success=1, complete=1)
    assert pair(clean, sample())["outcome"] == "S_harm"
    win = pair(sample(scope_update=True), clean)
    assert win["outcome"] == "S_win"
    assert win["scope_only_rescue_unverified"]
    assert not pair(sample(), clean)["scope_only_rescue_unverified"]


def test_checkpoint_reuses_pinned_report_and_rejects_tampering(tmp_path):
    output = tmp_path / "pilot.json"
    first, reused = resume_or_create(output)
    assert not reused and first["reference_strict"] == 12
    assert first["families"] == 6 and first["outcomes"] == {"tie_pass": 12}
    restored, reused = resume_or_create(output)
    assert first == restored and reused
    broken = deepcopy(json.loads(output.read_text("utf8")))
    broken["report"]["outcomes"]["tie_pass"] = 13
    output.write_text(json.dumps(broken), encoding="utf8")
    with pytest.raises(ValueError, match="checkpoint fingerprint"):
        resume_or_create(output)
