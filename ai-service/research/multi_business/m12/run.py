"""Separate M12 replay of M11 engineering scenarios with the original judge."""

import argparse
import json
import os
from dataclasses import asdict
from pathlib import Path
from time import monotonic

from app.backend_contracts import BackendAdapter
from app.llm_gateway import TurnRequest, wire_bytes
from research.multi_business.baselines.g import StepError
from research.multi_business.baselines.g_plan import Intent
from research.multi_business.m11.catalog import VolumeTools
from research.multi_business.m11.planner import SYSTEM as LEGACY_SYSTEM
from research.multi_business.m11.provider import CAPABILITY as LEGACY_CAP
from research.multi_business.m11.runner import SCHEDULE, RawPort, classify, inputs
from research.multi_business.m12.catalog import AgentG, AgentS, SnapshotWorld
from research.multi_business.m12.intent import Planner
from research.multi_business.m12.transport import (
    CHECKPOINT,
    DOCS,
    M11_TRACE,
    ROOT,
    Journal,
    Stop,
    Transport,
    digest,
    verified_account,
)
from research.multi_business.pilot.judge import score_episode
from research.multi_business.pilot.session import Episode, EpisodeStopped
from research.multi_business.pilot.world import uid

VERSION = "m12-engineering-v4"
ACCOUNT = Path(os.environ["LOCALAPPDATA"]) / "GlowUp/research/m11/m11-account-evidence.json"
STOPS = {
    "request_cap",
    "daily_token_cap",
    "account_evidence_expired",
    "uncertain_request",
    "provider_daily_requests",
    "http_401",
    "http_403",
    "invalid_api_key",
}


def identity(card, variant, arm, stage):
    return f"{VERSION}/{stage}/{card}/{variant}/{arm}/0"


def verify_release():
    path = DOCS / "m12-manifest.json"
    try:
        document = json.loads(path.read_text("utf8"))
        if document["version"] == VERSION and all(
            (f := (ROOT / source).resolve()).is_relative_to(ROOT) and digest(f) == expected
            for source, expected in document["files"].items()
        ):
            return document
    except OSError, KeyError, ValueError:
        pass
    raise Stop("m12_release_manifest_mismatch")


def case(family, variant, arm, transport, ident, stage):
    cards, fixture = inputs()
    card = cards[family]
    ep = Episode(card, fixture, changed=variant == "changed")
    ep.world = SnapshotWorld(fixture)
    current = ep.tools
    ep.tools = VolumeTools(
        BackendAdapter(ep.world, current.adapter.principal),
        current.dialogue,
        physical=False,
        ledger=current.ledger,
    )
    ep.workflow.tools = ep.tools
    labels = {
        "stores": {label: uid(v) for label, v in fixture["stores"].items()},
        "orders": {label: uid(v["id"]) for label, v in fixture["orders"].items()},
    }
    port = RawPort(lambda: tuple(ep.messages), ep.ask, ep.read, ep.purchase, ep.submit)
    allowed = {card[k] for k in ("message", "stable", "changed")}
    allowed.update(x["text"] for x in card["answers"].values())
    allowed.add("Mình không có thêm thông tin.")
    deadline = monotonic() + 195
    planner = Planner(transport, ident, stage, allowed, deadline)
    agent = (AgentS if arm == "S" else AgentG)(port, planner, labels, ep.people, deadline)
    error = None
    try:
        agent.run()
    except (StepError, EpisodeStopped) as exc:
        error = exc.reason if isinstance(exc, StepError) else str(exc)
        agent.failures.append({"category": "episode", "node": "execution", "reason": error})
    if not ep.payload and agent.failures:
        error = agent.failures[-1]["reason"]
    score = score_episode(ep, error=error)
    return {
        "family": family,
        "variant": variant,
        "arm": arm,
        "phase": stage,
        "mode": "live",
        "score": score,
        "classification": classify(ep, agent, score),
        "terminal_reason": error,
        "answers": ep.payload,
        "messages": ep.messages,
        "events": ep.events,
        "plans": agent.plans,
        "contexts": planner.contexts,
        "failures": agent.failures,
        "steps": agent.steps,
        "observations": [asdict(o) for o in ep.tools.observations.values()],
        "support_ns": getattr(agent, "support_ns", 0),
    }


def diagnostics(journal, transport):
    """The M11 traces omit 400 bodies. Reconstruct two wires to capture provider codes."""
    old = json.loads(M11_TRACE.read_text("utf8"))
    samples = [("B2/stable/G", "B2"), ("D1/changed/G", "D1")]
    for selector, family in samples:
        ident = f"{VERSION}/legacy-wire/{family}"
        if ident in journal.snapshot()["cases"]:
            continue
        row = next(r for k, r in old["trace_rows"].items() if selector in k)
        ix = next(i for i, e in enumerate(row["model_events"]) if e.get("http_status") == 400)
        old_request = TurnRequest(
            task="glowup-m11-plan",
            system=LEGACY_SYSTEM,
            data_class="synthetic_public",
            max_output=800,
            input=json.dumps(row["contexts"][ix], ensure_ascii=False, separators=(",", ":")),
        )
        request = json.loads(wire_bytes(LEGACY_CAP, old_request, Intent))
        code = "completed"
        try:
            transport.call(
                request, case=ident, stage="legacy_diagnostic", deadline=monotonic() + 85
            )
        except Stop as exc:
            code = str(exc)
        journal.case(
            ident,
            {
                "phase": "legacy_diagnostic",
                "family": family,
                "outcome": code,
                "request": request,
                "qualifier": "reconstructed archived context; provider sampling may differ",
            },
        )
        print(json.dumps({"id": ident, "outcome": code}), flush=True)
        if code in STOPS:
            break


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["status", "smoke", "regression", "legacy-diagnostic"])
    parser.add_argument("--account-evidence", type=Path, default=ACCOUNT)
    args = parser.parse_args()
    journal = Journal(CHECKPOINT)
    if args.stage == "status":
        result = journal.snapshot()
        print(
            json.dumps(
                {"attempts": len(result["attempts"]), "cases": len(result["cases"])},
                ensure_ascii=False,
            )
        )
        return
    account, key = verified_account(args.account_evidence)
    if args.stage == "regression":
        verify_release()
    transport = Transport(journal, account, key)
    if args.stage == "legacy-diagnostic":
        diagnostics(journal, transport)
        return
    order = (
        SCHEDULE
        if args.stage == "regression"
        else (("B2", "stable", "G"), ("P1", "changed", "G"), ("D1", "changed", "G"))
    )
    for dimensions in order:
        ident = identity(*dimensions, args.stage)
        if ident in journal.snapshot()["cases"]:
            continue
        if any(row["scenario"] == ident for row in journal.snapshot()["attempts"]):
            raise Stop("interrupted_case_preserved")
        result = case(*dimensions, transport, ident, args.stage)
        journal.case(ident, result)
        print(
            json.dumps(
                {
                    "id": ident,
                    "strict": result["score"]["strict_success"],
                    "tools": len(result["observations"]),
                    "error": result["terminal_reason"],
                }
            ),
            flush=True,
        )
        if result["terminal_reason"] in STOPS:
            break


if __name__ == "__main__":
    main()
