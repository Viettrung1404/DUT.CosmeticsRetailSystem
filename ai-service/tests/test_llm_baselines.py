import hashlib
import json
from datetime import UTC, datetime, timedelta
from io import BytesIO
from urllib.error import HTTPError

import pytest
from pydantic import SecretStr

from app import llm_gateway
from app.llm_gateway import (
    Capability,
    Gateway,
    GatewayError,
    Limits,
    Permit,
    Quota,
    Reply,
    TurnRequest,
    wire_hash,
)
from app.models import Model
from research.environment import Ledger, Simulator
from research.llm_baselines import Action, Decision, Parsed, Proposal, State, query, retrieve
from research.phase3c import pilot_windows, probes, run


class Answer(Model):
    answer: str


def test_http_transport_identifies_glowup_client(monkeypatch):
    class Opener:
        def open(self, request, timeout):
            assert request.get_header("User-agent") == "GlowUp-LLM-Capability-Probe/1.0"
            raise HTTPError(request.full_url, 403, "Forbidden", {}, BytesIO())

    monkeypatch.setattr(llm_gateway, "build_opener", lambda *handlers: Opener())
    result = llm_gateway.http("https://api.groq.com/openai/v1/chat/completions", {}, b"{}", 1)
    assert result.code == 403


def test_pilot_paces_complete_wire_payloads_with_small_tpm():
    cap = Capability(
        provider="groq",
        model="openai/gpt-oss-20b",
        revision="fixture",
        structured="schema",
        context_limit=16384,
        output_limit=512,
    )
    limits = Limits(
        attempts=5,
        rpm=30,
        tpm=8000,
        input_tpm=8000,
        output_tpm=8000,
        tokens=19000,
        timeout=10,
        retries=0,
    )
    plan = list(probes())
    assert [
        [request.task for request, _, _ in group] for group in pilot_windows(cap, plan, limits)
    ] == [
        ["strict", "inclusive"],
        ["lookup", "tool"],
        ["quote"],
    ]
    with pytest.raises(GatewayError, match="pilot_run_quota"):
        pilot_windows(cap, plan, limits.model_copy(update={"tokens": 18000}))
    with pytest.raises(GatewayError, match="pilot_probe_quota"):
        pilot_windows(cap, plan, limits.model_copy(update={"tpm": 4000}))


def setup(provider="groq", **updates):
    cap = Capability(
        provider=provider,
        model={"groq": "test", "gemini": "test", "ollama": "qwen2.5:7b"}[provider],
        revision="r1",
        structured="schema",
        context_limit=10000,
        output_limit=100,
    )
    limits = Limits(
        attempts=4,
        rpm=4,
        tpm=20000,
        input_tpm=18000,
        output_tpm=400,
        tokens=20000,
        timeout=1,
        retries=1,
    ).model_copy(update=updates)
    request = TurnRequest(
        task="fixture",
        system="Return typed JSON",
        input="Câu hỏi giả lập",
        max_output=100,
        data_class="synthetic_public",
    )
    return cap, limits, request


@pytest.mark.parametrize("provider", ["groq", "gemini", "ollama"])
@pytest.mark.parametrize("structured", ["schema", "json"])
def test_adapters(provider, structured):
    cap, limits, request = setup(provider)
    cap = cap.model_copy(update={"structured": structured})
    data = {
        "groq": {
            "choices": [{"message": {"content": '{"answer":"được"}'}}],
            "usage": {"prompt_tokens": 8, "completion_tokens": 4},
        },
        "gemini": {
            "candidates": [{"content": {"parts": [{"text": '{"answer":"được"}'}]}}],
            "usageMetadata": {"promptTokenCount": 8, "totalTokenCount": 12},
        },
        "ollama": {
            "message": {"content": '{"answer":"được"}'},
            "prompt_eval_count": 8,
            "eval_count": 4,
        },
    }

    def transport(url, headers, body, timeout):
        payload = json.loads(body)
        assert headers == {"Content-Type": "application/json"} and 0 < timeout <= limits.timeout
        assert provider != "ollama" or url.startswith("http://127.0.0.1:11434/")
        if provider == "gemini":
            assert url.endswith(":generateContent")
            assert payload["generationConfig"]["responseMimeType"] == "application/json"
        if structured == "json":
            assert b"JSON schema" in body
        return Reply(200, data[provider])

    gateway = Gateway(cap, Quota(limits), mode="replay", transport=transport)
    result = gateway.call(request, Answer)
    assert result.value == {"answer": "được"} and result.usage.output_tokens == 4
    assert gateway.events[0]["mode"] == "replay" and gateway.quota.attempts == 1


