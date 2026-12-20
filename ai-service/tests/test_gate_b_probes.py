import json

import pytest

from app import llm_gateway
from research.gate_b_probes import capability, evaluate_content, filtered_reply, plan, requests
from research.llm_baselines import Action


def captured(content, finish="stop"):
    return filtered_reply(
        200,
        {
            "choices": [
                {
                    "message": {"content": json.dumps(content), "reasoning": "exclude this"},
                    "finish_reason": finish,
                }
            ]
        },
    )


@pytest.mark.parametrize("block", ["diagnostic", "revised"])
def test_golden_actions_validate_against_wire_model_and_runtime_action(block):
    for request, schema, expected in plan(block):
        if request.task not in {"tool", "quote"}:
            continue
        action = {"target": "", "basket_key": "", "coupon": None, **expected}
        body = llm_gateway.wire(capability("test"), request, schema)
        assert body["response_format"]["json_schema"]["schema"] == schema.model_json_schema()
        assert Action.model_validate(action).model_dump() == action
        result = evaluate_content(captured({"actions": [action], "final": None}), schema, expected)
        assert result["raw_schema_valid"] is result["normalized_schema_valid"] is True
        assert result["semantic_match"] is True


def test_golden_slot_outputs_and_strict_budget_comparator():
    for request, schema, expected in plan("revised"):
        if "intent" not in expected:
            continue
        golden = {
            "intent": expected["intent"],
            "hard": {"description": "synthetic"},
            "soft": {"description": "synthetic"},
        }
        if "operator" in expected:
            golden["budget"] = {
                "description": "synthetic",
                "op": expected["operator"],
                "amount": expected["amount"],
            }
        if "units" in expected:
            golden["hard"]["units"] = expected["units"]
        assert evaluate_content(captured(golden), schema, expected)["semantic_match"]
        if request.task == "strict":
            golden["budget"]["op"] = "LE"
            result = evaluate_content(captured(golden), schema, expected)
            assert result["raw_schema_valid"] and not result["semantic_match"]


def test_action_scoring_preserves_exact_scope_and_schema_errors():
    _, schema, expected = plan("revised")[-1]
    action = {"tool": "preview", "target": "A", "basket_key": "R1+D2", "coupon": None}
    result = evaluate_content(captured({"actions": [action], "final": None}), schema, expected)
    assert result["raw_schema_valid"] and not result["semantic_match"]
    assert set(result["differences"]) == {"target", "basket_key"}
    action["target"] = 42
    record = captured({"actions": [action], "final": None})
    assert "reasoning" not in json.dumps(record)
    result = evaluate_content(record, schema, expected)
    assert result["schema_errors"][0]["path"] == ["actions", 0, "target"]
    assert result["raw_schema_valid"] is result["normalized_schema_valid"] is False
    incomplete = captured({"actions": [], "final": None}, finish="length")
    assert evaluate_content(incomplete, schema, expected)["semantic_match"] is None


def test_diagnostic_wire_hashes_match_historical_approved_bodies():
    known = [
        "cb9cadf99c10ea6b6ec988627bf77433c1bd115f4fda43028b83f24e0966e203",
        "7c2fee00ed40ff9d5245a4066eb0788f6932633ba2fcf286b9a4bc67abad3ef6",
        "2a001560919c946932077b69b72516b1361147681a2ff75211702b20f64d8d59",
    ]
    assert [row["wire_hash"] for row in requests(capability("test"), "diagnostic")] == known


def test_duplicate_json_members_are_reported_before_typed_scoring():
    _, schema, expected = plan("controls")[0]
    record = {"finish_reason": "stop", "content": '{"hard":{"units":2,"units":2}}'}
    result = evaluate_content(record, schema, expected)
    assert not result["raw_schema_valid"]
    assert result["semantic_match"] is None
    assert result["schema_errors"][0]["path"] == ["hard", "units"]
