import hashlib
import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from urllib.error import HTTPError

import pytest
from pydantic import ValidationError

from app import llm_gateway
from app.agent_runtime import AgentRuntime
from app.llm_gateway import Gateway, GatewayError, Limits, Quota, Reply, TurnRequest, wire
from app.models import ExecutionBudget
from app.routing_planning import PlannerConfig, parse_model
from app.run_store import RunStore
from app.slot_wire import (
    DescribedSlotWire,
    ResolvedSlotWire,
    SlotMappingError,
    SlotWire,
    from_domain,
    mentioned_catalog_skus,
    to_domain,
)
from research import gate_b_probes
from research.gate_b_probes import (
    CATALOG,
    DESCRIBED,
    NAMED_SKU,
    NAMED_SKU_DIAGNOSTIC,
    RESOLVED,
    ROLE_STORE,
    ROLE_STORE_DIAGNOSTIC,
    SKU_ROUTER,
    SKU_ROUTER_FULL,
    capability,
    evaluate_content,
    filtered_reply,
    plan,
    replay,
    requests,
)
from research.llm_baselines import SlotDecision, SlotProposal, query
from research.phase4e import projected

LIMITS = Limits(
    attempts=3,
    rpm=3,
    tpm=30000,
    input_tpm=28000,
    output_tpm=2000,
    tokens=30000,
    timeout=2,
    retries=0,
)


def golden(expected):
    return {
        "intent": expected["intent"],
        "target": expected["target"],
        "store": expected["store"],
        "hard": {
            **expected["hard"],
            "roles": [{"role": k, "quantity": v} for k, v in expected["hard"]["roles"].items()],
            "description": "Extracted hard requirements",
        },
        "soft": {
            **expected["soft"],
            "minimize_price": expected["wire_minimize_price"],
            "description": "Preferences",
        },
        "budget": {**expected["budget"], "description": "Merchandise budget"},
    }


def budget_cases():
    return [
        (request, expected)
        for request, schema, expected in plan("strict-slots")
        if schema is SlotWire
    ]


def check_closed_schema(schema):
    if isinstance(schema, list):
        for child in schema:
            check_closed_schema(child)
    if isinstance(schema, dict):
        if schema.get("type") == "object":
            assert schema["additionalProperties"] is False
            assert set(schema["required"]) == set(schema["properties"])
        for child in schema.values():
            check_closed_schema(child)


def as_record(value):
    return {"content": json.dumps(value, ensure_ascii=False), "finish_reason": "stop"}


def test_wire_gold_roundtrip_and_expanded_budget_semantics():
    cap = capability("slot-wire-v3")
    for request, expected in budget_cases():
        schema_config = wire(cap, request, SlotWire)["response_format"]["json_schema"]
        assert schema_config["strict"] is True
        check_closed_schema(schema_config["schema"])
        value = golden(expected)
        dto = SlotWire.model_validate_json(json.dumps(value))
        mapped = to_domain(dto)
        assert to_domain(from_domain(mapped)) == mapped
        assert mapped.asserted_store == "A"
        assert evaluate_content(as_record(value), SlotWire, expected)["semantic_match"]
        value["soft"]["minimize_price"] = True
        extra = evaluate_content(as_record(value), SlotWire, expected)
        assert extra["raw_schema_valid"] and extra["mapper_valid"]
        assert not extra["semantic_match"]
        assert set(extra["differences"]) == {"soft.minimize_price", "wire_minimize_price"}


def test_role_duplicate_conflict_and_null_empty_distinctions():
    _, expected = budget_cases()[1]
    value = golden(expected)
    hard = value["hard"]
    hard["roles"] = None
    with pytest.raises(SlotMappingError, match="slot_unresolved_collection"):
        to_domain(SlotWire.model_validate_json(json.dumps(value)))
    hard["roles"] = []
    assert to_domain(SlotWire.model_validate_json(json.dumps(value))).parsed.hard.roles == {}
    assert not evaluate_content(as_record(value), SlotWire, expected)["semantic_match"]
    hard["roles"] = [{"role": "rửa", "quantity": 1}, {"role": "RỬA", "quantity": 2}]
    with pytest.raises(SlotMappingError, match="slot_duplicate_role"):
        to_domain(SlotWire.model_validate_json(json.dumps(value)))
    hard["roles"].pop()
    with pytest.raises(SlotMappingError, match="slot_role_units_conflict"):
        to_domain(SlotWire.model_validate_json(json.dumps(value)))
    hard["roles"][0]["quantity"] = "2"
    with pytest.raises(ValidationError) as error:
        SlotWire.model_validate_json(json.dumps(value))
    assert error.value.errors()[0]["loc"] == ("hard", "roles", 0, "quantity")


