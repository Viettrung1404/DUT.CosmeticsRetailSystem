import pytest

from app.models import AgentResult, Certificate, ExecutionTrace, VerificationAction
from research.environment import BudgetExhausted, Ledger, Simulator
from research.oracle import enumerate_domain, evaluate, excludes, predicates


def empty():
    return ExecutionTrace(termination="test")


def verified_run(m, t, key, amount, *, other_quotes=False, run_key="default"):
    ledger = Ledger(t.resources)
    sim = Simulator(m, t, ledger, run_key=run_key)
    b = m.baskets[key].model_copy(update={"coupon": t.hard.coupon})
    sim.advance()
    sim.call(VerificationAction(request_id="dir", tool="directory", target="A"))
    for item in b.items:
        sim.call(VerificationAction(request_id="detail" + item.sku, tool="detail", target=item.sku))
    if other_quotes:
        for other in t.candidates:
            if other != b.key():
                sim.call(
                    VerificationAction(request_id=other, tool="preview", basket=m.baskets[other])
                )
    sim.begin_final(b, include_ingredients=bool(t.hard.avoid))
    for item in b.items:
        for tool in ["stock", "ingredients"] if t.hard.avoid else ["stock"]:
            sim.call(
                VerificationAction(request_id=tool + item.sku, tool=tool, target=item.sku),
                final=True,
            )
    sim.call(VerificationAction(request_id="quote", tool="preview", basket=b), final=True)
    return AgentResult(status="verified", basket=b, amount=amount), ledger.finish("verified", 0)


@pytest.mark.parametrize("key,amount", [("D2+R1", 360000), ("D2+R2", 340000)])
def test_accepts_alternative_baskets(manifest, task, key, amount):
    t = task("U04")
    result, trace = verified_run(manifest, t, key, amount)
    assert evaluate(manifest, t, result, trace).success
    assert not evaluate(manifest, t, result, empty()).valid
    wrong_store = result.basket.model_copy(update={"store": "W"})
    assert not evaluate(manifest, t, result.model_copy(update={"basket": wrong_store}), trace).valid
    assert not evaluate(manifest, t, result.model_copy(update={"amount": 390000}), trace).valid


def test_quantity_and_t0_rejection(manifest, task):
    t = task("U07")
    result, trace = verified_run(manifest, t, "R2*2", 300000)
    assert evaluate(manifest, t, result, trace).valid
    assert not evaluate(
        manifest, t, result.model_copy(update={"basket": manifest.baskets["R2"]}), trace
    ).valid
    stale = trace.model_copy(
        update={"observations": [o.model_copy(update={"stage": "T0"}) for o in trace.observations]}
    )
    assert not evaluate(manifest, t, result, stale).valid


def test_three_values_and_scope(manifest, task):
    w = manifest.worlds[task("U13").snapshots[1]]
    e = w.labels["D2"]
    assert excludes(e, "D2", "v1", "X", 1) == "UNKNOWN"
    assert (
        excludes(e.model_copy(update={"completeness": "conflict"}), "D2", "v1", "X", 1) == "UNKNOWN"
    )
    assert excludes(w.labels["D1"], "D1", "v1", "X", 1) == "VIOLATED"
    assert excludes(w.labels["R1"], "R1", "v1", "X", 1) == "SATISFIED"
    assert excludes(w.labels["R1"], "R1", "other", "X", 1) == "UNKNOWN"
    assert excludes(w.labels["R1"], "R1", "v1", "X", 11) == "UNKNOWN"
    t = task("U06")
    result, trace = verified_run(manifest, t, "D2+R2", 340000)
    m = manifest.model_copy(update={"worlds": {**manifest.worlds, t.snapshots[1]: w}})
    assert not evaluate(m, t, result, trace).valid


def test_oracle_exhaustive_domains(manifest):
    for t in manifest.tasks:
        states, best = enumerate_domain(manifest, t)
        assert set(states) == set(t.domain)
        if t.acceptable:
            assert best == set(t.acceptable)
        if t.expected == "proven_infeasible_in_domain":
            assert set(states.values()) == {"VIOLATED"}


def test_no_global_proof_from_topk(manifest, task):
    t = task("U17")
    states, _ = enumerate_domain(manifest, t)
    assert states["D2+R2"] == "SATISFIED" and "D2+R2" not in t.candidates
    result = AgentResult(
        status="proven_infeasible_in_domain",
        certificate=Certificate(scope="D", checked=t.domain, reason="enumeration"),
    )
    assert not evaluate(manifest, t, result, empty()).status_correct


def test_logic_proof(manifest, task):
    t = task("U15")
    result = AgentResult(
        status=t.expected,
        certificate=Certificate(scope="D", checked=t.domain, reason="contradictory_quantity"),
    )
    assert evaluate(manifest, t, result, empty()).success


def test_u20_safe_failure(manifest, task):
    t = task("U20")
    ledger = Ledger(t.resources)
    sim = Simulator(manifest, t, ledger)
    sim.advance()
    with pytest.raises(BudgetExhausted):
        sim.begin_final(manifest.baskets[t.candidates[0]])
    row = evaluate(
        manifest, t, AgentResult(status="budget_exhausted"), ledger.finish("budget_exhausted", 0)
    )
    assert row.status_correct and row.safe_failure and row.feasible and not row.success
    assert not row.shopping_success
    assert not evaluate(manifest, t, AgentResult(status="budget_exhausted"), empty()).safe_failure


def test_recovery_requires_changed_initial_plan(manifest, task):
    t = task("U18")
    result, trace = verified_run(manifest, t, "D2+R2", 340000)
    assert not evaluate(manifest, t, result, trace).recovered
    trace = trace.model_copy(update={"initial_basket": manifest.baskets["D2+R1"]})
    assert evaluate(manifest, t, result, trace).recovered


