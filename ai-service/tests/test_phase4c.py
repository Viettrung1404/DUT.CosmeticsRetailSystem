import ast
import json
from dataclasses import replace
from pathlib import Path

import pytest

from app.adaptive_verification import POLICY_SELECTORS, AdaptiveSelector
from app.evidence_state import Capacity, action_registry, observation_hash
from app.static_verification import FrozenSelector
from research.phase3b import calibrate, evidence_fixture
from research.phase4a import session
from research.phase4b import ARTIFACT_4A, run_configured


@pytest.fixture(scope="module")
def artifact():
    return json.loads((ARTIFACT_4A / "model.json").read_bytes())


@pytest.fixture
def fits(manifest):
    return calibrate(manifest)


def configured(manifest, task, cap, arm, fits, artifact):
    return run_configured(
        manifest, task, arm, cap, fits[task.familyId], "4c-test", POLICY_SELECTORS[arm], artifact
    )


def test_pruning_reranks_surviving_actions_without_refitting(manifest, task, fits, artifact):
    # Synthetic U06 has D1 in two baskets, so one label can remove both.
    artifact_original = json.dumps(artifact, sort_keys=True)
    static, _, frozen, left = configured(manifest, task("U06"), 100, "E-static", fits, artifact)
    adaptive, _, live, right = configured(manifest, task("U06"), 100, "E-adaptive", fits, artifact)
    assert left == right and observation_hash(left) == observation_hash(right)
    assert frozen.ranks == live.ranks
    first, second = live.log[:2]
    assert first["selected"] == ("ingredients", "D1")
    assert second["pre_state_hash"] != first["pre_state_hash"]
    assert second["shared_order_changed"]
    first_r1 = next(s for s in first["scores"] if s["key"] == ("ingredients", "R1"))
    second_r1 = next(s for s in second["scores"] if s["key"] == ("ingredients", "R1"))
    assert first_r1["probability"] == second_r1["probability"]
    assert first_r1["features"]["shared_baskets"] == 2
    assert second_r1["features"]["shared_baskets"] == 1
    assert second_r1["score"] < second_r1["previous_score"] == first_r1["score"]
    assert frozen.ranks[("ingredients", "R1")].score == second_r1["S0_score"]
    assert dict(frozen.ranks) == dict(FrozenSelector(left, artifact).ranks)
    assert json.dumps(artifact, sort_keys=True) == artifact_original
    assert adaptive["score"]["valid"] and static["score"]["valid"]
    assert first["budget_before"]["attempts"] - first["budget_after"]["attempts"] == 1
    assert first["evidence"]["scope"]["sku"] == "D1"
    assert first["evidence"]["code"] == 200
    assert len({offer["key"] for offer in second["scores"]}) == len(second["scores"])


def eligible(state):
    return tuple(c for c in action_registry(state) if c.eligible)


def test_stale_recomputation_and_missing_bucket(manifest, task, artifact):
    agent = session(manifest, task("U06"), 0, ())
    s0 = agent.observation_state()
    missing = {
        **artifact,
        "conditional": {
            k: v for k, v in artifact["conditional"].items() if not k.startswith("stock|")
        },
    }
    adaptive = AdaptiveSelector(s0, missing)
    stock = next(c for c in eligible(s0) if c.id == ("stock", "D1"))
    adaptive(s0, (stock,))
    first = adaptive.log[-1]["scores"][0]
    assert first["support"] == "operation_prior" and first["conditional_n"] == 0
    assert 0 < first["probability"] < 1
    agent.execute_check(stock)
    assert stock.id not in {c.id for c in eligible(agent.observation_state())}
    agent.transport.__self__.advance()
    agent.stage, agent.tick = "T1", 1
    current = agent.observation_state()
    refreshed = next(c for c in eligible(current) if c.id == stock.id)
    adaptive(current, (refreshed,))
    second = adaptive.log[-1]
    assert second["scores"][0]["features"]["invalidated"]
    assert stock.id in second["invalidated_keys"]
    assert second["stage"] == "T1"
    assert second["pre_state_hash"] != adaptive.log[0]["pre_state_hash"]
    late = replace(refreshed, id=("stock", "late"))
    assert adaptive(current, (late,)) == late
    assert adaptive.log[-1]["reasonCode"] == "late_action"
    assert adaptive.log[-1]["scores"][0]["score"] == 0

    invalid = AdaptiveSelector(s0, {**artifact, "global_smoothed": float("nan")})
    invalid(s0, (stock,))
    assert invalid.log[-1]["reasonCode"] == "missing_estimate"


