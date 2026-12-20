import sqlite3

from app.models import AgentResult, ExecutionTrace, OracleResult
from research.evaluation import metrics
from research.oracle import evaluate
from research.runner import DEFAULT, Config, SmokeAgent, run


def test_abstain_denominators(manifest):
    tr = ExecutionTrace(termination="stub")
    runs = [
        (evaluate(manifest, t, AgentResult(status="insufficient_evidence"), tr), tr)
        for t in manifest.tasks
    ]
    score = metrics(runs)
    assert score["task_success_rate"]["denominator"] == 23
    assert score["task_success_rate"]["value"] == 0
    assert score["protocol_compliance"]["denominator"] == 2
    assert score["verified_coverage"]["value"] == 0
    assert (
        score["false_verified_rate"]["value"] is None and score["cost_per_success"]["value"] is None
    )
    assert metrics([])["status_accuracy"]["value"] is None


def test_coverage_intersection(manifest, task):
    trace = ExecutionTrace(termination="test", simulated_hops={"adapter_to_backend": 3})
    positive = evaluate(manifest, task("U04"), AgentResult(status="budget_exhausted"), trace)
    invalid = evaluate(
        manifest,
        task("U16"),
        AgentResult(status="verified", basket=manifest.baskets["R1"], amount=0),
        trace,
    )
    score = metrics([(positive, trace), (invalid, trace)])
    assert score["claimed_baskets"] == 1 and score["valid_baskets"] == 0
    assert score["verified_coverage"] == {"numerator": 0, "denominator": 1, "value": 0}
    assert score["cost_per_task"]["value"] == 3 and score["physical_http_attempts"] == 0


def test_replay_and_checkpoint(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    create = lambda _: SmokeAgent()
    first = run(DEFAULT, a, Config(), create, limit=2)
    resumed = run(DEFAULT, a, Config(), create)
    fresh = run(DEFAULT, b, Config(), create)
    assert resumed["runs"][:2] == first["runs"]
    assert resumed["block"] == fresh["block"]
    for left, right in zip(resumed["runs"], fresh["runs"], strict=True):
        assert left["oracle"] == right["oracle"] and left["result"] == right["result"]
        assert ExecutionTrace.model_validate(left["trace"]).model_dump(
            exclude={"runtime_ns"}
        ) == ExecutionTrace.model_validate(right["trace"]).model_dump(exclude={"runtime_ns"})
    assert OracleResult.model_validate(resumed["runs"][1]["oracle"]).success

    def forbidden(_):
        raise AssertionError("completed work repeated")

    assert run(DEFAULT, a, Config(), forbidden) == resumed
    assert run(DEFAULT, a, Config(seed=1), create, limit=1)["block"] != resumed["block"]
    with sqlite3.connect(a / "checkpoint.sqlite3") as db:
        assert db.execute("select count(*) from runs").fetchone()[0] == 26