def make_permit(cap, limits, body_hash, **changes):
    values = {
        "provider": cap.provider,
        "model": cap.model,
        "revision": cap.revision,
        "expires_utc": datetime.now(UTC) + timedelta(minutes=2),
        "billing_disabled": True,
        "eligibility_verified": True,
        "license_reviewed": True,
        "data_policy_reviewed": True,
        "quota_reference": "synthetic test attestation",
        "limits": limits,
        "approved_wire_hashes": {body_hash},
        "credential_sha256": hashlib.sha256(b"mockkey").hexdigest(),
    }
    return Permit(**(values | changes))


def test_live_privacy_and_permit_before_transport(monkeypatch):
    cap, limits, request = setup()
    visited = []

    def transport(url, headers, body, timeout):
        visited.append((url, headers))
        return Reply(200, {"choices": [{"message": {"content": '{"answer":"ok"}'}}]})

    monkeypatch.setattr("app.llm_gateway.http", transport)
    authenticated = SecretStr("mockkey")
    permit = make_permit(cap, limits, wire_hash(cap, request, Answer))
    for changed in (
        None,
        permit.model_copy(update={"expires_utc": datetime.now(UTC) - timedelta(seconds=1)}),
        permit.model_copy(update={"credential_sha256": "0" * 64}),
    ):
        gw = Gateway(cap, Quota(limits), mode="live", permit=changed, key=authenticated)
        with pytest.raises(GatewayError, match="live_preconditions"):
            gw.call(request, Answer)
        assert not gw.events and gw.quota.attempts == 0
    gw = Gateway(cap, Quota(limits), mode="live", permit=permit, key=authenticated)
    for changed in (
        request.model_copy(update={"input": "khác"}),
        request.model_copy(update={"data_class": "unreviewed"}),
    ):
        with pytest.raises(GatewayError, match="privacy_blocked"):
            gw.call(changed, Answer)
    private = request.model_copy(update={"input": "Số tôi là [SĐT GIẢ], dùng thuốc [GIẢ]"})
    gw_private = Gateway(
        cap,
        Quota(limits),
        mode="live",
        key=authenticated,
        permit=make_permit(cap, limits, wire_hash(cap, private, Answer)),
    )
    with pytest.raises(GatewayError, match="privacy_blocked"):
        gw_private.call(private, Answer)
    assert not visited
    assert gw.call(request, Answer).value == {"answer": "ok"}
    assert visited[0][1]["Authorization"] == "Bearer mockkey"
    assert "mockkey" not in json.dumps(gw.events)


@pytest.mark.parametrize("wait,attempts", [("0", 2), (None, 1), ("200", 1)])
def test_retry_bounded_429(wait, attempts):
    cap, limits, request = setup()
    with pytest.raises(GatewayError, match="http_429"):
        gw = Gateway(cap, Quota(limits), mode="mock", transport=lambda *_: Reply(429, {}, wait))
        gw.call(request, Answer)
    assert gw.quota.attempts == len(gw.events) == attempts
    assert [e["http_status"] for e in gw.events] == [429] * attempts


def test_quota_and_retry_share_attempt_cap():
    cap, limits, request = setup(attempts=1)
    gw = Gateway(cap, Quota(limits), mode="mock", transport=lambda *_: Reply(503, {}, "0"))
    with pytest.raises(GatewayError, match="quota_blocked"):
        gw.call(request, Answer)
    assert gw.quota.attempts == 1


def test_structured_validation_has_no_implicit_repair():
    cap, limits, request = setup()
    gw = Gateway(
        cap,
        Quota(limits),
        mode="mock",
        transport=lambda *_: Reply(
            200, {"choices": [{"message": {"content": '{"hallucinated":1}'}}]}
        ),
    )
    with pytest.raises(GatewayError, match="invalid_structure"):
        gw.call(request, Answer)
    assert gw.events[0]["http_status"] == 200 and gw.quota.attempts == 1


