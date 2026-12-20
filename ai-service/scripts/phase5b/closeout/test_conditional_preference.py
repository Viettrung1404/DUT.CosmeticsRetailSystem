"""Prove the frozen scoring distinction with a dedicated non-benchmark fixture."""

import pytest

from app.models import AgentResult, VerificationAction
from research.dataset import Manifest
from research.environment import Ledger, Simulator
from research.oracle import enumerate_domain, evaluate
from scripts.phase5b.build_dataset import materialize
from scripts.phase5b.closeout.supplemental import score_row


@pytest.mark.parametrize("attempt", ["matching", "skipped", "wrong_tool", "late"])
def test_faulted_preference_can_leave_valid_fallback_outside_task_success(attempt):
    spec = {
        "id": "scoring-unit-probe",
        "stratum": "resources",
        "text": "Một món ở {store}, ưu tiên {sku1} nếu kiểm được.",
        "products": [{"role": "unit-role", "brand": brand} for brand in ("left", "right")],
        "baskets": [[[1, 1]], [[2, 1]]],
        "quotes": [10, 11],
        "hard": {"units": 1},
        "soft": {"prefer_sku": 1},
        "budget": ["LE", 12],
        "event": {"kind": "dependency_failure", "faults": [["stock", 1, 504]]},
        "status": "verified",
    }
    raw = materialize([spec])
    raw["families"][0]["split"] = raw["tasks"][0]["split"] = "development"
    data = Manifest.model_validate(raw)
    task = data.tasks[0]
    preferred, fallback = (data.baskets[key] for key in task.candidates)
    ledger = Ledger(task.resources)
    transport = Simulator(data, task, ledger)
    transport.advance()

    def read(request_id, tool, target="", basket=None, *, final=False):
        return transport.call(
            VerificationAction(request_id=request_id, tool=tool, target=target, basket=basket),
            final=final,
        )

    assert read("dir", "directory", task.store).code == 200
    if attempt == "matching":
        assert read("fault", "stock", preferred.items[0].sku).code == 504
    if attempt == "wrong_tool":
        assert read("wrong", "detail", preferred.items[0].sku).code == 200
    assert read("detail", "detail", fallback.items[0].sku).code == 200
    transport.begin_final(fallback)
    assert read("stock", "stock", fallback.items[0].sku, final=True).code == 200
    quote = read("preview", "preview", basket=fallback, final=True)
    assert quote.code == 200
    if attempt == "late":
        assert read("late", "stock", preferred.items[0].sku).code == 504
    trace = ledger.finish("verified", 0)
    assert enumerate_domain(data, task) == (
        {preferred.key(): "SATISFIED", fallback.key(): "SATISFIED"},
        {preferred.key()},
    )
    result = AgentResult(status="verified", amount=quote.data["amount"], basket=fallback)
    score = evaluate(data, task, result, trace)
    assert score.status_correct and score.valid and score.shopping_success
    assert score.status_matches_expected and not score.success
    row = {"result": result.model_dump(), "trace": trace.model_dump(), "score": score.model_dump()}
    assert score_row(data, task, row, conditional_intent=True) == {
        "strict_task_success": False,
        "shopping_success": True,
        "world_optimality": False,
        "conditional_preference_success": attempt == "matching",
    }
    assert (
        score_row(data, task, row, conditional_intent=False)["conditional_preference_success"]
        is None
    )
    assert not score_row(data, task, {**row, "trace": None}, conditional_intent=True)[
        "conditional_preference_success"
    ]
