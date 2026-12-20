import json

from app.backend_contracts import HttpReply
from research.multi_business.m12 import run
from research.multi_business.m12.intent import SCHEMA
from research.multi_business.m12.repair import AlignedS, RevisionTransport, shorten_redundant_query


def slots(**fields):
    return {**dict.fromkeys(SCHEMA["required"]), "goals": [], "clear_coupon": False, **fields}


class Sequence:
    def __init__(self, *outputs):
        self.outputs = iter(outputs)

    def call(self, *_args, **_kwargs):
        return json.dumps(next(self.outputs))


def test_budget_only_update_retains_tool_selection():
    transport = RevisionTransport(
        Sequence(
            slots(
                goals=["total"], query="kem duong", quantity=1, store="A", size=30, coupon="DEMO15"
            ),
            slots(goals=["total"], query="lọ với mã cũ"),
        )
    )
    row = run.case("B2", "changed", "G", transport, "test", "mock")
    assert row["score"]["strict_success"] == 1
    assert "Trong ngân sách" in row["answers"]["answer"]


def test_existing_support_checks_accept_canonical_query(monkeypatch):
    monkeypatch.setattr(run, "AgentS", AlignedS)
    row = run.case(
        "D1",
        "changed",
        "S",
        Sequence(
            slots(goals=["product", "stock"], query="kem duong", size=30, store="A"),
            slots(size=50),
        ),
        "test",
        "mock",
    )
    assert row["score"]["strict_success"] == 1


def test_tracking_goal_and_line_referent_retained_in_clarification():
    transport = RevisionTransport(
        Sequence(
            slots(goals=["line"], query="kem duong trong do", order="hôm qua"),
            slots(goals=["line"]),
            slots(goals=["line"], order="hôm qua"),
        )
    )
    row = run.case("P1", "changed", "G", transport, "test", "mock")
    assert row["score"]["strict_success"] == 1
    assert {c["predicate"] for c in row["answers"]["claims"]} == {
        "order_status",
        "line_return_eligible",
    }


def test_narrow_fallback_for_redundant_catalog_terms():
    assert shorten_redundant_query("serum Contract Serum Full") == "Contract Serum Full"
    assert shorten_redundant_query("Aurora Velvet") is None


def test_tool_recovery_retries_same_sku_and_store_once(monkeypatch):
    original = run.SnapshotWorld

    class TemporarilyUnavailable(original):
        failed = False

        def __call__(self, method, path, **kwargs):
            if path.endswith("/availability") and not self.failed:
                self.failed = True
                return HttpReply(503, {})
            return super().__call__(method, path, **kwargs)

    monkeypatch.setattr(run, "SnapshotWorld", TemporarilyUnavailable)
    result = run.case(
        "D1",
        "stable",
        "G",
        Sequence(
            slots(goals=["product", "stock"], query="kem dưỡng", size=30, store="A"),
            slots(size=30),
        ),
        "test",
        "mock",
    )
    stock = [o for o in result["observations"] if o["tool"] == "availability"]
    assert result["score"]["strict_success"] == 1
    failed, retried = stock
    assert failed["http_status"] == 503 and retried["status"] == "ok"
    assert failed["requested_json"] == retried["requested_json"]
    assert retried["retry_of"] == failed["observation_id"]
