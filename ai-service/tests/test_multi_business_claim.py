import pytest
from pydantic import ValidationError

from research.multi_business.claims import Reply


def reply(predicate, value, **fields):
    claim = {"goal_id": "g1", "status": "known", "evidence_refs": ["o1"]}
    claim.update(predicate=predicate, value=value, **fields)
    return Reply.model_validate(
        {"schema_version": "glowup-claims-v1", "answer": "Kết quả thử.", "claims": [claim]}
    )


@pytest.mark.parametrize(
    "predicate,value,fields",
    [
        ("product_name", "Chai A", {"product_id": "a"}),
        ("available_quantity", 2, {"product_id": "a", "variant_id": "v", "store_id": "s"}),
        (
            "merchandise_total_vnd",
            50000,
            {"principal_ref": "c", "store_id": "s", "selection_ref": "b"},
        ),
        (
            "coupon_accepted",
            True,
            {"principal_ref": "c", "selection_ref": "b", "coupon_code": "DEMO"},
        ),
        ("order_status", "DELIVERED", {"principal_ref": "c", "order_id": "o"}),
        (
            "line_return_eligible",
            False,
            {"principal_ref": "c", "order_id": "o", "order_item_id": "l"},
        ),
    ],
)
def test_typed_claim_round_trip(predicate, value, fields):
    result = reply(predicate, value, **fields)
    assert Reply.model_validate_json(result.model_dump_json()) == result


def test_unknown_stock_is_explicit():
    result = reply(
        "available_quantity",
        None,
        product_id="p",
        variant_id="v",
        store_id="s",
        status="unknown",
        reason="store_not_returned",
        evidence_refs=[],
    )
    assert result.claims[0].value is None


@pytest.mark.parametrize(
    "overrides",
    [
        {"evidence_refs": []},
        {"evidence_refs": ["o1", "o1"]},
        {"value": 0},
        {"order_item_id": ""},
        {"planner_graph": {}},
        {"status": "unknown", "reason": "old"},
    ],
)
def test_malformed_line_claim(overrides):
    fields = {"value": True, "principal_ref": "p", "order_id": "o", "order_item_id": "l"}
    with pytest.raises(ValidationError):
        reply("line_return_eligible", **(fields | overrides))
