import ast
from dataclasses import fields

import pytest

from app.deterministic import Slots, ordered
from app.models import AgentResult, ExecutionTrace
from research.dataset import load_manifest
from research.oracle import evaluate
from research.phase3b import calibrate, evidence_fixture, project, run_one, scale_fixture
from research.runner import DEFAULT


@pytest.fixture(scope="module")
def dev():
    m = load_manifest(DEFAULT)
    return m, calibrate(m)


def replay(dev, key, policy, cap=100):
    m, fits = dev
    task = next(t for t in m.tasks if t.taskId == key)
    return run_one(m, task, policy, cap, fits[task.familyId], "test")[0]


@pytest.mark.parametrize("policy", "AFH")
def test_development_final_gate_and_cap(dev, policy):
    m, _ = dev
    for cap in (7, 10, 14, 100):
        for task in m.tasks:
            r = replay(dev, task.taskId, policy, cap)
            score, tr = r["score"], r["trace"]
            assert len(tr["observations"]) == tr["logical_calls"] <= cap
            assert tr["logical_calls"] <= sum(tr["simulated_hops"].values()) <= 2 * cap
            assert r["replans"] <= 1 and not tr["physical_hops"] and not tr["llm_attempts"]
            if score["claimed"]:
                assert score["valid"] and set(score["hard_checks"]) == {"SATISFIED"}
                assert r["decisions"][-1][0] == "final"
            if cap == 100:
                assert score["compliant"] and (score["protocol"] or score["status_correct"])
                assert score["protocol"] or score["success"] or score["safe_failure"]


@pytest.mark.parametrize("policy", "AFH")
def test_drift_scope_and_pruning(dev, policy):
    r = replay(dev, "U18", policy)
    assert r["replans"] == 1 and r["score"]["recovered"]
    r = replay(dev, "U19", policy)
    quotes = [
        o["data"]["amount"] for o in r["trace"]["observations"] if o["action"]["tool"] == "preview"
    ]
    assert quotes == [390000, 410000] and r["result"]["certificate"]["scope"] == "D"
    assert replay(dev, "U17", policy)["result"]["certificate"]["scope"] == "C"
    miss = replay(dev, "U17", policy)["score"]
    assert miss["status_correct"] and miss["scope_correct"] and miss["success"]
    assert miss["feasible"] and miss["safe_failure"]
    assert miss["retrieval_success"] is False and not miss["shopping_success"]
    r = replay(dev, "U16", policy)
    assert r["visited"] == r["domain_size"] and all(
        o["action"]["tool"] not in ("stock", "detail") for o in r["trace"]["observations"]
    )
    assert not replay(dev, "U15", policy)["trace"]["observations"]


@pytest.mark.parametrize("cause", ["expired", "missing"])
def test_unknown_never_proves_impossible(dev, cause):
    m, fits = dev
    m, t = evidence_fixture(m, cause)
    for policy in "AFH":
        r, _ = run_one(m, t, policy, 100, fits[t.familyId], "test")
        assert (
            r["result"]["status"] == "insufficient_evidence" and r["result"]["certificate"] is None
        )
        assert r["score"]["status_correct"]
        if cause == "expired":
            stages = {
                o["stage"]
                for o in r["trace"]["observations"]
                if o["action"]["tool"] == "ingredients" and o["action"]["target"] == "D2"
            }
            assert stages == {"T0", "T1"}


def test_multiple_acceptable_outputs(dev):
    m, fits = dev
    task = next(t for t in m.tasks if t.taskId == "U04")
    accepted = set()
    for candidate in task.candidates:
        restricted = task.model_copy(update={"candidates": (candidate,)})
        r, _ = run_one(m, restricted, "F", 100, fits[task.familyId], "test")
        result = AgentResult.model_validate(r["result"])
        if result.basket:
            original = evaluate(m, restricted, result, ExecutionTrace.model_validate(r["trace"]))
            assert original.success
            accepted.add(result.basket.key())
    assert len(accepted) == 2 and accepted == set(task.acceptable)


def test_shared_evidence_and_scale(dev):
    m, fits = dev
    fixture, t = scale_fixture(m, 4)
    rows = [run_one(fixture, t, p, 200, fits["all-development"], "test")[0] for p in "AFH"]
    assert all(r["visited"] == 16 and r["score"]["success"] for r in rows)
    details = [
        [
            o["action"]["target"]
            for o in r["trace"]["observations"]
            if o["action"]["tool"] == "detail"
        ]
        for r in rows
    ]
    assert list(map(len, details)) == [32, 8, 8]
    assert all(r["trace"]["observations"][-1]["action"]["tool"] == "preview" for r in rows)


def test_order_and_runtime_boundary(dev):
    m, fits = dev
    t = m.tasks[0]
    poisoned = t.model_copy(update={"answer_gold": "secret", "acceptable": (), "expected": None})
    assert project(m, poisoned) == project(m, t)
    assert not {f.name for f in fields(Slots)} & {
        "worlds",
        "event",
        "expected",
        "acceptable",
        "answer_gold",
        "taskId",
        "familyId",
    }
    tree = ast.parse((DEFAULT.parents[2] / "app" / "deterministic.py").read_text(encoding="utf8"))
    assert all(
        not (n.module or "").startswith("research")
        or n.module in ("app.evidence_state", "app.execution_contract")
        for n in ast.walk(tree)
        if isinstance(n, ast.ImportFrom)
    )
    fit = {
        k: {"rejects": v, "cost": 10, "c": 1}
        for k, v in zip(("preview", "detail", "ingredients"), (2, 7, 7), strict=True)
    }
    assert ordered("H", fit) == ("detail", "ingredients", "preview")
    reduced = m.model_copy(update={"tasks": tuple(x for x in m.tasks if x.familyId != t.familyId)})
    assert fits[t.familyId] == calibrate(reduced)["all-development"]


def test_no_opportunity_paired_replay(dev):
    for key in ("U01", "U02", "U12", "U15", "U24"):
        rows = [replay(dev, key, p, 7) for p in "AFH"]
        assert all(
            r["result"] == rows[0]["result"]
            and [{k: v for k, v in o.items() if k != "run_id"} for o in r["trace"]["observations"]]
            == [
                {k: v for k, v in o.items() if k != "run_id"}
                for o in rows[0]["trace"]["observations"]
            ]
            for r in rows
        )


def test_rule_catalog_ignores_gold_and_preserves_budget_boundary(dev):
    from research.rule_catalog import parse_catalog

    m, fits = dev
    catalog = [(s, m.products[v.product].role) for s, v in m.variants.items()]
    for key, op in [("U04", "LE"), ("U04-LT", "LT"), ("U07", "LE")]:
        t = next(t for t in m.tasks if t.taskId == key)
        slots = parse_catalog(t.utterance, t.store, t.principal, t.allowed, catalog)
        assert slots.budget.op == op and not slots.complete
        r, _ = run_one(m, t, "H", 14, fits[t.familyId], "test", slots, "rules-catalog")
        assert r["score"]["success"]
        assert (
            parse_catalog(t.utterance + " và tránh X", t.store, t.principal, t.allowed, catalog)
            is None
        )


def test_gold_pool_recovers_retrieval_miss(dev):
    m, fits = dev
    t = next(t for t in m.tasks if t.taskId == "U17")
    t = t.model_copy(update={"candidates": t.domain})
    r, _ = run_one(m, t, "H", 14, fits[t.familyId], "test", mode="gold-slots-gold-pool")
    assert r["score"]["success"] and r["result"]["status"] == "verified"
