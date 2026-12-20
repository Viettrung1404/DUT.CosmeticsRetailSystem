"""Content-bound G development runner. CLI only exposes the zero-cost mock transport."""

import argparse
import hashlib
import json
import sqlite3
from contextlib import closing
from dataclasses import asdict, dataclass
from pathlib import Path
from time import monotonic

from research.multi_business.baselines.g import G, StepError
from research.multi_business.baselines.g_model import (
    INPUT_CAP,
    MODEL_CALLS,
    OUTPUT_CAP,
    TIMEOUT_SECONDS,
    PlannerModel,
    mock_gateway,
)
from research.multi_business.baselines.g_plan import Intent, compile_plan
from research.multi_business.pilot.judge import gold, score_episode, support
from research.multi_business.pilot.run import fingerprint as harness_fingerprint
from research.multi_business.pilot.session import POLICY, Episode, EpisodeStopped, load
from research.multi_business.pilot.world import uid

MODE = "G_mock_raw_vi"
VERSION = "g-m04-v2"


@dataclass(frozen=True)
class RawPort:
    messages: object
    ask: object
    read: object
    purchase: object
    submit: object


def classify(ep, agent, score):
    if score["strict_success"]:
        return {"primary": None, "scope_only_candidate": False}
    internal = agent.failures[-1]["category"] if agent.failures else None
    reached_update = len(agent.plans) > 1 and bool(ep.events)
    diagnostics = score["diagnostics"]
    if score["wrong_principal_claims"] or score["permission_denials"]["count"]:
        primary = "initial_entity_resolution"
    elif score["stale"]["count"]:
        primary = "freshness"
    elif diagnostics["wrong_entity"]:
        primary = "scope_update" if reached_update else "initial_entity_resolution"
    elif internal:
        primary = internal
    elif not score["text_consistent"]:
        primary = "response_synthesis"
    else:
        primary = "unclassified"
    # Require evidence for the new entity to have been returned on this run.
    # Scope review is conservative: a wrong identifier alone is insufficient.
    missed = [
        c
        for c in (ep.payload or {}).get("claims", [])
        if isinstance(c, dict) and score["goals"].get(c.get("goal_id")) == 0
    ]
    scope_only = False
    if (
        primary == "scope_update"
        and sum(score["goals"].values()) == len(score["goals"]) - 1
        and len(missed) == 1
        and not score["stale"]["count"]
        and not diagnostics["unexpected_claims"]
    ):
        _, targets = gold(ep)
        target = targets[missed[0]["goal_id"]]
        scope_only = support(
            target, list(ep.tools.observations.values()), ep.quote_refs, ep.card["query"]
        )
    return {"primary": primary, "scope_only_candidate": scope_only}


def row(card, fixture, *, changed, gateway=None, replay=None, control=None):
    ep = Episode(card, fixture, changed=changed, control=control)
    gateway = gateway or mock_gateway()
    deadline = monotonic() + TIMEOUT_SECONDS
    # These dictionaries are the authorized host directory, not selected IDs or gold labels.
    labels = {
        "stores": {name: uid(value) for name, value in fixture["stores"].items()},
        "orders": {name: uid(order["id"]) for name, order in fixture["orders"].items()},
    }
    # Never attach Episode.view(), whose structured selection is for the M03 reference.
    port = RawPort(
        lambda: tuple(ep.messages), ep.port.ask, ep.port.read, ep.port.purchase, ep.port.submit
    )
    agent = G(port, PlannerModel(gateway, ep.tools.ledger, deadline), labels, ep.people, deadline)
    error = None
    try:
        if replay is not None:
            intent = Intent.model_validate(replay["intent"])
            if json.dumps(compile_plan(intent), sort_keys=True) != json.dumps(
                replay["dag"], sort_keys=True
            ):
                raise ValueError("replay DAG mismatches intent")
            agent.run(replay=intent)
        else:
            agent.run()
    except StepError as exc:
        error = exc.reason
        agent.failures.append({"category": exc.category, "node": exc.node, "reason": exc.reason})
    except EpisodeStopped as exc:
        error = str(exc)
        agent.failures.append({"category": "budget", "node": "episode", "reason": error})
    except Exception as exc:  # noqa: BLE001 - Store a safe terminal record for this cell.
        error = type(exc).__name__
        agent.failures.append(
            {"category": "infrastructure_data", "node": "execution", "reason": error}
        )
    scored = score_episode(ep, error=error)
    return {
        "family": card["family"],
        "stage": card["stage"],
        "variant": "changed" if changed else "stable",
        "mode": "initial_plan_replay" if replay else f"G_{gateway.mode}_raw_vi",
        "messages": ep.messages,
        "events": ep.events,
        "initial_plan": agent.initial_plan,
        "plans": agent.plans,
        "steps": agent.steps,
        "failures": agent.failures,
        "reply": ep.payload,
        "score": scored,
        "classification": classify(ep, agent, scored),
        "observations": [
            {**asdict(obs), "phase": ep.obs_phase[obs.observation_id]}
            for obs in ep.tools.observations.values()
        ],
        "final_quote_refs": sorted(ep.quote_refs),
        "model_usage": gateway.events,
        "model_contexts": agent.model.contexts,
    }


