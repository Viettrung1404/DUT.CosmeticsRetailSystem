import json
from datetime import UTC, datetime, timedelta
from io import BytesIO
from types import SimpleNamespace

import pytest

from app import llm_gateway
from research.gate_b_autonomous import tokens
from research.gate_b_development import (
    OUT,
    Checkpoint,
    ContinuedCellGateway,
    Dispatch,
    digest,
    qualify_pilot,
    rate_delayed_cells,
    read,
    write_json,
)
from research.gate_b_probes import (
    ACTION_HINT,
    BUDGET_DIAGNOSTIC,
    BUDGET_FULL,
    BUDGET_SLOTS,
    DESCRIBED,
    GROUNDED,
    ROLE_STORE,
    SKU_ROUTER,
    capability,
    plan,
    requests,
)
from research.llm_baselines import (
    AdaptiveSlotDecision,
    DescribedSlotDecision,
    role_scoped_envelopes,
)
from research.phase3b import calibrate
from research.phase3c import run

RATES = {
    "x-ratelimit-limit-requests": "1000",
    "x-ratelimit-limit-tokens": "8000",
    "x-ratelimit-remaining-requests": "998",
    "x-ratelimit-remaining-tokens": "8000",
}


def test_development_dispatch_replays_recorded_attempt_without_network(tmp_path, monkeypatch):
    request, schema, _ = plan("strict-slots-grounded")[2]
    key = "offline-test-key"
    seen = []

    class Opener:
        def open(self, outbound, timeout):
            seen.append(outbound.data)
            raw = {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {
                            "content": json.dumps(
                                {
                                    "intent": "tracking",
                                    "hard": {"description": "tracking"},
                                    "soft": {"description": "none"},
                                }
                            )
                        },
                    }
                ],
                "usage": {"prompt_tokens": 80, "completion_tokens": 10},
            }
            stream = BytesIO(json.dumps(raw).encode())
            stream.status, stream.headers = 200, RATES
            return stream

    now = datetime.now(UTC)
    state = {
        "prior_usage": [],
        "attempts": [],
        "initial_rate_limits": RATES,
        "initial_rate_timestamp": (now - timedelta(minutes=2)).isoformat(),
    }
    path = tmp_path / "dev.json"
    monkeypatch.setenv("GROQ_API_KEY", key)
    monkeypatch.setattr(llm_gateway, "build_opener", lambda *_: Opener())
    dispatch = Dispatch(capability(GROUNDED), state, path, now + timedelta(hours=1), 20000)
    row = dispatch.attempt("B0-llm/2/U01", 1, request, schema)
    assert row["status"] == "finished" and row["response"]["value"]["intent"] == "tracking"
    assert tokens(row["event"], row["reserve"]) == 90
    assert tokens({}, 900, {"usage": {"total_tokens": 90}}) == 90
    assert tokens({}, 900, {"usage": None}) == 900
    assert dispatch.attempt("B0-llm/2/U01", 1, request, schema) == row
    assert len(seen) == 1 and key not in path.read_text(encoding="utf-8")
    with pytest.raises(Checkpoint, match="changed request"):
        dispatch.attempt("B0-llm/2/U01", 1, request.model_copy(update={"input": "changed"}), schema)
    assert len(seen) == 1


@pytest.mark.parametrize("revision", [DESCRIBED, ACTION_HINT, BUDGET_SLOTS, ROLE_STORE, SKU_ROUTER])
def test_descriptions_profile_b2_first_turns_fit_free_plan(manifest, revision):
    fits = calibrate(manifest)
    catalog = tuple(
        (sku, manifest.products[variant.product].role) for sku, variant in manifest.variants.items()
    )
    reserves = []

    class FirstTurn:
        mode = "live"
        capability = capability(revision)
        events = ()

        def call(self, request, schema, **_options):
            if llm_gateway.SENSITIVE.search(request.system + "\n" + request.input):
                raise llm_gateway.GatewayError("privacy_blocked")
            reserve = (
                len(llm_gateway.wire_bytes(self.capability, request, schema))
                + 128
                + request.max_output
            )
            reserves.append(reserve)
            assert "beside slots" in request.system
            assert ('target to ""' in request.system) == (revision != DESCRIBED)
            raise llm_gateway.GatewayError("offline_wire_capture")

    for task in manifest.tasks:
        run(manifest, task, "B2", 2, fits[task.familyId], catalog, gateway=FirstTurn())
    assert len(reserves) == 20
    assert max(reserves) <= 8000