def test_roundtrip_preserves_present_constraints_and_preferences():
    _, expected = budget_cases()[1]
    value = golden(expected)
    value["hard"].update(avoid="AHA", coupon="PUBLIC")
    value["soft"].update(brand="N", prefer_sku="R2", minimize_price=True)
    value["budget"].update(op="APPROX", tolerance=10000)
    dto = SlotWire.model_validate_json(json.dumps(value))
    mapped = to_domain(dto)
    assert mapped.parsed.hard.avoid == "AHA" and mapped.parsed.hard.coupon == "PUBLIC"
    assert mapped.parsed.soft.minimize_price is True
    assert mapped.parsed.budget.tolerance == 10000
    assert from_domain(mapped) == dto


def test_provider_failure_diagnostic_retains_paths_without_failed_output():
    _, expected = budget_cases()[0]
    invalid = golden(expected)
    invalid["budget"]["amount"] = "private canary"
    reply = filtered_reply(
        400,
        {"error": {"code": "json_validate_failed", "failed_generation": json.dumps(invalid)}},
        schema=SlotWire,
    )
    record = reply["failed_generation_diagnostic"]
    assert record["json_syntax_valid"] is True
    assert record["schema_errors"] == [{"path": ["budget", "amount"], "type": "int_type"}]
    assert "private canary" not in json.dumps(reply)
    assert reply["usage"] is None and reply["finish_reason"] is None


def test_diagnostic_runner_preserves_http_failure_and_permit_bounds(tmp_path, monkeypatch):
    cap = capability("slot-wire-v3")
    planned = requests(cap, "slot-diagnostic")
    key = "offline-test-key"
    permit = llm_gateway.Permit(
        provider="groq",
        model=cap.model,
        revision=cap.revision,
        expires_utc=datetime.now(UTC) + timedelta(minutes=2),
        billing_disabled=True,
        eligibility_verified=True,
        license_reviewed=True,
        data_policy_reviewed=True,
        quota_reference="offline regression fixture",
        limits=Limits(
            attempts=2,
            rpm=30,
            tpm=8000,
            input_tpm=8000,
            output_tpm=8000,
            tokens=9398,
            timeout=2,
            retries=0,
        ),
        approved_wire_hashes={row["wire_hash"] for row in planned},
        credential_sha256=hashlib.sha256(key.encode()).hexdigest(),
    )
    permit_path = tmp_path / "permit.json"
    permit_path.write_text(permit.model_dump_json(), encoding="utf-8")
    output = tmp_path / "evidence.json"
    failed = golden(planned[1]["expected"])
    failed["budget"]["amount"] = "private canary"
    payload = json.dumps(
        {
            "error": {
                "code": "json_validate_failed",
                "failed_generation": json.dumps(failed),
            }
        }
    ).encode()
    clock = [0]
    dispatched = []

    class Opener:
        def open(self, request, timeout):
            dispatched.append((clock[0], hashlib.sha256(request.data).hexdigest()))
            raise HTTPError(request.full_url, 400, "Bad Request", {}, BytesIO(payload))

    monkeypatch.setenv("GROQ_API_KEY", key)
    monkeypatch.setattr(llm_gateway, "monotonic", lambda: clock[0])
    monkeypatch.setattr(
        gate_b_probes, "sleep", lambda seconds: clock.__setitem__(0, clock[0] + seconds)
    )
    monkeypatch.setattr(llm_gateway, "build_opener", lambda *_: Opener())
    gate_b_probes.live(cap, "slot-diagnostic", permit_path, output)

    assert dispatched == [(0, planned[0]["wire_hash"]), (61, planned[1]["wire_hash"])]
    evidence = output.read_text(encoding="utf-8")
    assert key not in evidence and "private canary" not in evidence
    report = json.loads(evidence)
    assert [event["http_status"] for event in report["events"]] == [400, 400]
    for row in report["rows"]:
        assert row["started_utc"]
        assert row["gateway_error"] == "http_400"
        assert row["semantic_match"] is None
        assert row["reply"]["failed_generation_diagnostic"]["schema_errors"] == [
            {"path": ["budget", "amount"], "type": "int_type"}
        ]

    invalid = permit.model_copy(update={"approved_wire_hashes": frozenset()})
    permit_path.write_text(invalid.model_dump_json(), encoding="utf-8")
    with pytest.raises(SystemExit, match="match exactly"):
        gate_b_probes.live(cap, "slot-diagnostic", permit_path, tmp_path / "denied.json")
    assert len(dispatched) == 2


