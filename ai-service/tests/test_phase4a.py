import ast
import json
from dataclasses import asdict, replace
from pathlib import Path

import pytest

from app.deterministic import label
from app.evidence_state import Capacity, action_registry
from app.models import EvidenceScope
from app.verification_utility import (
    extract,
    fit,
    predict,
    priority,
    priority_key,
    utility_label,
)
from research.oracle import excludes
from research.phase3b import calibrate, run_one
from research.phase4a import SEED, explore, fork, partition, session, synthetic_manifest


@pytest.mark.parametrize(
    "changes,scope,tick,outcome",
    [
        ({}, {"market": "other"}, 1, "UNKNOWN"),
        ({}, {"sku": "R2"}, 1, "UNKNOWN"),
        ({}, {"edition": "v2"}, 1, "UNKNOWN"),
        ({}, {}, 11, "UNKNOWN"),
        ({}, {}, -1, "UNKNOWN"),
        ({"completeness": "key"}, {}, 1, "UNKNOWN"),
        ({"completeness": "key", "ingredients": ("X",)}, {}, 1, "VIOLATED"),
        ({"completeness": "conflict", "ingredients": ("X",)}, {}, 1, "UNKNOWN"),
        ({"source": "untrusted"}, {}, 1, "UNKNOWN"),
        ({"version": ""}, {}, 1, "UNKNOWN"),
        ({}, {}, 1, "SATISFIED"),
    ],
)
def test_label_contract(manifest, changes, scope, tick, outcome):
    evidence = manifest.worlds["world0"].labels["R1"]
    evidence = evidence.model_copy(
        update={
            **changes,
            "scope": EvidenceScope.model_construct(**{**evidence.scope.model_dump(), **scope}),
        }
    )
    assert excludes(evidence, "R1", "v1", "X", tick) == outcome
    assert label(evidence.model_dump(mode="json"), "R1", "v1", "X", tick) == outcome


def test_two_execution_caps_same_task(manifest, task):
    t = task("U04")
    fit_rows = calibrate(manifest)[t.familyId]
    low, _ = run_one(manifest, t, "F", 3, fit_rows, "4a-test")
    high, _ = run_one(manifest, t, "F", 30, fit_rows, "4a-test")
    assert low["result"]["status"] == "budget_exhausted"
    assert low["score"]["status_correct"] and low["score"]["safe_failure"]
    assert not low["score"]["status_matches_expected"] and not low["score"]["success"]
    assert high["score"]["status_correct"] and high["score"]["success"]
    assert high["score"]["status_matches_expected"]


def checks(agent):
    return {action.id: action for action in action_registry(agent.observation_state())}


def test_dependency_shared_duplicate_and_label(manifest, task):
    agent = session(manifest, task("U06"), 0, ())
    before = checks(agent)
    d = before["detail", "D1"]
    ingredient = ("ingredients", "D1")
    assert before[ingredient].reason == "dependency"
    assert len(d.candidates) > 1
    with pytest.raises(ValueError, match="eligible"):
        agent.execute_check(before[ingredient])
    agent.execute_check(d)
    mid = checks(agent)
    assert mid["detail", "D1"].reason == "duplicate"
    assert mid[ingredient].eligible and mid[ingredient].attempts == 1
    pre = agent.observation_state()
    agent.execute_check(mid[ingredient])
    assert utility_label(pre, agent.observation_state()) == {
        "meaningful": True,
        "pruned": len(mid[ingredient].candidates),
        "violation": True,
        "resolved_groups": 1,
        "newly_ready": False,
        "order_changed": True,
    }


