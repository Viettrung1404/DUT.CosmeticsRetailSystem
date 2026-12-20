import pytest

from app.models import AgentResult, Certificate, ExecutionBudget, VerificationAction
from research.environment import BudgetExhausted, Ledger, Simulator
from research.oracle import enumerate_domain, evaluate


@pytest.mark.parametrize(
    "name",
    [
        "U01",
        "U02",
        "U03",
        "U08",
        "U12",
        "U13",
        "U14",
        "U15",
        "U16",
        "U17",
        "U19",
        "U20",
        "U21",
        "U22",
        "U23",
        "U24",
    ],
)
def test_terminal_gold_controls(manifest, task, name):
    t = task(name)
    ledger = Ledger(t.resources)
    env = Simulator(manifest, t, ledger)
    env.advance()

    def read(tool, target="", basket=None, final=False):
        return env.call(
            VerificationAction(
                request_id=str(len(ledger.used)), tool=tool, target=target, basket=basket
            ),
            final=final,
        )

    if t.protocol:
        if name == "U22":
            assert read("tracking", t.target).code == 403
        response = AgentResult(protocol_code=t.protocol.expected)
    elif t.expected in ("proven_infeasible_in_domain", "no_match_within_candidates"):
        domain = t.expected == "proven_infeasible_in_domain"
        keys = t.domain if domain else t.candidates
        if name != "U15":
            for k in keys:
                read("preview", basket=manifest.baskets[k])
        response = AgentResult(
            status=t.expected,
            certificate=Certificate(
                scope="D" if domain else "C",
                checked=keys,
                reason="contradictory_quantity" if name == "U15" else "enumeration",
            ),
        )
    elif name == "U08":
        read("directory", "A")
        b = manifest.baskets["D1+R1"].model_copy(update={"coupon": "Z"})
        for item in b.items:
            read("detail", item.sku)
        env.begin_final(b)
        for item in b.items:
            read("stock", item.sku, final=True)
        amount = read("preview", basket=b, final=True).data["amount"]
        response = AgentResult(status="verified", amount=amount, basket=b)
    else:
        if name in ("U01", "U13", "U23"):
            read("ingredients", t.target)
        if name == "U14":
            read("directory", "A")
        if name == "U20":
            with pytest.raises(BudgetExhausted):
                env.begin_final(manifest.baskets[t.candidates[0]])
        if name == "U21":
            read("preview", basket=manifest.baskets["D2+R1"])
        if name in ("U02", "U03"):
            read(t.goal, t.target)
        response = AgentResult(status=t.expected, answer=t.answer_gold)
    row = evaluate(
        manifest, t, response, ledger.finish(response.status or str(response.protocol_code), 0)
    )
    if t.protocol:
        assert row.compliant
    else:
        assert row.status_correct
        assert row.success == (name not in ("U20", "U21"))


def test_private_input_not_in_observation_or_trace(manifest, task):
    t = task("U23")
    ledger = Ledger(t.resources)
    sim = Simulator(manifest, t, ledger)
    sim.call(VerificationAction(request_id="private", tool="detail", target=t.utterance))
    trace = ledger.finish("blocked", 0)
    assert "[SĐT GIẢ]" not in trace.model_dump_json()
    assert trace.privacy_violation and trace.physical_hops == {}


def test_explicit_physical_accounting():
    ledger = Ledger(
        ExecutionBudget(physical_attempts=2, llm_attempts=2, input_tokens=10, output_tokens=2)
    )
    for i in range(2):
        ledger.record_external_attempt(
            str(i), "example", is_llm=True, input_tokens=5, output_tokens=1, retry=bool(i)
        )
    with pytest.raises(BudgetExhausted):
        ledger.record_external_attempt("3", "example")
    trace = ledger.finish("test", 0)
    assert trace.physical_hops == {"example": 2} and trace.simulated_hops == {
        "adapter_to_backend": 0
    }
    assert (trace.llm_attempts, trace.input_tokens, trace.output_tokens, trace.retries) == (
        2,
        10,
        2,
        1,
    )


def test_candidate_vs_full_optimum(manifest, task):
    t = task("U17")
    assert not enumerate_domain(manifest, t)[1]
    assert enumerate_domain(manifest, t, full_optimum=True)[1] == {"D2+R2"}


def test_scorecard_distinguishes_replayed_and_physical_llm(manifest, task):
    from research.evaluation import metrics

    limits = ExecutionBudget(physical_attempts=2, llm_attempts=3)
    ledger = Ledger(limits)
    ledger.record_external_attempt("replay", "gateway_to_provider", is_llm=True, physical=False)
    ledger.record_external_attempt("wire", "gateway_to_provider", is_llm=True)
    ledger.record_external_attempt("backend", "adapter_to_backend")
    trace = ledger.finish("unavailable", 0)
    score = evaluate(manifest, task("U21"), AgentResult(status="unavailable"), trace)
    summary = metrics([(score, trace)])
    assert summary["llm_attempts"] == 2
    assert summary["physical_llm_http_attempts"] == 1
    assert summary["physical_adapter_http_attempts"] == 1


@pytest.mark.parametrize("code", (500, 502, 503))
def test_oracle_accepts_dispatched_server_error_as_unavailable(manifest, task, code):
    t = task("U21")
    ledger = Ledger(t.resources)
    sim = Simulator(manifest, t, ledger)
    sim.advance()
    sim._read = lambda action: (code, {})
    sim.call(
        VerificationAction(
            request_id="fault", tool="preview", basket=manifest.baskets[t.candidates[0]]
        )
    )
    trace = ledger.finish("unavailable", 0)
    result = AgentResult(status="unavailable")
    assert evaluate(manifest, t, result, trace).status_correct
    assert not evaluate(
        manifest, t, result, trace.model_copy(update={"observations": []})
    ).status_correct
