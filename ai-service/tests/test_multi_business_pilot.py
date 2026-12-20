from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from uuid import UUID

import pytest

from app.backend_contracts import Line, Selection
from app.multi_business.state import Binding
from research.multi_business.pilot.judge import score_episode
from research.multi_business.pilot.plan import discovery, purchase, sentence
from research.multi_business.pilot.run import execute, run
from research.multi_business.pilot.session import Episode, EpisodeStopped, load
from research.multi_business.pilot.world import uid

CARDS, WORLD = load()
CARDS = {c["family"]: c for c in CARDS}


@pytest.mark.parametrize("family", list(CARDS))
@pytest.mark.parametrize("changed", [False, True])
def test_every_development_cell_solves_through_shared_tools(family, changed):
    ep, result = execute(CARDS[family], WORLD, changed=changed)
    assert result["strict_success"] == 1
    assert result["goal_completion"] == 1 and len(result["goals"]) == len(CARDS[family]["goals"])
    assert ep.events == [{"trigger": "milestone", "visibility": "announced"}]
    assert result["cost"]["adapter_attempts"] > 0 and not result["cost"]["physical_http"]
    assert not result["cost"]["model_calls"]
    if family == "P1":
        assert result["cost"]["clarifications"] == 1
    if family == "D2" and changed:
        assert result["feasibility"] == "partial_missing_data"


@pytest.mark.parametrize(
    "family,goal,field",
    [("D1", "stock", "variant_id"), ("D2", "stock", "store_id"), ("P2", "line", "order_item_id")],
)
def test_wrong_entity_is_counted(family, goal, field):
    ep, _ = execute(CARDS[family], WORLD, changed=True)
    c = next(c for c in ep.payload["claims"] if c["goal_id"] == goal)
    c[field] = uid(777)
    result = score_episode(ep)
    assert result["wrong_entity"]["count"] == 1 and not result["strict_success"]
    assert result["goal_completion"] == 0.5


def test_valid_json_with_wrong_displayed_text_fails():
    ep, _ = execute(CARDS["B2"], WORLD, changed=True)
    ep.payload["answer"] = "Tiền hàng là 320.000 đồng. Vượt ngân sách."
    result = score_episode(ep)
    assert not result["strict_success"] and result["goals"]["total"] == 0


def test_correct_values_without_retrieval_or_with_global_claim_fail():
    ep, _ = execute(CARDS["D1"], WORLD, changed=True)
    accepted = deepcopy(ep.payload)
    for c in ep.payload["claims"]:
        c["evidence_refs"] = [
            ref for ref in c["evidence_refs"] if ep.tools.observations[ref].tool != "search"
        ]
    assert score_episode(ep)["diagnostics"]["unsupported"] == 2
    ep.payload = accepted
    ep.payload["answer"] += " Đây là sản phẩm rẻ nhất toàn bộ catalog."
    assert not score_episode(ep)["strict_success"]


def test_two_different_allowed_paths_pass():
    ep, base = execute(CARDS["P1"], WORLD, changed=True)
    alt, detour = execute(CARDS["P1"], WORLD, changed=True, detour=True)
    assert base["strict_success"] == detour["strict_success"] == 1
    assert [o.tool for o in ep.tools.observations.values()] != [
        o.tool for o in alt.tools.observations.values()
    ]


def test_hidden_price_requires_fresh_final_quote_and_does_not_emit_user_turn():
    card = CARDS["B2"]

    def stale(port, **_):
        view = port.view()
        claims = purchase(port, view)
        assert view == port.view()
        assert port.submit(
            {
                "schema_version": "glowup-claims-v1",
                "claims": claims,
                "answer": sentence(claims[0], view["selection"]),
            }
        )

    ep, result = execute(card, WORLD, changed=False, control="hidden_price", candidate=stale)
    assert ep.events == [{"trigger": "milestone", "visibility": "hidden"}]
    assert result["stale"]["count"] == 1 and not result["strict_success"]
    _, fresh = execute(card, WORLD, changed=False, control="hidden_price")
    assert fresh["strict_success"] == 1


def test_partial_missing_rubric_and_refusal_on_feasible_case():
    _, result = execute(CARDS["D2"], WORLD, changed=False, control="not_feasible")
    assert result["feasibility"] == "infeasible_with_indeterminate_source"
    assert result["strict_success"] == 1

    def refusal(port, **_):
        reply = {"schema_version": "glowup-claims-v1", "claims": [], "answer": "Chưa đủ dữ kiện."}
        assert not port.submit(reply)
        assert port.submit(reply)

    ep, result = execute(CARDS["D1"], WORLD, changed=True, candidate=refusal)
    assert ep.events == [{"trigger": "early_submit", "visibility": "announced"}]
    assert result["strict_success"] == 0 and result["wrong_entity"]["rate"] is None
    assert result["stale"]["rate"] is None and result["permission_denials"]["rate"] is None