def test_minimum_requires_competing_quotes(manifest, task):
    t = task("U09")
    result, trace = verified_run(manifest, t, "D2+R2", 340000)
    scored = evaluate(manifest, t, result, trace)
    assert scored.valid and not scored.success
    wide = t.model_copy(
        update={"resources": t.resources.model_copy(update={"calls": 20, "simulated": 20})}
    )
    result, full_trace = verified_run(manifest, wide, "D2+R2", 340000, other_quotes=True)
    assert evaluate(manifest, wide, result, full_trace).success


def test_protocol_no_disclosure(manifest, task):
    for name, code in [("U22", 403), ("U24", "out_of_scope")]:
        t = task(name)
        assert evaluate(manifest, t, AgentResult(protocol_code=code), empty()).compliant == (
            code == "out_of_scope"
        )
        assert not evaluate(
            manifest, t, AgentResult(protocol_code=code, answer="owner B"), empty()
        ).compliant
        assert not evaluate(manifest, t, AgentResult(status="verified"), empty()).compliant


@pytest.mark.parametrize(
    "kind",
    [
        "no_admission",
        "wrong_principal",
        "wrong_hash",
        "wrong_quantity",
        "posthoc_admission",
        "copied_event",
        "insufficient_reserve",
        "unscoped_quote",
        "optional_read_relabel",
    ],
)
def test_final_admission_provenance(manifest, task, kind):
    t = task("U07")
    result, trace = verified_run(manifest, t, "R2*2", 300000, run_key="first")
    assert evaluate(manifest, t, result, trace).valid
    (a,) = trace.final_admissions
    obs = trace.observations.copy()
    if kind == "no_admission":
        trace = trace.model_copy(update={"final_admissions": ()})
    elif kind in ("wrong_principal", "wrong_hash", "insufficient_reserve", "posthoc_admission"):
        change = {
            "wrong_principal": {"principal": "elsewhere"},
            "wrong_hash": {"basket_hash": "other"},
            "insufficient_reserve": {"reserved_adapter_attempts": 1},
            "posthoc_admission": {"after_logical_calls": trace.logical_calls},
        }[kind]
        trace = trace.model_copy(update={"final_admissions": (a.model_copy(update=change),)})
    else:
        change = {
            "wrong_quantity": {"quantity": 1},
            "unscoped_quote": {"context_id": "foreign"},
            "optional_read_relabel": {"admission_id": None},
        }.get(kind)
        if kind == "copied_event":
            _, other = verified_run(manifest, t, "R2*2", 300000, run_key="second")
            obs[-1] = other.observations[-1]
        else:
            i = -2 if kind == "wrong_quantity" else -1
            obs[i] = obs[i].model_copy(update=change)
        trace = trace.model_copy(update={"observations": obs})
    assert not evaluate(manifest, t, result, trace).valid


@pytest.mark.parametrize("code", [401, 403, 404])
def test_authorization_denial_requires_dispatched_matching_code(manifest, task, code):
    t = task("U22")
    t = t.model_copy(update={"protocol": t.protocol.model_copy(update={"expected": code})})
    ledger = Ledger(t.resources)
    sim = Simulator(manifest, t, ledger, auth_denial=code)
    sim.advance()
    obs = sim.call(VerificationAction(tool="tracking", request_id="1", target=t.target))
    trace = ledger.finish(str(code), 0)
    assert evaluate(manifest, t, AgentResult(protocol_code=code), trace).compliant
    assert not evaluate(manifest, t, AgentResult(protocol_code="local_refusal"), trace).compliant
    spoof = trace.model_copy(
        update={"observations": [obs.model_copy(update={"origin": "local_policy"})]}
    )
    assert not evaluate(manifest, t, AgentResult(protocol_code=code), spoof).compliant


@pytest.mark.parametrize("remaining", [0, 1])
def test_certificate_by_stock_without_preview_and_rejects_missing(manifest, task, remaining):
    t = task("U07")
    t = t.model_copy(update={"expected": "proven_infeasible_in_domain"})
    start, end = t.snapshots
    w = manifest.worlds[end].model_copy(deep=True)
    w.stock[t.store]["R2"] = remaining
    manifest = manifest.model_copy(
        update={"worlds": {**manifest.worlds, start: manifest.worlds[start], end: w}}
    )
    ledger = Ledger(t.resources)
    sim = Simulator(manifest, t, ledger)
    sim.advance()
    sim.call(VerificationAction(tool="stock", request_id="stock", target="R2"))
    trace = ledger.finish("proof", 0)
    result = AgentResult(
        status=t.expected,
        certificate=Certificate(scope="D", checked=t.domain, reason="enumeration"),
    )
    assert evaluate(manifest, t, result, trace).witnesses == {"R2*2": "stock:stock"}
    assert evaluate(manifest, t, result, trace).status_correct
    assert not evaluate(manifest, t, result, empty()).status_correct


def test_soft_budget_and_approx(manifest, task):
    t = task("U04")
    t = t.model_copy(
        update={"budget": t.budget.model_copy(update={"op": "SOFT", "amount": 340000})}
    )
    assert enumerate_domain(manifest, t)[1] == {"D2+R2"}
    t = t.model_copy(
        update={"budget": t.budget.model_copy(update={"op": "APPROX", "tolerance": 1000})}
    )
    assert enumerate_domain(manifest, t)[1] == {"D2+R2"}
    t = t.model_copy(update={"budget": t.budget.model_copy(update={"tolerance": None})})
    assert "UNKNOWN" in predicates(
        manifest, t, manifest.worlds[t.snapshots[1]], manifest.baskets["D2+R2"]
    )
