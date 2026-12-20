"""Offline orchestration and ablation matrix over the development corpus."""

import argparse
import gzip
import hashlib
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from app.agent_runtime import RUNTIME_VERSION, AgentRuntime, Session, TaskInput
from app.models import AgentResult
from app.routing_planning import PlannerConfig, TaskExecution
from app.run_store import RunStore
from research.dataset import load_manifest
from research.environment import Ledger, Simulator
from research.evaluation import METRIC_VERSION, metrics
from research.oracle import ORACLE_VERSION, enumerate_domain, evaluate, quote
from research.phase3b import calibrate, encoded
from research.phase4b import ARTIFACT_4A, DOCS, read_json, sha, write_json
from research.phase4d import task_projection
from research.runner import DEFAULT, ROOT, validate_gold, version_hash

OUT = DOCS / "4e-agent-orchestration/artifacts"
CAP = 14
ARMS = {
    "full-H": PlannerConfig(),
    "always-planning": PlannerConfig(mode="always-planning"),
    "solver-off": PlannerConfig(solver_enabled=False),
    "repair-off": PlannerConfig(repair_enabled=False),
    **{f"policy-{p}": PlannerConfig(policy=p) for p in ("A", "F", "E-static", "E-adaptive")},
}


def projected(m, task):
    context, catalog, routed, pool = task_projection(m, task, "gold-replay", False)
    return (
        Session(
            owner=f"synthetic-session:{task.taskId}", conversation=task.taskId, context=context
        ),
        TaskInput(task.utterance, catalog, pool, routed.parsed),
        routed,
    )


def run_public(m, task, config, fit, store, name, model):
    session, body, _ = projected(m, task)
    runtime = AgentRuntime(
        store,
        config=config,
        limits=task.resources,
        fit=fit,
        model=model,
        clock=lambda: 1_700_000_000_000_000_000,
    )
    audits = []
    response = runtime.start(
        session,
        name,
        body,
        lambda ledger: Simulator(m, task, ledger, run_key=name),
        audit=lambda *args: audits.append(args),
    )
    result, trace, transitions = audits[0]
    score = evaluate(m, task, result, trace)
    return {
        "task": task.taskId,
        "family": task.familyId,
        "arm": name,
        "response": response.model_dump(mode="json", exclude={"challenge", "runId"}),
        "execution": trace.model_dump(mode="json"),
        "result": result.model_dump(mode="json"),
        "score": score.model_dump(mode="json"),
        "transitions": transitions,
    }, (score, trace)


def shadow_unverified(m, task, fit, mode):
    """Research-only raw claim control. Only synthetic basket cases enter this path."""
    if task.cohort != "synthetic" or task.goal != "basket":
        raise ValueError("shadow control requires synthetic development basket")
    session, body, routed = projected(m, task)
    ledger = Ledger(task.resources)
    sim = Simulator(m, task, ledger, run_key=f"raw-{mode}")
    component = TaskExecution(
        body.text,
        session.context,
        body.catalog,
        routed,
        body.pool,
        PlannerConfig(mode=mode),
        fit,
        sim.call,
        sim.begin_final,
        capacity=sim.capacity,
        budget_stop=ledger.stop_for_reserve,
    )

    def raw_gate(basket):
        return AgentResult(status="verified", basket=basket), "SATISFIED"

    from app.executor import BudgetExhausted

    component.agent.gate = raw_gate
    try:
        component.start(0)
        sim.advance()
        result = component.finish(1)
    except BudgetExhausted:
        result = AgentResult(status="budget_exhausted")
    trace = ledger.finish(result.status, 0)
    world = m.worlds[task.snapshots[1]]
    _, best = enumerate_domain(m, task)
    raw = result.basket
    return {
        "task": task.taskId,
        "family": task.familyId,
        "arm": f"shadow-verification-off-{mode}",
        "synthetic_only": True,
        "raw_claim": raw.model_dump(mode="json") if raw else None,
        "raw_goal": bool(raw and raw.key() in best and quote(world, raw) is not None),
        "terminal": "raw_candidate" if raw else result.status,
        "simulated_attempts": sum(trace.simulated_hops.values()),
        "trace": trace.model_dump(mode="json"),
    }


def runtime_hash():
    digest = hashlib.sha256()
    for path in sorted([*(ROOT / "app").glob("*.py"), ROOT / "uv.lock"]):
        digest.update(path.name.encode() + path.read_bytes())
    return digest.hexdigest()


def run(output):
    m = load_manifest(DEFAULT)
    validate_gold(m)
    fit = calibrate(m)
    model_file = ARTIFACT_4A / "model.json"
    if sha(model_file) != read_json(ARTIFACT_4A / "manifest.json")["sha256"]["model.json"]:
        raise ValueError("estimator provenance mismatch")
    model = read_json(model_file)
    rows, scores, shadow = [], {}, []
    with TemporaryDirectory() as tmp:
        store = RunStore(Path(tmp) / "runs.sqlite3")
        for name, config in ARMS.items():
            results = []
            for task in m.tasks:
                effective = task.model_copy(
                    update={
                        "resources": task.resources.model_copy(
                            update={"calls": CAP, "simulated": CAP}
                        )
                    }
                )
                row, measurements = run_public(
                    m, effective, config, fit[task.familyId], store, name, model
                )
                rows.append(row)
                results.append(measurements)
            scores[name] = metrics(results)
        for task in m.tasks:
            if task.goal == "basket":
                effective = task.model_copy(
                    update={
                        "resources": task.resources.model_copy(
                            update={"calls": CAP, "simulated": CAP}
                        )
                    }
                )
                for mode in ("router", "always-planning"):
                    shadow.append(shadow_unverified(m, effective, fit[task.familyId], mode))
    output.mkdir(parents=True, exist_ok=True)
    for filename, records in (("runs.jsonl.gz", rows), ("shadow.jsonl.gz", shadow)):
        payload = b"".join(encoded(row) + b"\n" for row in records)
        (output / filename).write_bytes(gzip.compress(payload, mtime=0))
    write_json(
        output / "scorecard.json",
        {
            "verified": scores,
            "shadow": {
                mode: {
                    "cases": len(group),
                    "claims": sum(r["raw_claim"] is not None for r in group),
                    "raw_goals": sum(r["raw_goal"] for r in group),
                    "raw_terminations": dict(Counter(r["terminal"] for r in group)),
                }
                for mode in ("router", "always-planning")
                for group in [[r for r in shadow if r["arm"] == f"shadow-verification-off-{mode}"]]
            },
        },
    )
    write_json(
        output / "manifest.json",
        {
            "runtime": RUNTIME_VERSION,
            "oracle_version": ORACLE_VERSION,
            "metric_version": METRIC_VERSION,
            "source_sha256": version_hash(),
            "runtime_sha256": runtime_hash(),
            "dev_sha256": sha(DEFAULT),
            "model_sha256": sha(model_file),
            "mode": "synthetic-development",
            "cap": CAP,
            "arms": {name: config.model_dump(mode="json") for name, config in ARMS.items()},
            "verified_rows": len(rows),
            "shadow_rows": len(shadow),
            "families": len(m.families),
            "sha256": {
                f: sha(output / f) for f in ("runs.jsonl.gz", "shadow.jsonl.gz", "scorecard.json")
            },
        },
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    run(parser.parse_args().output)


if __name__ == "__main__":
    main()