def test_stage_expiry_and_reserve(manifest, task):
    agent = session(manifest, task("U06"), 0, ())
    ingredient = ("ingredients", "R1")
    agent.execute_check(checks(agent)["detail", "R1"])
    agent.execute_check(checks(agent)[ingredient])
    agent.transport.__self__.advance()
    agent.stage, agent.tick = "T1", 1
    state = agent.observation_state()
    assert ingredient in state.invalidations
    check = checks(agent)[ingredient]
    assert check.eligible
    features = extract(state, check)
    assert features.age == 1 and features.invalidated
    agent.tick = 11
    assert not dict(agent.observation_state().readings)[ingredient].usable(11)
    assert checks(agent)[ingredient].eligible
    constrained = replace(state, capacity=Capacity(3, 6, 3, 6))
    optional = list(action_registry(constrained))
    assert not any(a.eligible for a in optional)
    final = list(action_registry(constrained, final_basket=state.candidates[0].basket))
    assert len(final) == 3 and all(a.mandatory and a.eligible for a in final)
    assert all(priority(a, 0.9) is None for a in final)
    assert not any(
        a.eligible
        for a in action_registry(
            replace(constrained, capacity=Capacity(3, 5, 3, 6)),
            final_basket=state.candidates[0].basket,
        )
    )


def test_fork_replay_and_feature_boundary(manifest, task):
    t = task("U06")
    a = session(manifest, t, 0, ())
    state = a.observation_state()
    original = dict(checks(a))
    other = fork(a)
    other.execute_check(original["detail", "D1"])
    assert state == a.observation_state()
    poisoned = t.model_copy(
        update={
            "expected": "unavailable",
            "answer_gold": "hidden",
            "acceptable": (),
            "event": task("U18").event,
        }
    )
    poisoned_world = manifest.model_copy(
        update={
            "worlds": {
                **manifest.worlds,
                t.snapshots[1]: manifest.worlds[t.snapshots[1]].model_copy(update={"quotes": {}}),
            }
        }
    )
    b = session(poisoned_world, poisoned, 0, ())
    assert b.observation_state() == state
    assert {k: extract(state, check) for k, check in original.items()} == {
        k: extract(b.observation_state(), check) for k, check in checks(b).items()
    }
    assert all(
        key not in repr(asdict(other.observation_state()))
        for key in ("run_id", "context_id", "answer_gold", "expected", "familyId", "taskId")
    )
    directory = Path(__file__).parents[1] / "app"
    allowed = {"app.evidence_state", "app.execution_contract"}
    for name in ("verification_utility", "evidence_state"):
        runtime_imports = {
            node.module
            for node in ast.walk(ast.parse((directory / (name + ".py")).read_text(encoding="utf8")))
            if isinstance(node, ast.ImportFrom)
            and (node.module or "").startswith(("app.", "research."))
            and node.module != "app.models"
        }
        assert runtime_imports <= allowed


def test_counterfactual_repeatability_and_model(manifest, task):
    t = task("U06")
    rows = list(explore(manifest, t, SEED))
    assert rows and rows == list(explore(manifest, t, SEED))
    keys = [(r["state"], r["action"]) for r in rows]
    assert len(keys) == len(set(keys))
    generated = synthetic_manifest(manifest, SEED)
    assert generated == synthetic_manifest(manifest, SEED)
    fake_rows = [{"source": generated.version, "family": task.familyId} for task in generated.tasks]
    train, val = partition(fake_rows, SEED)
    assert {r["family"] for r in train}.isdisjoint(r["family"] for r in val)
    a = session(manifest, t, 0, ())
    check = checks(a)["detail", "D1"]
    f = extract(a.observation_state(), check)
    examples = [(f, True)] * 9 + [(f, False)] * 3
    artifact = fit(examples)
    reloaded = json.loads(json.dumps(artifact))
    assert artifact == fit(examples)
    for name in ("M0", "M1", "M2"):
        p = predict(artifact, name, f)
        assert 0 <= p <= 1
        assert p == predict(reloaded, name, f)
    unseen = f.model_copy(update={"completeness": "conflict"})
    assert predict(artifact, "M2", unseen) == predict(artifact, "M1", unseen)
    assert priority_key(check, 0)[0] == 0
    assert priority(check, 0.5) > 0.5 / check.attempts
    with pytest.raises(ValueError):
        priority(check, float("nan"))