def gateway_for(raw, revision="slot-wire-v3"):
    def transport(_url, _headers, body, _timeout):
        sent = json.loads(body)
        assert sent["response_format"]["json_schema"]["schema"]
        return Reply(
            200,
            {
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {
                            "content": raw,
                            "reasoning": "not part of the response JSON",
                        },
                    }
                ]
            },
        )

    return Gateway(capability(revision), Quota(LIMITS), mode="replay", transport=transport)


def test_runtime_parser_rejects_duplicate_members_before_projection():
    _, expected = budget_cases()[0]
    raw = json.dumps(golden(expected), ensure_ascii=False)
    request = TurnRequest(
        task="slots", input="Public synthetic slots", system="Parse", max_output=512
    )
    assert parse_model(gateway_for(raw), request, expected_store="A").budget.op == "LT"
    duplicate = raw.replace('"amount": 360000', '"amount": 360000, "amount": 370000')
    with pytest.raises(GatewayError, match="invalid_structure"):
        parse_model(gateway_for(duplicate), request, expected_store="A")
    with pytest.raises(GatewayError, match="slot_store_mismatch"):
        parse_model(gateway_for(raw), request, expected_store="B")


@pytest.mark.parametrize("revision", ["slot-wire-v3", RESOLVED, CATALOG, DESCRIBED, ROLE_STORE])
def test_agent_runtime_uses_v3_wire_with_the_existing_confirmation_boundary(
    tmp_path, manifest, task, revision
):
    session, body, _ = projected(manifest, task("U18"))
    _, expected = budget_cases()[0]
    raw = json.dumps(golden(expected), ensure_ascii=False)
    gateway = gateway_for(
        raw.replace('"amount": 360000', '"amount": 360000, "amount": 370000'), revision
    )
    runtime = AgentRuntime(
        RunStore(tmp_path / "slot.sqlite3"),
        config=PlannerConfig(),
        limits=ExecutionBudget(llm_attempts=1, input_tokens=15000, output_tokens=512),
        fit={},
        gateway=gateway,
    )
    safe_sku = replace(body, slots=None, public_sku="R1", text="private canary")
    result = runtime.start(session, "slot-v3", safe_sku, lambda _: pytest.fail("reader called"))
    assert result.status == "needs_input"
    assert result.budgetUsed["llmAttempts"] == 1
    assert gateway.events[0]["error"] == "invalid_structure"


@pytest.mark.parametrize("arm", ["B0-llm", "B1", "B2"])
@pytest.mark.parametrize("revision", ["slot-wire-v3", DESCRIBED, ROLE_STORE, SKU_ROUTER])
def test_phase3c_query_uses_opt_in_wire_and_mapper(arm, revision):
    _, expected = budget_cases()[1]
    value = golden(expected)
    if arm != "B0-llm":
        value = {"slots": value, "basket_key": "R2*2"}
    if arm == "B2":
        value = {"actions": [], "final": value}
    assert {"B1": SlotProposal, "B2": SlotDecision}.get(arm, SlotWire).model_validate_json(
        json.dumps(value)
    )
    state = SimpleNamespace(
        store="A",
        catalog=(("R2", "rửa"),),
        domain={"R2*2": "basket"},
        allowed=(),
        slots=lambda parsed, pool: (parsed, pool),
    )
    result, _ = query(
        arm,
        state,
        "Public request",
        [{"basket_key": "R2*2"}],
        gateway_for(json.dumps(value), revision),
        1,
        512,
        "synthetic_public",
    )
    assert result.budget.op == "LE"
    assert result.hard.units == 2
    assert result.hard.roles == {"rửa": 2}


def test_v2_controls_keep_exact_wire_hashes_and_replay():
    results = Path(__file__).resolve().parents[2] / (
        "docs/ai-agent/03-baseline/3f-baseline-hardening/results"
    )
    historical = json.loads((results / "gate-b-revised-permit-plan.json").read_bytes())
    assert "slot_contract" not in capability("phase3c-action-contract-v2").model_dump()
    assert capability("slot-wire-v3").model_dump()["slot_contract"] == "slot-wire-v3"
    current = requests(capability("slot-wire-v3"), "strict-slots")
    old = {row["probe"]: row["wire_hash"] for row in historical["rows"]}
    assert [row["wire_hash"] == old[row["probe"]] for row in current] == [
        False,
        False,
        True,
        True,
        True,
    ]
    archive = replay(results / "gate-b-revised-pilot.json")
    controls = [row for row in archive["rows"] if row["probe"] in {"lookup", "tool", "quote"}]
    assert len(controls) == 3
    assert all(row["matches_recorded_gateway_error"] and row["semantic_match"] for row in controls)


