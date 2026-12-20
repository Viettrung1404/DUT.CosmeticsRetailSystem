import json
from copy import deepcopy

import pytest

from research.multi_business.scope.diagnostics import NAMES, run_diagnostics
from research.multi_business.scope.replay import run
from research.multi_business.scope.support import SupportBook


@pytest.fixture(scope="module")
def diagnostics():
    return run_diagnostics()


@pytest.mark.parametrize("name", NAMES)
def test_s_equals_full_recompute_on_fixed_snapshots(diagnostics, name):
    arms = diagnostics[name]
    for s, f in zip(arms["S"]["rounds"], arms["F"]["rounds"], strict=True):
        assert (s["facts"], s["error"]) == (f["facts"], f["error"])


def test_scope_changes_read_only_relevant_sources(diagnostics):
    tools = lambda name, index=1: [
        o["tool"] for o in diagnostics[name]["S"]["rounds"][index]["observations"]
    ]
    assert tools("same_product_sku") == ["availability"]
    assert tools("different_product") == ["search", "detail", "availability"]
    assert tools("store_change") == ["availability"]
    assert tools("announced_stock") == ["availability"]
    assert tools("unrelated_change") == []
    changed = diagnostics["announced_stock"]["S"]["rounds"][1]
    assert any(f["goal"] == "stock" and f["value"] == 4 for f in changed["support"])
    assert next(f for f in changed["support"] if f["goal"] == "product")["decision"] == "keep"
    switched = diagnostics["different_product"]["S"]["rounds"][1]
    assert all(f["decision"] == "compute" for f in switched["support"])
    assert switched["support"][-1]["depends"] == ("product",)


def test_return_to_a_keeps_evidence_and_g_is_not_weakened(diagnostics):
    r = diagnostics["return_to_a"]
    assert r["G"]["rounds"][-1]["observations"] == r["S"]["rounds"][-1]["observations"] == []
    assert r["F"]["rounds"][-1]["observations"]
    support = r["S"]["rounds"][-1]["support"]
    stock = next(f for f in support if f["goal"] == "stock")
    assert stock["decision"] == "reactivate"
    assert (
        stock["refs"]
        == next(f for f in r["S"]["rounds"][0]["support"] if f["goal"] == "stock")["refs"]
    )


def test_parallel_baskets_are_isolated(diagnostics):
    rounds = diagnostics["two_baskets"]["S"]["rounds"]
    assert rounds[1]["facts"] == rounds[-1]["facts"]
    assert rounds[-1]["observations"] == []
    assert rounds[-1]["support"][0]["branch"] == "right"
    assert rounds[-1]["support"][0]["decision"] == "keep"
    assert rounds[2]["support"][0]["branch"] == "left"
    assert rounds[0]["facts"] != rounds[2]["facts"]


def test_quantity_above_known_stock_preserves_stock_and_blocks_purchase(diagnostics):
    r = diagnostics["known_stock_quantity"]["S"]["rounds"]
    assert r[0]["label"] == "observed_stock_three" and r[0]["support"][-1]["value"] == 3
    assert r[2]["error"] == "no_match_within_candidates" and r[2]["facts"] == []
    assert r[2]["support"] == [
        {"branch": "left", "decision": "unconfirmed", "reason": "no_match_within_candidates"}
    ]
    assert r[-1]["facts"] == r[0]["facts"] and r[-1]["observations"] == []


def test_missing_or_superseded_support_cannot_reactivate_stock():
    from research.multi_business.baselines.g_plan import Intent, compile_plan
    from research.multi_business.pilot.session import Episode, load
    from research.multi_business.scope.replay import make_agent

    cards, fixture = load()
    ep = Episode(cards[0], deepcopy(fixture))
    ep.phase = 1
    agent = make_agent("S", ep)
    p = Intent(query="kem dưỡng", goals=("product", "stock"), size=30, store="A")
    agent.dependencies = {n["name"]: n["depends"] for n in compile_plan(p)}
    claims = agent.evaluate(p)
    stock = next(c for c in claims if c["goal_id"] == "stock")
    book = SupportBook()
    params = {"product": (p.query,), "stock": (p.query,)}
    stale = {stock["evidence_refs"][-1]}
    verdict = book.update("g", claims, agent.observations, stale, params, agent.principal, set())
    assert verdict[-1]["status"] == "unknown" and verdict[-1]["reason"] == "unsupported_claim"
    verdict = book.update(
        "g",
        [stock | {"store_id": "other-store"}],
        agent.observations,
        set(),
        params,
        agent.principal,
        set(),
    )
    assert verdict[-1]["status"] == "unknown"


def test_compare_replay_matrix_and_checkpoint(tmp_path):
    db = tmp_path / "pair.sqlite"
    first = run(db)
    assert first["executed_cells"] == 42 and len(first["comparisons"]) == 14
    assert all(
        v["semantic_S_F"] and v["strict"] == {"G": 1, "S": 1, "F": 1}
        for v in first["comparisons"].values()
    )
    bad = [r for name, r in first["cells"].items() if "/fault/" in name]
    assert len(bad) == 6 and all(len(r["plans"]) > 1 for r in bad)
    for key in first["comparisons"]:
        matched = [r for name, r in first["cells"].items() if f"/{key}/" in name]
        assert len({json.dumps(r["initial_plan"], sort_keys=True) for r in matched}) == 1
        assert all(r["runtime_ns"]["wall"] > 0 and r["runtime_ns"]["planner"] > 0 for r in matched)
        assert next(r for r in matched if r["arm"] == "S")["runtime_ns"]["claim_support"] > 0
    again = run(db)
    assert again["reused_cells"] == 42 and not again["executed_cells"]
    assert again["cells"] == first["cells"]