def fingerprint():
    files = sorted(Path(__file__).resolve().parent.glob("g*.py"))
    return hashlib.sha256(
        json.dumps(
            [
                harness_fingerprint(),
                *[(p.name, hashlib.sha256(p.read_bytes()).hexdigest()) for p in files],
            ]
        ).encode()
    ).hexdigest()


def run(checkpoint, *, families=()):
    cards, fixture = load()
    names = {c["family"] for c in cards}
    if set(families) - names:
        raise ValueError("unknown development family")
    included = [c for c in cards if not families or c["family"] in families]
    scope = [c["family"] for c in included]
    pin = hashlib.sha256(json.dumps([fingerprint(), scope, MODE, VERSION]).encode()).hexdigest()
    cells = [
        (f"{VERSION}/{MODE}/{c['family']}/{'changed' if changed else 'stable'}/0", c, changed)
        for c in included
        for changed in (False, True)
    ]
    checkpoint.parent.mkdir(parents=True, exist_ok=True)
    executed = 0
    with closing(sqlite3.connect(checkpoint, timeout=35)) as db:
        with db:
            db.execute(
                "create table if not exists metadata (id integer primary key check (id=1), pin text)"
            )
            db.execute(
                "create table if not exists cells (id text primary key, payload text not null, sha256 text not null)"
            )
            db.execute("insert or ignore into metadata values (1,?)", (pin,))
            if db.execute("select pin from metadata where id=1").fetchone() != (pin,):
                raise ValueError("checkpoint fingerprint mismatch")
        for key, card, changed in cells:
            with db:
                db.execute("begin immediate")
                existing = db.execute(
                    "select payload,sha256 from cells where id=?", (key,)
                ).fetchone()
                if existing:
                    if hashlib.sha256(existing[0].encode()).hexdigest() != existing[1]:
                        raise ValueError("checkpoint cell digest mismatch")
                    continue
                payload = json.dumps(
                    row(card, fixture, changed=changed), ensure_ascii=False, allow_nan=False
                )
                db.execute(
                    "insert into cells values (?,?,?)",
                    (key, payload, hashlib.sha256(payload.encode()).hexdigest()),
                )
                executed += 1
        rows = {k: json.loads(v) for k, v in db.execute("select id,payload from cells order by id")}
    if set(rows) != {key for key, _, _ in cells}:
        raise ValueError("checkpoint matrix mismatch")
    return {
        "mode": MODE,
        "planner_version": VERSION,
        "pin": pin,
        "families": scope,
        "executed_cells": executed,
        "reused_cells": len(rows) - executed,
        "strict_success": sum(r["score"]["strict_success"] for r in rows.values()),
        "caps": {
            **POLICY,
            "mock_model_calls": MODEL_CALLS,
            "input_per_model": INPUT_CAP,
            "output_per_model": OUTPUT_CAP,
            "wall_seconds": TIMEOUT_SECONDS,
        },
        "cells": rows,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--family", action="append", default=[])
    args = parser.parse_args()
    if args.out.exists():
        parser.error("choose a new output to preserve earlier evidence")
    report = run(args.checkpoint, families=args.family)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", encoding="utf8") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(
        json.dumps(
            {k: report[k] for k in ("mode", "executed_cells", "reused_cells", "strict_success")}
        )
    )


if __name__ == "__main__":
    main()
