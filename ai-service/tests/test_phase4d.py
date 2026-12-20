import ast
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.deterministic import BAD, SAT, UNKNOWN, Baseline, within
from app.execution_contract import COST_MODEL
from app.llm_gateway import Capability, Gateway, Limits, Quota, Reply, TurnRequest
from app.models import Basket, BasketItem, BudgetConstraint, HardConstraint, SoftConstraint
from app.routing_planning import (
    CandidatePool,
    DomainDeclaration,
    PlannerConfig,
    PublicCatalog,
    TaskContext,
    candidate_selection,
    confirm_slots,
    prepare_plan,
    route_task,
    route_with_gateway,
)
from research.llm_baselines import Parsed
from research.phase3b import calibrate, evidence_fixture, project
from research.phase4d import run_case


@pytest.fixture
def fits(manifest):
    return calibrate(manifest)


@pytest.fixture
def catalog():
    return PublicCatalog(stores=("A", "B"), roles=("rửa", "dưỡng"), skus=("R1", "R2", "D1", "D2"))


def parsed(intent="basket", **changes):
    return Parsed(
        intent=intent,
        **(
            {
                "hard": HardConstraint(description="fixture"),
                "soft": SoftConstraint(description="fixture"),
            }
            | changes
        ),
    )


def run(m, t, fits, *, cap=100, mode="router", gold=False):
    return run_case(
        m,
        t,
        PlannerConfig(mode=mode),
        cap,
        fits,
        "4d-test",
        source="gold-replay",
        use_gold_pool=gold,
    )[0]


def test_minimal_clarification_and_explicit_confirmation(catalog):
    ctx = TaskContext(store=" a ", allowed=("directory", "detail", "stock", "preview"))
    hard = HardConstraint(description="user", required=("r1",), units=2, avoid="X", coupon="Z")
    budget = BudgetConstraint(description="user", op="APPROX", amount=350000)
    original = parsed(hard=hard, budget=budget)
    question = route_task("fixture", ctx, catalog, confirmed=original)
    assert question.decision.questions == ("budget_tolerance",)

    loosening = parsed(
        hard=hard.model_copy(update={"avoid": None}),
        budget=budget.model_copy(update={"op": "SOFT"}),
    )
    assert route_task("fixture", ctx, catalog, proposal=loosening).decision.questions == (
        "confirmation",
    )
    revised = confirm_slots(original, {"budget": {"tolerance": 10000}})
    accepted = route_task("fixture", ctx, catalog, confirmed=revised, proposal=loosening)
    assert accepted.decision.route == "plan"
    assert accepted.parsed.hard.required == ("R1",)
    assert accepted.parsed.hard.avoid == "X" and accepted.parsed.hard.coupon == "Z"
    assert accepted.parsed.budget.op == "APPROX"
    assert accepted.parsed.budget.amount == 350000 and accepted.parsed.budget.tolerance == 10000
    with pytest.raises(ValidationError):
        confirm_slots(original, {"hard": {"units": 1.5}})
    alias_collision = catalog.model_copy(update={"skus": (*catalog.skus, "r1")})
    assert route_task("fixture", ctx, alias_collision, confirmed=revised).decision.questions == (
        "sku",
    )
    missing_store = ctx.model_copy(update={"store": ""})
    assert route_task("fixture", missing_store, catalog, confirmed=revised).decision.questions == (
        "store",
    )


