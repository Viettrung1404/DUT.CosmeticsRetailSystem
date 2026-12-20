"""Offline experiment runner. SQLite transactions are per completed task."""

import argparse
import hashlib
import json
import sqlite3
from collections.abc import Callable, Generator
from pathlib import Path
from time import perf_counter_ns
from typing import Protocol

from app.models import (
    AgentResult,
    Basket,
    ExecutionTrace,
    Model,
    OracleResult,
    ToolObservation,
    VerificationAction,
)
from research.dataset import load_manifest
from research.environment import BudgetExhausted, Ledger, PublicTurn, Simulator
from research.evaluation import metrics
from research.oracle import enumerate_domain, evaluate

ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT / "research/datasets/development.json"


class FinalRead(Model):
    action: VerificationAction


class FinalSelection(Model):
    basket: Basket
    include_ingredients: bool = False


Exchange = Generator[
    VerificationAction | Basket | FinalSelection | FinalRead,
    ToolObservation | None,
    AgentResult | None,
]


class Agent(Protocol):
    def turn(self, public: PublicTurn) -> Exchange: ...


class SmokeAgent:
    """Transport probe only. Never solves or searches for baskets."""

    def turn(self, public: PublicTurn) -> Exchange:
        if public.stage == "T0":
            return None
        if "Đơn của mình" in public.utterance:
            obs = yield VerificationAction(
                request_id="lookup", tool="tracking", target=public.selected_order or ""
            )
            assert obs is not None
            return AgentResult(status="verified", answer=str(obs.data.get("value", "")))
        return AgentResult(status="insufficient_evidence", answer="smoke_stub")


def exchange(
    agent: Agent, public: PublicTurn, sim: Simulator, ledger: Ledger
) -> AgentResult | None:
    conversation = agent.turn(public)
    observation = None
    try:
        while True:
            started = perf_counter_ns()
            try:
                command = conversation.send(observation)
            finally:
                ledger.agent_ns += perf_counter_ns() - started
            if isinstance(command, Basket):
                sim.begin_final(command)
                observation = None
            elif isinstance(command, FinalSelection):
                sim.begin_final(command.basket, include_ingredients=command.include_ingredients)
                observation = None
            elif isinstance(command, FinalRead):
                observation = sim.call(command.action, final=True)
            elif isinstance(command, VerificationAction):
                observation = sim.call(command)
            else:
                raise TypeError("unsupported agent command")
    except StopIteration as done:
        return done.value
    finally:
        conversation.close()


class Config(Model):
    agent: str = "smoke-stub"
    seed: int = 0
    agent_version: str = "1"


def validate_gold(m):
    for t in m.tasks:
        states, best = enumerate_domain(m, t)
        if t.soft.minimize_price or t.expected == "no_match_within_candidates":
            w = m.worlds[t.snapshots[1]]
            if any(key not in w.quotes for key in t.candidates):
                raise ValueError(f"{t.taskId}: incomplete quote table for comparison")
        if (
            t.goal == "basket"
            and t.expected == "verified"
            and (not best or best != set(t.acceptable))
        ):
            raise ValueError(f"{t.taskId}: hand gold disagrees with independent enumeration")
        if t.expected in ("proven_infeasible_in_domain", "no_match_within_candidates"):
            keys = t.domain if t.expected == "proven_infeasible_in_domain" else t.candidates
            if not keys or any(states[k] != "VIOLATED" for k in keys):
                raise ValueError(f"{t.taskId}: invalid infeasibility certificate")


def version_hash() -> str:
    h = hashlib.sha256()
    for path in sorted([*ROOT.glob("app/*.py"), *ROOT.glob("research/*.py"), ROOT / "uv.lock"]):
        h.update(path.name.encode() + path.read_bytes())
    return h.hexdigest()


