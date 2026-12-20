"""Deterministic development reference run with content-bound SQLite resume."""

import argparse
import hashlib
import json
import sqlite3
from contextlib import closing
from dataclasses import asdict
from pathlib import Path

from research.multi_business.pilot.judge import score_episode
from research.multi_business.pilot.plan import plan
from research.multi_business.pilot.session import POLICY, Episode, EpisodeStopped, load

HERE = Path(__file__).resolve().parent
SERVICE = HERE.parents[2]


def fingerprint():
    app = SERVICE / "app"
    sources = (
        sorted(HERE.glob("*.py"))
        + sorted((HERE / "fixtures").glob("*.json"))
        + [
            app / name
            for name in (
                "backend_contracts.py",
                "backend_test_transport.py",
                "deterministic.py",
                "execution_contract.py",
                "executor.py",
                "routing_planning.py",
                "models.py",
                "evidence_state.py",
                "adaptive_verification.py",
                "static_verification.py",
                "verification_utility.py",
            )
        ]
        + sorted((app / "multi_business").glob("*.py"))
        + [HERE.parent / "claims.py", HERE.parent / "reference.py", SERVICE / "uv.lock"]
    )
    return hashlib.sha256(
        json.dumps(
            [
                (p.relative_to(SERVICE).as_posix(), hashlib.sha256(p.read_bytes()).hexdigest())
                for p in sources
            ],
            separators=(",", ":"),
        ).encode()
    ).hexdigest()


def execute(card, fixture, *, changed, detour=False, control=None, candidate=plan):
    ep = Episode(card, fixture, changed=changed, control=control)
    error = None
    try:
        candidate(ep.port, detour=detour)
    except Exception as exc:  # noqa: BLE001 - Isolate candidate failures from the rest of the matrix.
        error = type(exc).__name__
        if (
            isinstance(exc, EpisodeStopped)
            or isinstance(exc, ValueError)
            and str(exc).startswith(("basket_", "variant_unresolved_"))
        ):
            error = str(exc)
    return ep, score_episode(ep, error=error)


def reference_row(card, fixture, changed):
    ep, score = execute(card, fixture, changed=changed)
    return {
        "family": card["family"],
        "stage": card["stage"],
        "variant": "changed" if changed else "stable",
        "source": card["source"],
        "events": ep.events,
        "reply": ep.payload,
        "score": score,
        "observations": [
            {**asdict(o), "phase": ep.obs_phase[o.observation_id]}
            for o in ep.tools.observations.values()
        ],
        "final_quote_refs": sorted(ep.quote_refs),
    }


def run(database):
    public, fixture = load()
    cells = [
        (card["family"] + ("-changed" if changed else "-stable"), card, changed)
        for card in public
        for changed in (False, True)
    ]
    pin = fingerprint()
    database.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(database, timeout=5)) as db:
        db.execute(
            "create table if not exists manifest (id integer primary key check(id=1), fingerprint text)"
        )
        db.execute("create table if not exists result (id text primary key, payload text)")
        with db:
            db.execute("insert or ignore into manifest values (1,?)", (pin,))
            if db.execute("select fingerprint from manifest").fetchone() != (pin,):
                raise ValueError("checkpoint fingerprint mismatch")
        existing = {cell for (cell,) in db.execute("select id from result")}
        if existing - {cell for cell, _, _ in cells}:
            raise ValueError("checkpoint contains unexpected cell")
        executed = 0
        for cell, card, changed in cells:
            with db:
                db.execute("begin immediate")
                if db.execute("select 1 from result where id=?", (cell,)).fetchone():
                    continue
                payload = json.dumps(
                    reference_row(card, fixture, changed), ensure_ascii=False, allow_nan=False
                )
                db.execute("insert into result values (?,?)", (cell, payload))
                executed += 1
        rows = {
            cell: json.loads(payload)
            for cell, payload in db.execute("select id,payload from result order by id")
        }
    return {
        "fingerprint": pin,
        "mode": "deterministic_reference_fixture",
        "policy": POLICY,
        "executed_cells": executed,
        "reused_cells": len(rows) - executed,
        "strict_success": sum(r["score"]["strict_success"] for r in rows.values()),
        "cells": rows,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("choose a new output file to retain previous evidence")
    report = run(args.checkpoint)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", encoding="utf8") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(
        json.dumps(
            {key: report[key] for key in ("executed_cells", "reused_cells", "strict_success")}
        )
    )
    return int(report["strict_success"] != len(report["cells"]))


if __name__ == "__main__":
    raise SystemExit(main())
