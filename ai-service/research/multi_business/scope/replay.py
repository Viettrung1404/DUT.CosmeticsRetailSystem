"""Execute paired G/S/F on the same M04 initial plan against development fixtures."""

import argparse
import hashlib
import json
import sqlite3
from contextlib import closing
from dataclasses import asdict
from pathlib import Path
from time import monotonic, perf_counter_ns

from research.multi_business.baselines.g import StepError
from research.multi_business.baselines.g_model import TIMEOUT_SECONDS, PlannerModel, mock_gateway
from research.multi_business.baselines.g_plan import Intent, compile_plan
from research.multi_business.baselines.g_run import RawPort
from research.multi_business.baselines.g_run import fingerprint as g_fingerprint
from research.multi_business.pilot.judge import score_episode
from research.multi_business.pilot.session import Episode, EpisodeStopped, load
from research.multi_business.pilot.world import uid
from research.multi_business.scope.arms import ARMS, ScopedClaims

ROOT = Path(__file__).resolve().parents[4]
EVIDENCE = ROOT / "docs/ai-agent-multi-business/evidence"
VERSION = "m05-scope-replay-v1"


class TimedPlanner(PlannerModel):
    elapsed_ns = 0

    def plan(self, context):
        start = perf_counter_ns()
        try:
            return super().plan(context)
        finally:
            self.elapsed_ns += perf_counter_ns() - start


def make_agent(arm, ep):
    labels = {
        "stores": {name: uid(value) for name, value in ep.fixture["stores"].items()},
        "orders": {name: uid(order["id"]) for name, order in ep.fixture["orders"].items()},
    }
    deadline = monotonic() + TIMEOUT_SECONDS
    gateway = mock_gateway()
    port = RawPort(
        lambda: tuple(ep.messages), ep.port.ask, ep.port.read, ep.port.purchase, ep.port.submit
    )
    return ARMS[arm](
        port, TimedPlanner(gateway, ep.tools.ledger, deadline), labels, ep.people, deadline
    )


def execute(arm, card, fixture, *, changed, plan):
    intent = Intent.model_validate(plan["intent"])
    if canonical(compile_plan(intent)) != canonical(plan["dag"]):
        raise ValueError("replay intent/DAG mismatch")
    ep = Episode(card, fixture, changed=changed)
    agent = make_agent(arm, ep)
    start = perf_counter_ns()
    error = None
    try:
        agent.run(replay=intent)
    except (StepError, EpisodeStopped) as exc:
        error = exc.reason if isinstance(exc, StepError) else str(exc)
    except Exception as exc:  # noqa: BLE001 - Preserve safe failure evidence for this cell.
        error = type(exc).__name__
    wall = perf_counter_ns() - start
    score = score_episode(ep, error=error)
    support_ns = getattr(agent, "support_ns", 0)
    planner_ns = agent.model.elapsed_ns
    tool_ns = score["cost"]["latency_ns"]
    return {
        "arm": arm,
        "initial_plan": plan,
        "family": card["family"],
        "variant": "changed" if changed else "stable",
        "events": ep.events,
        "messages": ep.messages,
        "reply": ep.payload,
        "score": score,
        "plans": agent.plans,
        "failures": agent.failures,
        "steps": agent.steps,
        "claims": agent.book.trace if isinstance(agent, ScopedClaims) else [],
        "observation_log": [
            {**asdict(o), "phase": ep.obs_phase[o.observation_id]}
            for o in ep.tools.observations.values()
        ],
        "runtime_ns": {
            "wall": wall,
            "planner": planner_ns,
            "tool": tool_ns,
            "claim_support": support_ns,
            "executor_and_response_including_render": max(
                0, wall - planner_ns - tool_ns - support_ns
            ),
        },
        "model_usage": agent.model.gateway.events,
    }


def canonical(value):
    return json.dumps(
        value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )


def read_plans():
    export = json.loads((EVIDENCE / "m04-initial-plans.json").read_text("utf8"))
    trace = (EVIDENCE / "m04-g-mock-traces.json").read_bytes()
    if hashlib.sha256(trace).hexdigest() != export["source_trace_sha256"]:
        raise ValueError("M04 trace fingerprint mismatch")
    source = json.loads(trace)["cells"]
    if export["plans"] != {key: r["initial_plan"] for key, r in source.items()}:
        raise ValueError("M04 plan export mismatch")
    return {
        (source[key]["family"], source[key]["variant"]): plan
        for key, plan in export["plans"].items()
    }