def test_routing_lookups_and_protected_scope(catalog, manifest, task, fits):
    label = route_task(
        "fixture",
        TaskContext(allowed=("detail", "ingredients")),
        catalog,
        confirmed=parsed("label", target=" d1 "),
    )
    assert label.decision.route == "lookup" and label.parsed.target == "D1"
    assert (
        route_task(
            "fixture",
            TaskContext(allowed=("detail",)),
            catalog,
            confirmed=parsed("label", target="D1"),
        ).decision.reasonCode
        == "lookup_scope_required"
    )
    assert (
        route_task(
            "fixture",
            TaskContext(allowed=("tracking",)),
            catalog,
            proposal=parsed("tracking", target="O"),
        ).decision.route
        == "refuse"
    )
    owner = TaskContext(principal="customer", allowed=("tracking", "eligibility"))
    assert route_task(
        "fixture", owner, catalog, confirmed=parsed("tracking", target="invented")
    ).decision.questions == ("order_selection",)
    selected = owner.model_copy(update={"selected_order": "trusted"})
    granted = route_task(
        "fixture", selected, catalog, confirmed=parsed("tracking", target="invented")
    )
    assert granted.decision.operation == "tracking" and granted.parsed is None
    for mode in ("router", "always-planning"):
        denied = run(manifest, task("U22"), fits, mode=mode)
        assert denied["plan"]["route"]["route"] == "after_sales"
        assert denied["result"]["protocol_code"] == 403
        assert all(o["data"] == {} for o in denied["execution"]["observations"])
        mutation = run(manifest, task("U24"), fits, mode=mode)
        assert mutation["result"]["protocol_code"] == "out_of_scope"
        assert mutation["execution"]["logical_calls"] == 0
        assert not mutation["plan"]["planning_entered"]


def test_gateway_is_typed_replay_and_private_preflight_is_local(catalog):
    requests = []
    payload = parsed(hard=HardConstraint(description="proposed", units=1, required=("R1",)))
    values = [payload.model_dump_json(), '{"tool":"preview","basket":"invented"}']

    def transport(url, headers, body, timeout):
        requests.append(body)
        return Reply(200, {"choices": [{"message": {"content": values.pop(0)}}]})

    cap = Capability(
        provider="groq",
        model="mock",
        revision="v1",
        structured="schema",
        context_limit=20000,
        output_limit=120,
    )
    quota = Quota(
        Limits(
            attempts=4,
            rpm=4,
            tpm=40000,
            input_tpm=38000,
            output_tpm=400,
            tokens=40000,
            timeout=1,
            retries=0,
        )
    )
    gateway = Gateway(cap, quota, mode="replay", transport=transport)
    req = TurnRequest(
        task="fixture",
        system="Suggest typed slots",
        input="Public fixture",
        max_output=100,
        data_class="synthetic_public",
    )
    private = TaskContext(principal="customer", selected_order="O", allowed=("tracking",))
    assert (
        route_with_gateway("fixture", private, catalog, gateway, req).decision.route
        == "after_sales"
    )
    unreviewed = req.model_copy(update={"data_class": "unreviewed"})
    ctx = TaskContext(store="A")
    assert route_with_gateway("fixture", ctx, catalog, gateway, unreviewed).decision.reasonCode == (
        "provider_input_unreviewed"
    )
    assert not requests
    proposed = route_with_gateway("fixture", ctx, catalog, gateway, req)
    assert proposed.decision.questions == ("confirmation",)
    malformed = route_with_gateway("fixture", ctx, catalog, gateway, req)
    assert malformed.decision.reasonCode == "provider_proposal_unavailable"
    assert len(requests) == 2 and [event["mode"] for event in gateway.events] == ["replay"] * 2


@pytest.mark.parametrize(
    ("op", "amount", "expected"),
    [
        ("LT", 360000, BAD),
        ("LE", 360000, SAT),
        ("APPROX", 370000, SAT),
        ("APPROX", 370001, BAD),
        ("SOFT", 500000, SAT),
    ],
)
def test_money_boundaries(op, amount, expected):
    budget = BudgetConstraint(description="fixture VND", op=op, amount=360000, tolerance=10000)
    assert within(amount, budget) == expected
    assert within(None, budget) == UNKNOWN


def test_candidate_pool_scope_truncation_and_beautybert_fallback(catalog):
    ctx = TaskContext(store="A")
    b1 = Basket(store="A", items=(BasketItem(sku="R1"),))
    b2 = Basket(store="A", items=(BasketItem(sku="R2"),))
    domain = DomainDeclaration(
        version="synthetic-v1", store="A", principal="guest", keys=("R1", "R2")
    )
    pool = CandidatePool(candidates=(b1, b2), domain=domain, k=1)
    plan = prepare_plan(pool, catalog, ctx, "A", parsed())
    assert not plan.exhaustive and plan.candidates == (b1,) and plan.k == 1
    assert prepare_plan(pool.model_copy(update={"k": 2}), catalog, ctx, "A", parsed()).exhaustive
    with pytest.raises(ValueError, match="domain differs"):
        prepare_plan(pool, catalog, ctx.model_copy(update={"principal": "other"}), "A", parsed())
    with pytest.raises(ValueError, match="store differs"):
        prepare_plan(pool, catalog, ctx, "B", parsed())

    def missing():
        raise FileNotFoundError

    def untouched():
        pytest.fail("unverified optional retriever was called")

    assert candidate_selection(pool, untouched, beautybert_enabled=True) is pool
    assert (
        candidate_selection(pool, missing, beautybert_enabled=True, capability_verified=True)
        is pool
    )