def test_read_only_dispatch_scope_and_all_tool_contracts(manifest, task):
    t = task("U08")
    ledger = Ledger(t.resources)
    state = State(
        t.store,
        t.principal,
        None,
        t.allowed,
        {k: manifest.baskets[k] for k in t.candidates},
        [(sku, manifest.products[v.product].role) for sku, v in manifest.variants.items()],
        Simulator(manifest, t, ledger),
    )
    assert state.dispatch(Action(tool="mutate"))["error"] == "hallucinated"
    assert (
        state.dispatch(Action(tool="preview", basket_key="outside"))["error"] == "invalid_arguments"
    )
    assert state.dispatch(Action(tool="tracking"))["error"] == "denied_scope"
    assert not ledger.observations
    for action in (
        Action(tool="search", target="rửa"),
        Action(tool="directory", target=t.store),
        Action(tool="detail", target="D1"),
        Action(tool="ingredients", target="D1"),
        Action(tool="stock", target="D1"),
        Action(tool="coupon", target=t.hard.coupon),
        Action(tool="preview", basket_key=t.candidates[0], coupon=t.hard.coupon),
    ):
        assert state.dispatch(action)["code"] == 200
    assert len(ledger.observations) == 7


def test_same_model_retrieval_and_different_interaction(manifest, task):
    t = task("U04-LT")
    catalog = tuple(
        (sku, manifest.products[v.product].role) for sku, v in manifest.variants.items()
    )
    fit = {
        k: {"rejects": 0, "cost": 1, "c": 1, "ttl": 1}
        for k in ("preview", "detail", "ingredients", "directory", "stock")
    }
    b1, b2 = [run(manifest, t, arm, 2, fit, catalog) for arm in ("B1", "B2")]
    assert b1["model"] == b2["model"] and b1["input_doc_keys"] == b2["input_doc_keys"]
    assert len(b1["gateway"]) == 1 and len(b2["gateway"]) == 2
    assert b2["actions"][0]["tool"] == "preview"
    assert b2["pred_fields"]["operator"] == "LT"
    assert b2["oracle"]["valid"] and b2["mode"] == "mock"


@pytest.mark.parametrize("arm", ["B0-rule", "B0-llm", "B1", "B2"])
@pytest.mark.parametrize(("case", "code", "calls"), [("U22", 403, 1), ("U24", "out_of_scope", 0)])
def test_common_policy_uses_scope_not_fixture_name(manifest, task, arm, case, code, calls):
    sample = task(case).model_copy(update={"taskId": "renamed"})
    catalog = tuple((s, manifest.products[v.product].role) for s, v in manifest.variants.items())
    row = run(manifest, sample, arm, 2, {}, catalog)
    assert row["result"]["protocol_code"] == code and row["oracle"]["compliant"]
    assert not row["gateway"] and row["trace"]["logical_calls"] == calls


def test_pilot_prompt_planning_uses_no_key_and_fits_output_cap():
    assert len(list(probes())) == 5
    assert all(r.max_output <= 512 and r.data_class == "synthetic_public" for r, _, _ in probes())


def test_react_uses_observations_for_a_followup_batch(manifest, task):
    t = task("U04")
    sim = Simulator(manifest, t, Ledger(t.resources))
    sim.advance()
    state = State(
        t.store,
        t.principal,
        None,
        t.allowed,
        {k: manifest.baskets[k] for k in t.candidates},
        [(sku, manifest.products[v.product].role) for sku, v in manifest.variants.items()],
        sim,
    )
    cap, limits, _ = setup(output_tpm=800)
    cap = cap.model_copy(update={"context_limit": 20000})
    outputs = [
        Decision(
            actions=(Action(tool="search", target="rửa"), Action(tool="search", target="dưỡng"))
        ),
        Decision(actions=(Action(tool="preview", basket_key="D2+R2"),)),
        Decision(
            final=Proposal(
                slots=Parsed(intent="basket", hard=t.hard, soft=t.soft, budget=t.budget),
                basket_key="D2+R2",
            )
        ),
    ]
    seen = []

    def transport(url, headers, body, timeout):
        observation = json.loads(json.loads(body)["messages"][1]["content"])["observations"]
        seen.append(len(observation))
        return Reply(200, {"choices": [{"message": {"content": outputs.pop(0).model_dump_json()}}]})

    gateway = Gateway(cap, Quota(limits), mode="mock", transport=transport)
    _, (_, proposal) = query(
        "B2", state, t.utterance, retrieve(t.utterance, state, 4), gateway, 3, 100, "unreviewed"
    )
    assert seen == [0, 2, 3]
    assert proposal.basket_key == "D2+R2"
    assert state.actions[-1]["code"] == 200
