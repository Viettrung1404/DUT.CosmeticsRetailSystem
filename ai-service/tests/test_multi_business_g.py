import json

import pytest

from app.llm_gateway import Reply
from research.multi_business.baselines.g_model import INPUT_CAP, mock_gateway
from research.multi_business.baselines.g_run import row, run
from research.multi_business.pilot.session import load

CARDS, WORLD = load()
C = {c["family"]: c for c in CARDS}


@pytest.mark.parametrize("family", list(C))
@pytest.mark.parametrize("variant", [False, True])
def test_raw_mock_executes_every_development_cell(family, variant):
    result = row(C[family], WORLD, changed=variant)
    assert result["score"]["strict_success"] == 1
    assert result["classification"]["primary"] is None
    assert result["model_usage"] and all(
        i["mode"] == "mock" and i["reserved_input"] <= INPUT_CAP for i in result["model_usage"]
    )
    first = result["model_contexts"][0]
    assert first["messages"] == (C[family]["message"],)
    assert first["previous_plan"] is None and first["observations"] == []
    assert set(first) == {"messages", "host_labels", "previous_plan", "observations", "failure"}
    assert result["initial_plan"]["dag"] and result["initial_plan"]["trigger"] == "model"


def test_field_scoped_dag_reuses_product_when_sku_changes():
    result = row(C["D1"], WORLD, changed=True)
    decisions = [s for s in result["steps"] if s["node"] == "availability"]
    assert len(decisions) == 2 and all(s["decision"] == "execute" for s in decisions)
    assert decisions[0]["inputs"][0] == decisions[1]["inputs"][0]
    assert decisions[0]["inputs"][1] != decisions[1]["inputs"][1]
    assert (
        sum(o["tool"] == "detail" for o in result["observations"]) == 2
    )  # two products from top-k
    assert any(s["node"][0] == "detail" and s["decision"] == "reuse" for s in result["steps"])
    obs = result["model_contexts"][-1]["observations"]
    assert any(
        o["tool"] == "availability" and o["observed_at"] and o["requested"]["variant_id"]
        for o in obs
    )


def test_scope_reuse_on_budget_and_line_change():
    buy = row(C["B2"], WORLD, changed=True)
    modes = [s["decision"] for s in buy["steps"] if s["node"] == "H"]
    assert modes == ["execute", "reuse"]
    assert "Trong ngân sách" in buy["reply"]["answer"]
    sale = row(C["P2"], WORLD, changed=True)
    assert sum(o["tool"] == "eligibility" for o in sale["observations"]) == 1
    line = [s["inputs"][1] for s in sale["steps"] if s["node"] == "line"]
    assert len(set(line)) == 2


def test_hidden_price_refresh_without_leaking_event():
    result = row(C["B2"], WORLD, changed=False, control="hidden_price")
    assert result["score"]["strict_success"] == 1
    assert len(result["messages"]) == 1
    assert [s["decision"] for s in result["steps"] if s["node"] == "H"] == ["execute", "refresh"]


def test_repair_uses_failure_and_still_preserves_initial_plan():
    g = mock_gateway()
    original = g.transport
    attempts = []

    def transport(url, headers, body, timeout):
        context = json.loads(json.loads(body)["messages"][-1]["content"])
        response = original(url, headers, body, timeout)
        attempts.append(context)
        if len(attempts) != 1:
            return response
        data = json.loads(response.data["message"]["content"])
        data["query"] = "truy vấn không tồn tại"
        return Reply(200, {**response.data, "message": {"content": json.dumps(data)}})

    g.transport = transport
    result = row(C["D1"], WORLD, changed=True, gateway=g)
    assert attempts[1]["failure"]["category"] == "candidate_retrieval"
    assert result["initial_plan"]["intent"]["query"] == "truy vấn không tồn tại"
    assert result["score"]["strict_success"] == 1


def test_initial_plan_round_trip_replay_and_mismatch():
    first = row(C["P1"], WORLD, changed=True)
    artifact = json.loads(json.dumps(first["initial_plan"]))
    replay = row(C["P1"], WORLD, changed=True, replay=artifact)
    assert replay["initial_plan"]["trigger"] == "replay"
    assert replay["score"]["strict_success"] == first["score"]["strict_success"]
    assert len(replay["model_usage"]) + 1 == len(first["model_usage"])
    artifact["dag"] = []
    invalid = row(C["P1"], WORLD, changed=True, replay=artifact)
    assert invalid["score"]["strict_success"] == 0 and invalid["score"]["error"] == "ValueError"


def test_checkpoint_reuses_first_terminal_result_and_guards_scope(tmp_path):
    db = tmp_path / "g.sqlite"
    result = run(db, families=["D1"])
    resumed = run(db, families=["D1"])
    assert result["executed_cells"] == 2 and resumed["reused_cells"] == 2
    assert result["cells"] == resumed["cells"]
    with pytest.raises(ValueError, match="fingerprint"):
        run(db, families=["D2"])