def test_planner_coupon_scope_tie_and_independent_oracle(manifest, task, fits):
    coupon = run(manifest, task("U08"), fits)
    assert coupon["result"]["status"] == "verified" and coupon["result"]["amount"] == 350000
    assert coupon["result"]["basket"]["coupon"] == "Z" and coupon["score"]["valid"]
    assert manifest.worlds[task("U08").snapshots[1]].quotes["D1+R1"] > task("U08").budget.amount

    t = task("U09")
    worlds = dict(manifest.worlds)
    for key in t.snapshots:
        w = worlds[key]
        worlds[key] = w.model_copy(
            update={"quotes": {**w.quotes, **dict.fromkeys(t.candidates, 350000)}}
        )
    changed = manifest.model_copy(update={"worlds": worlds})
    result = run(changed, t, fits)
    assert result["score"]["success"] and result["plan"]["examined"] == len(t.candidates)
    assert result["result"]["basket"]["items"] == [
        {"sku": "D1", "quantity": 1},
        {"sku": "R1", "quantity": 1},
    ]


def test_proof_closure_partial_source_budget_and_repair(manifest, task, fits):
    proof = run(manifest, task("U16"), fits)
    assert proof["result"]["status"] == "proven_infeasible_in_domain"
    assert proof["plan"]["certificate_binding"]["domain_version"].endswith("/finite-domain-v1")
    assert set(proof["score"]["witnesses"]) == set(proof["plan"]["D"]["keys"])
    miss = run(manifest, task("U17"), fits)
    assert miss["result"]["status"] == "no_match_within_candidates"
    assert miss["diagnostics"]["retrieval_miss"] and miss["plan"]["certificate_binding"] is None
    gold = run(manifest, task("U17"), fits, gold=True)
    assert gold["result"]["status"] == "verified" and gold["score"]["success"]
    limited = run(manifest, task("U20"), fits)
    assert limited["result"]["status"] == "budget_exhausted"
    assert limited["execution"]["cost_model"] == COST_MODEL
    unavailable = run(manifest, task("U21"), fits)
    assert unavailable["result"]["status"] == "unavailable"
    assert not limited["result"]["certificate"] and not unavailable["result"]["certificate"]
    absent = run(manifest, task("U13"), fits)
    assert absent["result"]["status"] == "insufficient_evidence"
    partial, pt = evidence_fixture(manifest, "expired")
    assert run(partial, pt, fits)["result"]["certificate"] is None
    repaired = run(manifest, task("U18"), fits)
    assert repaired["plan"]["repair_count"] == 1 and repaired["score"]["recovered"]
    assert len(repaired["execution"]["final_admissions"]) == 2
    slots = project(manifest, task("U18"))
    agent = Baseline(slots, "H", fits[task("U18").familyId], None, None)
    with pytest.raises(ValueError, match="repair is not available"):
        agent.screen_repair(slots.candidates[0])


def test_always_planning_controls_only_admission_and_no_hidden_dependencies(manifest, task, fits):
    lookup = task("U01")
    routed = run(manifest, lookup, fits)
    always = run(manifest, lookup, fits, mode="always-planning")
    assert not routed["plan"]["planning_entered"] and always["plan"]["planning_entered"]
    assert routed["result"] == always["result"]
    assert routed["execution"]["simulated_hops"] == always["execution"]["simulated_hops"]
    source = Path(__file__).parents[1] / "app/routing_planning.py"
    forbidden = {"research.oracle", "research.dataset", "research.environment", "research.runner"}
    assert (
        not {
            n.module
            for n in ast.walk(ast.parse(source.read_text(encoding="utf8")))
            if isinstance(n, ast.ImportFrom)
        }
        & forbidden
    )