def test_no_adaptation_opportunity_and_replay(manifest, task, fits, artifact):
    fixture = task("U07")  # The first detail makes the only basket ready.
    a, _, live, _ = configured(manifest, fixture, 7, "E-adaptive", fits, artifact)
    b, _, replay, _ = configured(manifest, fixture, 7, "E-adaptive", fits, artifact)
    control, _, static, _ = configured(manifest, fixture, 7, "E-static", fits, artifact)
    assert live.log == replay.log
    assert len(live.log) == len(static.log) == 1
    assert len(live.log[0]["order"]) == 2
    assert live.log[0]["selected"] == static.log[0]["selected"]
    assert not live.log[0]["shared_order_changed"]
    assert len(live.rank_times_ns) == 1
    assert a["result"] == b["result"] == control["result"]
    assert (
        a["trace"]["simulated_hops"]
        == b["trace"]["simulated_hops"]
        == control["trace"]["simulated_hops"]
    )


def test_prerequisites_reserve_source_error_and_final_gate(manifest, task, fits, artifact):
    agent = session(manifest, task("U06"), 0, ())
    s0 = agent.observation_state()
    policy = AdaptiveSelector(s0, artifact)
    assert ("ingredients", "D1") in policy.ranks
    assert ("ingredients", "D1") not in {c.id for c in eligible(s0)}
    assert not eligible(replace(s0, capacity=Capacity(3, 6, 3, 6)))
    short, _, _, _ = configured(manifest, task("U04"), 7, "E-adaptive", fits, artifact)
    assert short["trace"]["exhausted"] and not short["score"]["claimed"]
    assert short["result"]["status"] == "budget_exhausted"
    good, _, _, _ = configured(manifest, task("U06"), 100, "E-adaptive", fits, artifact)
    admission = good["trace"]["final_admissions"][-1]
    final = [o for o in good["trace"]["observations"] if o["admission_id"] == admission["id"]]
    assert admission["reserved_calls"] == len(final) == 3
    assert {o["action"]["tool"] for o in final} == {"preview", "stock"}
    assert good["score"]["valid"]
    error, _, adaptive, _ = configured(manifest, task("U21"), 14, "E-adaptive", fits, artifact)
    assert error["result"]["status"] == "unavailable" and not error["score"]["claimed"]
    failures = [e for e in adaptive.log if e["dispatch_reason"] == "source_error"]
    assert len(failures) == 1 and failures[0]["evidence"]["code"] == 504
    fixture, t = evidence_fixture(manifest, "expired")
    row, _, _, _ = configured(fixture, t, 100, "E-adaptive", fits, artifact)
    assert row["result"]["status"] == "insufficient_evidence"
    assert not row["result"]["certificate"]


def test_adaptive_cannot_observe_hidden_future_or_gold(manifest, task, artifact):
    t = task("U06")
    poisoned = t.model_copy(update={"expected": None, "answer_gold": "hidden", "acceptable": ()})
    world_id = t.snapshots[1]
    poisoned_manifest = manifest.model_copy(
        update={
            "worlds": {
                **manifest.worlds,
                world_id: manifest.worlds[world_id].model_copy(update={"quotes": {}}),
            }
        }
    )
    before = session(manifest, t, 0, ()).observation_state()
    other = session(poisoned_manifest, poisoned, 0, ()).observation_state()
    a, b = AdaptiveSelector(before, artifact), AdaptiveSelector(other, artifact)
    assert a(before, eligible(before)) == b(other, eligible(other))
    assert a.log == b.log
    source = Path(__file__).parents[1] / "app/adaptive_verification.py"
    imports = {
        node.module
        for node in ast.walk(ast.parse(source.read_text(encoding="utf8")))
        if isinstance(node, ast.ImportFrom)
        and (node.module or "").startswith(("app.", "research."))
    }
    assert imports == {
        "app.evidence_state",
        "app.static_verification",
        "app.verification_utility",
    }
