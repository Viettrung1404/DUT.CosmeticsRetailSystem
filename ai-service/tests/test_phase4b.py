import ast
import json
from dataclasses import replace
from pathlib import Path

import pytest

from app.evidence_state import Capacity, action_registry
from app.static_verification import FrozenSelector
from research.phase3b import calibrate, evidence_fixture, run_one
from research.phase4a import session
from research.phase4b import ARTIFACT_4A


@pytest.fixture(scope="module")
def model():
    return json.loads((ARTIFACT_4A / "model.json").read_bytes())


def options(state):
    return tuple(c for c in action_registry(state) if c.eligible)


def test_freeze_survives_observations_stage_and_pruning(manifest, task, model):
    # Synthetic U06 has shared D1. Its scoped label rules out each D1 basket.
    a = session(manifest, task("U06"), 0, ())
    s0 = a.observation_state()
    selector = FrozenSelector(s0, model)
    before = dict(selector.ranks)
    assert before == dict(FrozenSelector(s0, model).ranks)
    assert ("ingredients", "D1") in before
    assert ("ingredients", "D1") not in {c.id for c in options(s0)}
    d1 = next(c for c in options(s0) if c.id == ("detail", "D1"))
    a.execute_check(d1)
    label = next(c for c in options(a.observation_state()) if c.id == ("ingredients", "D1"))
    initial_order = [rank.key for rank in sorted(before.values(), key=lambda r: r.sort_key)]
    a.execute_check(label)
    changed = a.observation_state()
    after = options(changed)
    assert ("stock", "D1") not in {c.id for c in after}
    assert sum(c.available for c in changed.candidates) < sum(c.available for c in s0.candidates)
    selector(changed, after)
    live_keys = {c.id for c in after}
    assert [r[0] for r in selector.log[-1]["order"]] == [
        key for key in initial_order if key in live_keys
    ]

    a.transport.__self__.advance()
    a.stage, a.tick = "T1", 1
    resumed = a.observation_state()
    assert ("ingredients", "D1") in resumed.invalidations
    assert ("ingredients", "D1") in {c.id for c in options(resumed)}
    selector(resumed, options(resumed))
    assert selector.log[-1]["stage"] == "T1"
    assert dict(selector.ranks) == before


def test_late_fallback_ties_and_invalid_estimate(manifest, task, model):
    a = session(manifest, task("U06"), 0, ())
    state = a.observation_state()
    selector = FrozenSelector(state, model)
    quote = next(c for c in options(state) if c.operation == "preview")
    stock = next(c for c in options(state) if c.operation == "stock")
    late_a = replace(stock, id=("stock", "late-a"), candidates=(), attempts=6)
    late_b = replace(quote, id=("preview", "late-b"), candidates=("many", "other"), attempts=1)
    after = replace(state, capacity=Capacity(7, 15, 3, 6), stage="T1")
    assert selector(after, (late_a, late_b)) == late_b
    assert selector.log[-1]["source"] == "late_action"
    assert selector.log[-1]["order"][0][1:3] == (0, 2)
    assert selector(after, (late_b, stock)) == stock
    assert selector(after, (replace(stock, attempts=0), replace(quote, eligible=False))) is None
    assert late_a.id not in selector.ranks and late_b.id not in selector.ranks
    with pytest.raises(ValueError, match="scope"):
        selector(replace(after, principal="elsewhere"), (quote,))
    broken = FrozenSelector(state, {**model, "conditional": {}})
    assert broken.ranks[quote.id].score > 0  # M1 smoothing for an unseen bucket.
    invalid = FrozenSelector(state, {**model, "global_smoothed": float("nan")})
    assert invalid.ranks[quote.id].score == 0
    assert invalid.ranks[quote.id].source == "missing_estimate"


def test_highest_frozen_rank_uses_original_cost(manifest, task, model):
    agent = session(manifest, task("U04"), 0, ())
    state = agent.observation_state()
    selector = FrozenSelector(state, model)
    universe = options(state)
    normal = selector(state, universe)
    altered = tuple(
        replace(check, candidates=(), attempts=100 if check.id == normal.id else 1)
        for check in universe
    )
    assert selector(state, altered).id == normal.id


def test_shared_reserve_gate_and_partial_formula(manifest, task, model):
    fits = calibrate(manifest)
    t = task("U04")
    selectors = []

    def factory(state):
        selectors.append(FrozenSelector(state, model))
        return selectors[-1]

    row, _ = run_one(
        manifest, t, "E-static", 100, fits[t.familyId], "test", selector_factory=factory
    )
    assert len(selectors) == 1
    assert selectors[0].log and all(d["stage"] == "T1" for d in selectors[0].log)
    assert row["score"]["valid"] and row["score"]["success"]
    final = row["trace"]["final_admissions"][-1]
    dispatches = [o for o in row["trace"]["observations"] if o["admission_id"] == final["id"]]
    assert len(dispatches) == final["reserved_calls"]
    assert {o["action"]["tool"] for o in dispatches} == {"stock", "preview"}
    short, _ = run_one(
        manifest, t, "E-static", 7, fits[t.familyId], "test", selector_factory=factory
    )
    assert short["result"]["status"] == "budget_exhausted"
    assert short["trace"]["exhausted"] and short["trace"]["logical_calls"] <= 7
    assert not short["score"]["claimed"]

    partial, partial_task = evidence_fixture(manifest, "expired")
    result, _ = run_one(
        partial,
        partial_task,
        "E-static",
        100,
        fits[partial_task.familyId],
        "test",
        selector_factory=factory,
    )
    assert result["result"]["status"] == "insufficient_evidence"
    assert result["result"]["certificate"] is None


def test_frozen_selector_has_no_evaluator_imports(manifest, task, model):
    t = task("U06")
    hidden = t.model_copy(update={"answer_gold": "hidden", "acceptable": (), "expected": None})
    original = session(manifest, t, 0, ()).observation_state()
    poisoned = session(manifest, hidden, 0, ()).observation_state()
    assert FrozenSelector(original, model).ranks == FrozenSelector(poisoned, model).ranks
    path = Path(__file__).parents[1] / "app/static_verification.py"
    imports = {
        n.module
        for n in ast.walk(ast.parse(path.read_text(encoding="utf8")))
        if isinstance(n, ast.ImportFrom) and (n.module or "").startswith(("app.", "research."))
    }
    assert imports == {
        "app.evidence_state",
        "app.execution_contract",
        "app.verification_utility",
    }


def test_selector_never_calls_estimator_after_s0(manifest, task, model, monkeypatch):
    from app import static_verification

    agent = session(manifest, task("U06"), 0, ())
    s0 = agent.observation_state()
    selector = FrozenSelector(s0, model)
    frozen = dict(selector.ranks)

    def rerank(*args):
        pytest.fail("post-S0 ranking attempted")

    monkeypatch.setattr(static_verification, "predict", rerank)
    monkeypatch.setattr(static_verification, "extract", rerank)
    assert agent.execute_next(selector)
    agent.transport.__self__.advance()
    agent.stage, agent.tick = "T1", 1
    assert agent.execute_next(selector)
    assert dict(selector.ranks) == frozen