def test_resolved_profile_matches_budget_gold_and_preserves_control_hashes():
    cases = plan("strict-slots-resolved")
    cap = capability(RESOLVED)
    for request, schema, expected in cases[:2]:
        assert schema is ResolvedSlotWire
        check_closed_schema(wire(cap, request, schema)["response_format"]["json_schema"]["schema"])
        value = golden(expected)
        assert evaluate_content(as_record(value), schema, expected)["semantic_match"]
        value["hard"]["roles"] = None
        invalid = evaluate_content(as_record(value), schema, expected)
        assert invalid["raw_schema_valid"] is False
    current = requests(cap, "strict-slots-resolved")
    historical = requests(capability("phase3c-action-contract-v2"), "revised")
    assert [row["wire_hash"] for row in current[2:]] == [row["wire_hash"] for row in historical[2:]]


def test_descriptions_profile_preserves_conflicting_hard_constraints_and_control_hashes():
    block = "strict-slots-catalog-descriptions"
    cap = capability(DESCRIBED)
    case, schema, expected = plan(block)[0]
    assert schema is DescribedSlotWire
    assert "description in hard, soft, and a non-null budget" in case.system
    strict_schema = wire(cap, case, schema)["response_format"]["json_schema"]
    assert strict_schema["strict"]
    check_closed_schema(strict_schema["schema"])
    value = golden(expected)
    value["soft"]["description"] = ""
    rejected = evaluate_content(as_record(value), schema, expected)
    assert rejected["raw_schema_valid"] is False
    value["soft"]["description"] = "none"
    assert evaluate_content(as_record(value), schema, expected)["semantic_match"]
    value["hard"]["units"] = 1
    mapped = to_domain(schema.model_validate_json(json.dumps(value)))
    assert mapped.parsed.hard.units == 1
    assert mapped.parsed.hard.roles == {"rửa": 1, "dưỡng": 1}
    old = requests(capability(CATALOG), "strict-slots-catalog")
    new = requests(cap, block)
    assert [p["wire_hash"] == q["wire_hash"] for p, q in zip(old, new, strict=True)] == [
        False,
        False,
        True,
        True,
        True,
    ]


def test_role_store_pilot_keeps_original_assertions_and_rejects_sku_roles():
    cap = capability(ROLE_STORE)
    for request, schema, expected in plan(ROLE_STORE_DIAGNOSTIC):
        assert '"ở X" hoặc "tại X"' in request.system
        strict = wire(cap, request, schema)["response_format"]["json_schema"]
        assert strict["strict"] is True
        check_closed_schema(strict["schema"])
        value = golden(expected)
        assert evaluate_content(as_record(value), schema, expected)["semantic_match"] is True
        value["store"] = None
        absent = evaluate_content(as_record(value), schema, expected)
        assert absent["raw_schema_valid"] is True and absent["semantic_match"] is False
        assert absent["differences"] == {"store": {"actual": None, "expected": "A"}}
        value["hard"]["roles"][0]["role"] = "R1"
        bad_role = evaluate_content(as_record(value), schema, expected)
        assert bad_role["raw_schema_valid"] is False


def test_sku_selector_checks_user_utterance_and_keeps_original_wire_contract():
    catalog = (("R2", "rửa"), ("D1", "dưỡng"))
    assert mentioned_catalog_skus("R20, xR2, D1-extra", catalog) == ()
    assert mentioned_catalog_skus("Cần r2 và D1", catalog) == ("D1", "R2")
    messages = {"utterance": "Cần một chai rửa.", "retrieved_catalog": [{"sku": "R2"}]}
    assert mentioned_catalog_skus(json.dumps(messages), catalog) == ()
    followup = requests(capability(NAMED_SKU), NAMED_SKU_DIAGNOSTIC)
    assert [row["probe"] for row in followup] == ["inclusive"]
    routed = requests(capability(SKU_ROUTER), SKU_ROUTER_FULL)
    strict = requests(capability(ROLE_STORE), ROLE_STORE_DIAGNOSTIC)[0]
    inclusive = requests(capability(CATALOG), "strict-slots-catalog")[1]
    assert routed[0] == strict and routed[1] == inclusive
    assert followup[0]["wire_hash"] != inclusive["wire_hash"]
    assert followup[0]["expected"] == inclusive["expected"]
