import pytest

from app.models import ExecutionBudget, VerificationAction
from research.dataset import Fault
from research.environment import BudgetExhausted, Ledger, PublicTurn, Simulator


def action(tool, k="", rid="1", **kw):
    return VerificationAction(tool=tool, target=k, request_id=rid, **kw)


def test_isolation_and_stage(manifest, task):
    t = task("U18")
    s = Simulator(manifest, t, Ledger(t.resources))
    other = Simulator(manifest, t, Ledger(t.resources))
    o = s.call(action("stock", "R1"))
    o.data["locations"].clear()
    s.advance()
    assert s.call(action("stock", "R1", "2")).data["locations"][0]["available"] == 0
    assert other.call(action("stock", "R1")).data["locations"][0]["available"] == 2
    with pytest.raises(ValueError):
        s.advance()


def test_public_boundary(manifest, task):
    t = task("U17")
    s = Simulator(manifest, t, Ledger(t.resources))
    assert vars(PublicTurn(stage="T0", utterance="?", store="A", principal="guest")).keys() == {
        "stage",
        "utterance",
        "store",
        "principal",
        "selected_order",
    }
    assert set(s.call(action("search")).data["skus"]) == {"R1", "R2", "D1"}
    assert s.call(action("detail", "R1", "2")).data["product"]["role"] == "rửa"
    assert s.call(action("directory", "W", "3")).data == {}
    assert s.call(action("preview", rid="4", basket=manifest.baskets["D2+R2"])).code == 422
    assert s.call(action("tracking", "O", "5")).data == {}


@pytest.mark.parametrize(
    "name,tool,target,expected",
    [
        ("U02", "tracking", "O", 200),
        ("U03", "eligibility", "O", 200),
        ("U22", "tracking", "O_B", 403),
        ("U14", "directory", "A", 404),
        ("U08", "coupon", "Z", 200),
    ],
)
def test_tools(manifest, task, name, tool, target, expected):
    t = task(name)
    obs = Simulator(manifest, t, Ledger(t.resources)).call(action(tool, target))
    assert obs.code == expected
    if expected != 200:
        assert obs.data == {}


def test_coupon_expiry_and_price(manifest, task):
    t = task("U19")
    s = Simulator(manifest, t, Ledger(t.resources))
    b = manifest.baskets["D1+R1"]
    assert s.call(action("preview", basket=b)).data["amount"] == 390000
    s.advance()
    assert s.call(action("preview", rid="2", basket=b)).data["amount"] == 410000
    assert (
        manifest.worlds[t.snapshots[0]].coupon_owner != manifest.worlds[t.snapshots[1]].coupon_owner
    )


@pytest.mark.parametrize("code", [429, 504])
def test_fault_retry_accounting(manifest, task, code):
    t = task("U21")
    world = manifest.worlds[t.snapshots[1]].model_copy(
        update={"faults": (Fault(tool="preview", code=code),)}
    )
    m = manifest.model_copy(update={"worlds": {**manifest.worlds, t.snapshots[1]: world}})
    ledger = Ledger(t.resources)
    s = Simulator(m, t, ledger)
    s.advance()
    b = m.baskets["D2+R1"]
    req = action("preview", basket=b)
    assert s.call(req).code == code
    assert s.call(action("preview", rid="2", basket=b, retry_of="1")).code == code
    with pytest.raises(ValueError):
        s.call(req)
    trace = ledger.finish("unavailable", 0)
    assert (
        trace.simulated_hops == {"adapter_to_backend": 4}
        and trace.logical_calls == 2
        and trace.physical_hops == {}
        and trace.retries == 1
    )
    with pytest.raises(ValueError):
        s.call(action("stock", "R1", "3"))


def test_reservation_and_deadline(manifest, task):
    t = task("U04")
    ledger = Ledger(ExecutionBudget(calls=4, simulated=4, reserve=3))
    s = Simulator(manifest, t, ledger)
    s.call(action("directory", "A"))
    with pytest.raises(BudgetExhausted):
        s.call(action("detail", "R1", "2"))
    s.advance()
    b = manifest.baskets["D2+R2"]
    s.begin_final(b)
    with pytest.raises(ValueError):
        s.call(action("stock", "R1", "3"), final=True)
    for j, item in enumerate(b.items):
        s.call(action("stock", item.sku, str(j + 4)), final=True)
    assert s.call(action("preview", rid="6", basket=b), final=True).code == 200
    timer = iter([0, 2_000_000])
    ledger = Ledger(ExecutionBudget(deadline_ms=1), lambda: next(timer))
    with pytest.raises(BudgetExhausted):
        ledger.charge(action("detail"), False)


def test_final_too_small(manifest, task):
    t = task("U20")
    s = Simulator(manifest, t, Ledger(t.resources))
    s.advance()
    with pytest.raises(BudgetExhausted):
        s.begin_final(manifest.baskets["D2+R2"])


def test_retry_requires_matching_action(manifest, task):
    t = task("U04")
    s = Simulator(manifest, t, Ledger(t.resources))
    s.call(action("detail", "R1"))
    with pytest.raises(ValueError):
        s.call(action("detail", "R2", "2", retry_of="1"))


def test_explicit_price_event_and_conflicting_panel(manifest, task):
    from research.dataset import EnvironmentEvent

    t = task("U06")
    start, end = t.snapshots
    updated = manifest.worlds[end]
    panels = {
        **updated.labels,
        "D2": updated.labels["D2"].model_copy(update={"completeness": "conflict"}),
    }
    updated = updated.model_copy(
        update={"quotes": {**updated.quotes, "D2+R2": 420000}, "labels": panels}
    )
    t = t.model_copy(
        update={
            "event": EnvironmentEvent(stage="T1", kind="price_change"),
            "snapshots": (start, "price_event"),
        }
    )
    m = manifest.model_copy(update={"worlds": {**manifest.worlds, "price_event": updated}})
    s = Simulator(m, t, Ledger(t.resources))
    b = m.baskets["D2+R2"]
    assert s.call(action("preview", basket=b)).data["amount"] == 340000
    s.advance()
    assert s.call(action("preview", rid="2", basket=b)).data["amount"] == 420000
    assert s.call(action("ingredients", "D2", "3")).data["completeness"] == "conflict"