@pytest.mark.parametrize("revision", [ACTION_HINT, ROLE_STORE])
def test_adaptive_b2_preserves_response_constraints_and_replays_observations(
    manifest, task, revision
):
    prior = read(OUT / "gate-b-autonomous-development-action-hint-check.json")["attempts"][0]
    old_pilot = read(OUT / "gate-b-autonomous-05-catalog.json")
    preview = next(row for row in old_pilot["rows"] if row["probe"] == "quote")["parsed_output"]
    slots = next(row for row in old_pilot["rows"] if row["probe"] == "strict")["parsed_output"]
    slots["budget"].update(op="LE", description="tối đa 360k")
    catalog = tuple(
        (sku, manifest.products[variant.product].role) for sku, variant in manifest.variants.items()
    )
    first_schema, adaptive_schema = DescribedSlotDecision, AdaptiveSlotDecision
    slots_name = "DescribedSlotWire"
    if revision == ROLE_STORE:
        roles = tuple(sorted({role for _, role in catalog}))
        _, first_schema, adaptive_schema = role_scoped_envelopes(roles)
        slots_name = "CatalogSlotWire"

    class Replay:
        mode = "replay"
        capability = capability(revision)

        def __init__(self):
            self.events = []

        def call(self, request, schema, **_options):
            body = llm_gateway.wire_bytes(self.capability, request, schema)
            observations = json.loads(request.input)["observations"]
            if not self.events:
                assert schema is first_schema and not observations
                if revision == ACTION_HINT:
                    assert digest(body) == prior["wire_hash"]
                self.events.append(prior["event"])
                return llm_gateway.TurnResponse.model_validate(prior["response"])
            assert schema is adaptive_schema
            assert all(obs["tool"] == "detail" and obs["code"] == 200 for obs in observations[:4])
            compact = schema.model_json_schema()
            assert "title" not in compact
            assert compact["additionalProperties"] is False
            assert (
                compact["$defs"][slots_name]["required"]
                == first_schema.model_json_schema()["$defs"][slots_name]["required"]
            )
            assert len(body) + 128 + request.max_output <= 8000
            self.events.append({"mode": "replay"})
            if len(observations) == 4:
                value = preview
            else:
                assert len(observations) == 5
                assert observations[-1]["tool"] == "preview" and observations[-1]["code"] == 200
                value = {"actions": [], "final": {"slots": slots, "basket_key": "D2+R1"}}
            schema.model_validate_json(json.dumps(value))
            return llm_gateway.TurnResponse(value=value, usage=None, model=self.capability.model)

    case = task("U04")
    row = run(
        manifest, case, "B2", 5, calibrate(manifest)[case.familyId], catalog, gateway=Replay()
    )
    assert row["error"] is None and len(row["gateway"]) == 3
    assert row["pred_fields"]["operator"] == "LE"
    assert [action["tool"] for action in row["actions"]] == ["detail"] * 4 + ["preview"]
    assert all(action["dispatch"] == "accepted" for action in row["actions"])


def test_split_pilot_only_reuses_exact_passed_controls(tmp_path):
    cap = capability(BUDGET_SLOTS)
    expected = requests(cap, BUDGET_FULL)
    files = [
        (tmp_path / "slots.json", BUDGET_DIAGNOSTIC, expected[:2]),
        (tmp_path / "gate-b-autonomous-06-action-hint.json", "controls", expected[2:]),
    ]
    ledger = []
    for path, block, rows in files:
        manifest = path.with_suffix(".manifest.json")
        write_json(manifest, {"rows": rows})
        write_json(
            path,
            {
                "model": cap.model,
                "block": block,
                "rows": [row | {"semantic_match": True, "raw_schema_valid": True} for row in rows],
                "events": [{"http_status": 200, "valid": True} for _ in rows],
            },
        )
        ledger.append(
            {
                "artifact": path.name,
                "status": "finished",
                "manifest_sha256": digest(manifest.read_bytes()),
            }
        )
    slots, controls = (item[0] for item in files)
    _, qualified = qualify_pilot(slots, cap, ledger)
    assert [qualified[row["probe"]]["source"] for row in expected] == [slots.name] * 2 + [
        controls.name
    ] * 3
    report = read(controls)
    report["rows"][0]["wire_hash"] = "changed"
    write_json(controls, report)
    with pytest.raises(SystemExit, match="requires 5/5 exact-wire"):
        qualify_pilot(slots, cap, ledger)


def test_rate_delayed_continuation_replays_exact_prefix_then_dispatches_next_turn():
    cap = capability(GROUNDED)
    request, schema, _ = plan("strict-slots-grounded")[2]
    wire_hash = digest(llm_gateway.wire_bytes(cap, request, schema))
    value = {"intent": "tracking"}
    event = {"http_status": 200, "latency_ms": 800}
    row = {
        "wire_hash": wire_hash,
        "event": event,
        "error": None,
        "response": {"value": value, "usage": None, "model": cap.model},
    }
    delays = {"result": {"status": "budget_exhausted"}, "gateway": [event] * 2}
    slow = delays | {"trace": {"deadline_ms": 20000, "runtime_ns": 33_000_000_000}}
    short = delays | {"trace": {"deadline_ms": 20000, "runtime_ns": 18_000_000_000}}
    assert rate_delayed_cells({"rows": {"B2/5/slow": slow, "B2/5/short": short}}) == ("B2/5/slow",)

    def next_attempt(cell, number, *_):
        assert cell == "B2/5/slow" and number == 3
        return row

    dispatch = SimpleNamespace(cap=cap, wait_ns=0, attempt=next_attempt)
    gateway = ContinuedCellGateway(dispatch, "B2/5/slow", [row, row])
    start = gateway.clock()
    assert gateway.call(request, schema).value == value
    assert gateway.call(request, schema).value == value
    assert gateway.clock() - start >= 1_600_000_000
    assert gateway.call(request, schema).value == value
    invalid = ContinuedCellGateway(dispatch, "B2/5/slow", [row])
    with pytest.raises(Checkpoint, match="differs from the original wire"):
        invalid.call(request.model_copy(update={"input": "different"}), schema)