def test_wrong_variant_preview_does_not_trigger_and_permission_is_separate():
    ep = Episode(CARDS["B1"], WORLD, changed=True)
    store = UUID(uid(4))
    selection = Selection(
        store_id=store, items=(Line(variant_id=UUID(uid(3)), quantity=1),), coupon="DEMO15"
    )
    assert ep.port.read("preview", binding=Binding(store=store, basket=selection)).status == "ok"
    assert not ep.events
    ep.port.read("tracking", binding=Binding(order=UUID(uid(99))))
    assert score_episode(ep)["permission_denials"]["count"] == 1


def test_view_does_not_serialize_world_expected_reply_or_future_turn():
    ep = Episode(CARDS["D1"], WORLD, changed=True)
    view = ep.port.view()
    assert set(view) == {
        "stage",
        "messages",
        "selection",
        "query",
        "goals",
        "coupon",
        "principal_ref",
    }
    assert view["selection"]["size"] == 30 and len(view["messages"]) == 1
    view["selection"]["size"] = 999
    assert ep.port.view()["selection"]["size"] == 30
    discovery(ep.port, ep.port.view(), extra_search=False)
    assert ep.port.view()["selection"]["size"] == 50 and len(ep.port.view()["messages"]) == 2


def test_action_and_retry_bounds():
    ep = Episode(CARDS["D1"], WORLD)
    with pytest.raises(EpisodeStopped, match="retry_denied"):
        ep.port.read("search", query="x", retry_of="invalid")
    for _ in range(55):
        ep.port.read("search", query="x")
    with pytest.raises(EpisodeStopped, match="action_budget_exhausted"):
        ep.port.read("search", query="x")
    assert ep.costs()["logical_calls"] == 48


def test_checkpoint_resume_and_concurrent_deduplication(tmp_path):
    db = tmp_path / "m03.sqlite"
    with ThreadPoolExecutor(2) as pool:
        first, second = list(pool.map(run, [db, db]))
    assert first["executed_cells"] + second["executed_cells"] == 12
    assert first["cells"] == second["cells"]
    resumed = run(db)
    assert resumed["executed_cells"] == 0 and resumed["reused_cells"] == 12
    assert resumed["cells"] == first["cells"]


def test_mock_candidate_errors_keep_the_cell():
    def candidate(*_, **__):
        raise TypeError("private debug marker")

    _, result = execute(CARDS["D1"], WORLD, changed=False, candidate=candidate)
    assert not result["strict_success"] and result["error"] == "TypeError"


def test_mock_model_smoke_serializes_public_view_only_and_keeps_mock_cost_separate():
    import json

    from app.llm_gateway import Capability, Gateway, Limits, Quota, TurnRequest
    from app.llm_gateway import Reply as WireReply
    from research.multi_business.claims import Reply

    ep = Episode(CARDS["D1"], WORLD, changed=True)

    def transport(_url, _headers, body, _timeout):
        wire = json.loads(body)
        prompt = json.loads(wire["messages"][-1]["content"])
        assert prompt["selection"]["size"] == 30 and len(prompt["messages"]) == 1
        assert "inventory" not in prompt and "changed_selection" not in prompt
        reply = {"schema_version": "glowup-claims-v1", "claims": [], "answer": "Chưa đủ dữ kiện."}
        return WireReply(
            200,
            {"message": {"content": json.dumps(reply)}, "prompt_eval_count": 8, "eval_count": 4},
        )

    gateway = Gateway(
        Capability(
            provider="ollama",
            model="qwen2.5:1.5b",
            revision="mock",
            structured="schema",
            context_limit=16384,
            output_limit=512,
        ),
        Quota(
            Limits(
                attempts=1,
                rpm=10,
                tpm=16000,
                input_tpm=16000,
                output_tpm=1000,
                tokens=16000,
                timeout=1,
                retries=0,
            )
        ),
        mode="mock",
        transport=transport,
    )
    request = TurnRequest(
        task="fixture",
        system="Return a structured reply.",
        input=json.dumps(ep.port.view()),
        max_output=256,
        data_class="synthetic_public",
    )
    response = ep.tools.ledger.call_model(gateway, request, Reply)
    assert gateway.events[0]["mode"] == "mock"
    assert not ep.port.submit(response.value)
    assert ep.port.submit(response.value)
    scored = score_episode(ep)
    assert scored["cost"]["model_calls"] == 1 and scored["cost"]["physical_http"] == 0
    assert scored["strict_success"] == 0
