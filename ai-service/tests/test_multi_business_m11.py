"""M11 offline wiring controls. Provider HTTP is replaced with a recording stub."""

import io
import json
from email.message import Message
from time import monotonic
from typing import ClassVar
from urllib.error import HTTPError

import pytest
from pydantic import SecretStr

from app.llm_gateway import GatewayError
from app.multi_business.tools import RunLedger
from research.multi_business.baselines.g_model import ModelFailure
from research.multi_business.m11 import provider
from research.multi_business.m11.catalog import volume_ml
from research.multi_business.m11.planner import CASES, DevelopmentPlanner
from research.multi_business.m11.runner import SCHEDULE, execute, fingerprint


def test_volume_is_from_labeled_option_with_units():
    assert volume_ml({"option1Name": "Size"}, {"sku": "TEST-50", "option1Value": "0,03 l"}) == 30
    assert volume_ml({"option1Name": "Size"}, {"sku": "TEST-50"}) is None
    assert (
        volume_ml(
            {"option1Name": "Size", "option2Name": "Dung tích"},
            {"option1Value": "30ml", "option2Value": "50 ml"},
        )
        is None
    )


def test_mock_matrix_schema_tools_and_resume_without_external_calls(tmp_path):
    db = provider.Checkpoint(tmp_path / "offline.db", fingerprint(), "mock")
    first = execute(db, "mock", "pilot")
    assert len(first["trace_rows"]) == len(SCHEDULE) == 12
    assert len(first["pairs"]) == 6 and not first["missing"]
    assert not first["attempts"]
    assert all(c["score"]["strict_success"] == 1 for c in first["trace_rows"].values())
    assert all(
        c["model_mode"] == "mock" and c["observations"] for c in first["trace_rows"].values()
    )
    assert execute(db, "mock", "pilot") == first


def test_unknown_dispatch_and_shared_cap_survive_reopen(tmp_path):
    path = tmp_path / "only.db"
    db = provider.Checkpoint(path, "p", "mock")
    cap = {"requests": 1, "rpm": 30, "tpm": 8000, "daily_units": 20000}
    db.start("p")
    n = db.reserve("p", "pilot", 100, 100, cap)
    db = provider.Checkpoint(path, "p", "mock")
    assert db.sessions() == {"p": None}
    with pytest.raises(GatewayError, match="uncertain_request_no_retry"):
        db.reserve("p", "pilot", 100, 100, cap)
    db.finish(n, {"http_status": 503})
    with pytest.raises(GatewayError, match="m11_request_budget"):
        db.reserve("p", "pilot", 100, 100, cap)
    assert len(db.attempts()) == 1


def test_account_gate_refuses_without_console_evidence(tmp_path):
    with pytest.raises(provider.AdmissionError, match="account_free_plan_and_model_limits_missing"):
        provider.account_settings(None, tmp_path / "unused")


def test_forbidden_receipt_keeps_only_recognized_code():
    headers = Message()
    headers["Content-Type"] = "application/json"
    body = {
        "error": {
            "code": "model_permission_blocked_project",
            "type": "permissions_error",
            "message": "not part of the receipt",
        }
    }
    response = HTTPError(
        "https://api.groq.com", 403, "Forbidden", headers, io.BytesIO(json.dumps(body).encode())
    )
    assert provider.forbidden_diagnostic(response) == {
        "response_format": "json",
        "cloudflare_response": False,
        "provider_error_code": "model_permission_blocked_project",
        "provider_error_type": "permissions_error",
    }


def test_live_gateway_wire_schema_and_receipt_without_network(monkeypatch, tmp_path):
    recorded = []

    class Response(io.BytesIO):
        status = 200
        headers: ClassVar[dict] = {
            "x-request-id": "req_wire_stub",
            "x-ratelimit-remaining-tokens": "6500",
        }
        read1 = io.BytesIO.read

    class Opener:
        def open(self, request, timeout):
            assert request.full_url == provider.URLS["groq"]
            assert request.get_header("User-agent") == "GlowUp-M11-Development/2.0"
            assert 0 < timeout <= 8
            data = json.loads(request.data)
            recorded.append(data)
            return Response(
                json.dumps(
                    {
                        "model": provider.MODEL,
                        "system_fingerprint": "fp_wire_stub",
                        "usage": {"prompt_tokens": 100, "completion_tokens": 20},
                        "choices": [
                            {
                                "finish_reason": "stop",
                                "message": {
                                    "content": json.dumps(
                                        {
                                            "query": "kem dưỡng",
                                            "size": 30,
                                            "store": "A",
                                            "goals": ["product", "stock"],
                                        }
                                    )
                                },
                            }
                        ],
                    }
                ).encode()
            )

    monkeypatch.setattr(provider, "build_opener", lambda *_: Opener())
    db = provider.Checkpoint(tmp_path / "wire.db", "p", "mock")
    db.start("p")
    account = {
        "requests": 4,
        "rpm": 3,
        "tpm": 8000,
        "daily_units": 20000,
        "expires": "2099-01-01T00:00:00+00:00",
    }
    gateway = provider.MeasuredGateway(account, SecretStr("test-no-network"), db, "p", "pilot")
    planner = DevelopmentPlanner(gateway, RunLedger(), monotonic() + 10)
    context = {
        "messages": [CASES["cards"]["D1"]["message"]],
        "host_labels": {"stores": ["A"], "orders": ["hôm qua"]},
        "previous_plan": None,
        "observations": [],
        "failure": None,
    }
    intent = planner.plan(context)
    assert intent.size == 30 and intent.query == "kem dưỡng"
    net_input = json.loads(recorded[0]["messages"][1]["content"])
    assert net_input["messages"] == context["messages"]
    assert "gold" not in net_input and "selection" not in net_input
    assert recorded[0]["response_format"]["type"] == "json_schema"
    (attempt,) = db.attempts()
    assert attempt["valid"] and attempt["mode"] == "live"
    assert attempt["usage"] == {"input_tokens": 100, "output_tokens": 20}
    assert attempt["request_id"] == "req_wire_stub" and attempt["fingerprint"] == "fp_wire_stub"
    with pytest.raises(ModelFailure, match="unapproved_test_dialogue"):
        planner.plan({**context, "messages": ["unregistered dialogue"]})
    assert len(recorded) == len(db.attempts()) == 1
    planner.plan(context)
    planner.plan(context)
    assert len(recorded) == len(db.attempts()) == 3
    assert sum(a["reserved_units"] for a in db.attempts()) > account["tpm"]