def run(
    dataset: Path,
    output: Path,
    config: Config,
    factory: Callable[[int], Agent],
    limit: int | None = None,
) -> dict:
    m = load_manifest(dataset)
    validate_gold(m)
    version = version_hash()
    manifest_hash = hashlib.sha256(dataset.read_bytes()).hexdigest()
    config_hash = hashlib.sha256(config.model_dump_json().encode()).hexdigest()
    block = hashlib.sha256((version + manifest_hash + config_hash).encode()).hexdigest()
    output.mkdir(parents=True, exist_ok=True)
    rows = []
    db = sqlite3.connect(output / "checkpoint.sqlite3", timeout=30)
    try:
        db.execute(
            "CREATE TABLE IF NOT EXISTS runs(block TEXT, task TEXT, payload TEXT, PRIMARY KEY(block,task))"
        )
        for t in m.tasks[:limit]:
            existing = db.execute(
                "SELECT payload FROM runs WHERE block=? AND task=?", (block, t.taskId)
            ).fetchone()
            if existing:
                rows.append(json.loads(existing[0]))
                continue
            agent = factory(config.seed)
            ledger = Ledger(t.resources)
            sim = Simulator(m, t, ledger, run_key=block)
            result = None
            initial_basket = None
            for stage in ("T0", "T1"):
                if stage == "T1":
                    sim.advance()
                try:
                    reply = exchange(
                        agent,
                        PublicTurn(
                            utterance=t.utterance,
                            principal=t.principal,
                            store=t.store,
                            stage=stage,
                            selected_order=t.target
                            if t.goal in ("tracking", "eligibility")
                            else None,
                        ),
                        sim,
                        ledger,
                    )
                    if reply is not None:
                        result = reply
                        if stage == "T0":
                            initial_basket = reply.basket
                except BudgetExhausted:
                    result = AgentResult(status="budget_exhausted")
                    break
            if result is None:
                raise ValueError("agent did not return a terminal result")
            if any(marker in result.model_dump_json() for marker in ("[SĐT GIẢ]", "[GIẢ]")):
                ledger.privacy_violation = True
                result = AgentResult(status="insufficient_evidence", answer="[redacted]")
            trace = ledger.finish(
                result.status or str(result.protocol_code), ledger.agent_ns
            ).model_copy(update={"initial_basket": initial_basket})
            scored = evaluate(m, t, result, trace)
            row = {
                "task": t.taskId,
                "family": t.familyId,
                "manifest": manifest_hash,
                "dataset_version": m.version,
                "version": version,
                "config_hash": config_hash,
                "config": config.model_dump(),
                "block": block,
                "result": result.model_dump(mode="json"),
                "trace": trace.model_dump(mode="json"),
                "oracle": scored.model_dump(mode="json"),
            }
            with db:
                db.execute(
                    "INSERT INTO runs VALUES(?,?,?) ON CONFLICT(block,task) DO NOTHING",
                    (block, t.taskId, json.dumps(row, ensure_ascii=False)),
                )
                stored = db.execute(
                    "SELECT payload FROM runs WHERE block=? AND task=?", (block, t.taskId)
                ).fetchone()
            rows.append(json.loads(stored[0]))
    finally:
        db.close()
    return {
        "block": block,
        "runs": rows,
        "metrics": metrics(
            [
                (
                    OracleResult.model_validate(r["oracle"]),
                    ExecutionTrace.model_validate(r["trace"]),
                )
                for r in rows
            ]
        ),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DEFAULT)
    parser.add_argument("--output", type=Path, default=ROOT / ".runs/smoke")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--validate", action="store_true")
    args = parser.parse_args()
    if args.validate:
        m = load_manifest(args.dataset)
        validate_gold(m)
        print(f"Validated {len(m.tasks)} development records")
        return
    result = run(args.dataset, args.output, Config(seed=args.seed), lambda _: SmokeAgent())
    # SQLite is authoritative. Export via a unique temporary file and atomic replace.
    import tempfile

    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=args.output, delete=False) as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
        temp = Path(f.name)
    temp.replace(args.output / (result["block"] + ".json"))
    print(f"Smoke only: {len(result['runs'])} tasks, block {result['block']}")


if __name__ == "__main__":
    main()
