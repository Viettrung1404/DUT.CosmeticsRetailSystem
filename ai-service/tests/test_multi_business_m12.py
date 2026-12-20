import json
from time import monotonic

import pytest

from research.multi_business.m12.intent import SCHEMA, Planner, Slots, build_request, reconcile
from research.multi_business.m12.run import case
from research.multi_business.m12.transport import Journal, Stop, error_details

LABELS = {"stores": ["A", "B"], "orders": ["hôm qua", "tuần trước"]}


def slots(**kwargs):
    blank = dict.fromkeys(SCHEMA["required"])
    return {**blank, "goals": [], "clear_coupon": False, **kwargs}


def test_wire_contract_and_followup():
    request = build_request("Kiện hôm qua đến đâu?", {}, LABELS, None, None, False)
    assert request["response_format"]["json_schema"]["strict"]
    assert request["reasoning_effort"] == "low"
    assert set(SCHEMA["required"]) == set(SCHEMA["properties"])
    assert SCHEMA["additionalProperties"] is False
    result = reconcile(
        Slots.model_validate(slots(order="tuan truoc")),
        {"goals": ["tracking", "line"], "query": "kem dưỡng", "size": 30, "order": "hôm qua"},
        LABELS,
    )
    assert result[0].order == "tuần trước" and result[0].size == 30
    with pytest.raises(Stop, match="order_not_available"):
        reconcile(Slots.model_validate(slots(goals=["tracking"], order="unknown")), {}, LABELS)


def test_repair_only_after_structure_failure():
    class Injected:
        def __init__(self):
            self.history = []

        def call(self, request, **_):
            self.history.append(request)
            if len(self.history) == 1:
                return "{}"
            return json.dumps(slots(goals=["tracking"], order="hoM Qua"))

    t = Injected()
    p = Planner(t, "test", "test", {"câu thử"}, monotonic() + 5)
    result = p.infer(["câu thử"], {}, LABELS)
    assert result[0].order == "hôm qua" and len(t.history) == 2
    assert p.contexts[0]["violations"]
    assert t.history[1]["max_completion_tokens"] > t.history[0]["max_completion_tokens"]


def test_structured_diagnostic_filters_private_response():
    assert error_details(
        {
            "error": {
                "code": "json_validate_failed",
                "failed_generation": "discard",
                "message": "discard",
                "param": "response_format",
            }
        }
    ) == {
        "code": "json_validate_failed",
        "param": "response_format",
        "failed_generation_present": True,
    }


def test_rate_reservation_uses_usage_and_blocks_pending(tmp_path):
    j = Journal(tmp_path / "j.db")
    a = {"requests": 4, "daily_units": 8000, "rpm": 10, "itpm": 6000, "otpm": 2000, "tpm": 4000}
    i, _ = j.reserve("s", "pilot", 2500, 600, a)
    with pytest.raises(Stop, match="uncertain_request"):
        j.reserve("s", "pilot", 2500, 600, a)
    j.finish(i, {"usage": {"input_tokens": 120, "output_tokens": 30}})
    again, _ = j.reserve("s", "pilot", 2500, 600, a)
    assert again == 2


def test_original_judge_accepts_tools_from_new_planner():
    class Scripted:
        def __init__(self):
            self.n = 0

        def call(self, *_, **__):
            self.n += 1
            if self.n == 1:
                return json.dumps(
                    slots(goals=["product", "stock"], query="kem duong", size=30, store="A")
                )
            return json.dumps(slots(size=50))

    row = case("D1", "changed", "G", Scripted(), "test", "test")
    assert row["score"]["strict_success"] == 1
    assert sum(o["tool"] == "availability" for o in row["observations"]) == 2


def test_textual_quantity_and_budget_resolve_without_fabricating_business_facts():
    raw = Slots.model_validate(
        slots(goals=["stock"], query="serum bản ba mươi mi-li-lít", store="B")
    )
    (plan,) = reconcile(
        raw,
        {},
        LABELS,
        message="Ngân sách hai trăm nghìn, báo giá hai chai serum 30ml ở B, áp CODE12.",
    )
    assert (plan.goals, plan.query, plan.size) == (("total",), "serum", 30)
    assert (plan.budget, plan.quantity, plan.coupon) == (200000, 2, "CODE12")


def test_unauthorized_explicit_order_cannot_fall_back_to_previous_order():
    raw = Slots.model_validate(slots(goals=["tracking"], order=None))
    with pytest.raises(Stop, match="order_not_available"):
        reconcile(
            raw,
            {"goals": ["tracking"], "order": "hôm qua"},
            LABELS,
            message="Đơn PRIVATE-ORDER-q đã giao chưa?",
        )