def cases(cards, plans):
    for card in cards:
        for changed in (False, True):
            variant = "changed" if changed else "stable"
            yield f"{card['family']}/{variant}/m04", card, changed, plans[card["family"], variant]
    # Controlled starting-plan errors shared by all arms. They are not pilot examples.
    for family, updates in (("D1", {"query": "sản phẩm không tồn tại"}), ("B1", {"quantity": 3})):
        card = next(c for c in cards if c["family"] == family)
        intent = Intent.model_validate(plans[family, "changed"]["intent"] | updates)
        yield (
            f"{family}/changed/fault",
            card,
            True,
            {"intent": intent.model_dump(mode="json"), "dag": compile_plan(intent)},
        )


def semantics(row):
    reply = row["reply"]
    if reply is None:
        return None
    return sorted(
        canonical({k: v for k, v in c.items() if k != "evidence_refs"}) for c in reply["claims"]
    )


def run(checkpoint):
    cards, fixture = load()
    plans = read_plans()
    workload = list(cases(cards, plans))
    sources = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in Path(__file__).parent.glob("*.py")
    }
    pin = hashlib.sha256(
        canonical([VERSION, g_fingerprint(), sources, workload]).encode()
    ).hexdigest()
    checkpoint.parent.mkdir(parents=True, exist_ok=True)
    executed = 0
    with closing(sqlite3.connect(checkpoint, timeout=35)) as db:
        with db:
            db.execute(
                "create table if not exists manifest (id integer primary key check(id=1), pin text)"
            )
            db.execute("insert or ignore into manifest values (1,?)", (pin,))
            db.execute(
                "create table if not exists cells (id text primary key, value text, sha256 text)"
            )
            if db.execute("select pin from manifest where id=1").fetchone() != (pin,):
                raise ValueError("M05 checkpoint fingerprint mismatch")
        for key, card, changed, plan in workload:
            for arm in ARMS:
                name = f"{VERSION}/{key}/{arm}/0"
                with db:
                    db.execute("begin immediate")
                    existing = db.execute(
                        "select value,sha256 from cells where id=?", (name,)
                    ).fetchone()
                    if existing:
                        if hashlib.sha256(existing[0].encode()).hexdigest() != existing[1]:
                            raise ValueError("M05 cached cell digest mismatch")
                        continue
                    row = execute(arm, card, fixture, changed=changed, plan=plan)
                    payload = canonical(row)
                    db.execute(
                        "insert into cells values (?,?,?)",
                        (name, payload, hashlib.sha256(payload.encode()).hexdigest()),
                    )
                    executed += 1
        rows = {
            key: json.loads(value)
            for key, value in db.execute("select id,value from cells order by id")
        }
    expected = {f"{VERSION}/{key}/{arm}/0" for key, _, _, _ in workload for arm in ARMS}
    if set(rows) != expected:
        raise ValueError("M05 matrix mismatch")
    comparisons = {}
    for key, _, _, _ in workload:
        pair = {arm: rows[f"{VERSION}/{key}/{arm}/0"] for arm in ARMS}
        comparisons[key] = {
            "strict": {arm: r["score"]["strict_success"] for arm, r in pair.items()},
            "semantic_S_F": semantics(pair["S"]) == semantics(pair["F"])
            and semantics(pair["S"]) is not None,
        }
    return {
        "version": VERSION,
        "pin": pin,
        "mode": "shared_initial_plan_mock_repairs_development",
        "executed_cells": executed,
        "reused_cells": len(rows) - executed,
        "comparisons": comparisons,
        "cells": rows,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("choose a new output to preserve previous evidence")
    report = run(args.checkpoint)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", encoding="utf8") as file:
        json.dump(report, file, ensure_ascii=False, indent=2)
        file.write("\n")
    print(canonical({k: report[k] for k in ("executed_cells", "reused_cells", "mode")}))


if __name__ == "__main__":
    main()
