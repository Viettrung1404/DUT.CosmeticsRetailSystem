"""M11 paired development runner, separate from M04 and all formal artifacts."""

import argparse
import hashlib
import json
from dataclasses import asdict
from pathlib import Path
from time import monotonic

from app.backend_contracts import BackendAdapter
from research.multi_business.baselines.g import StepError
from research.multi_business.baselines.g_run import RawPort, classify
from research.multi_business.m11.catalog import VolumeG, VolumeS, VolumeTools, VolumeWorld
from research.multi_business.m11.planner import CASES, DevelopmentPlanner, offline_gateway
from research.multi_business.m11.provider import (
    BUDGET,
    HERE,
    AdmissionError,
    Checkpoint,
    MeasuredGateway,
    account_settings,
)
from research.multi_business.pilot.judge import score_episode
from research.multi_business.pilot.run import fingerprint as harness_fingerprint
from research.multi_business.pilot.session import Episode, EpisodeStopped, load
from research.multi_business.pilot.world import uid

VERSION = CASES["version"]
ROOT = HERE.parents[3]
ARTIFACTS = ROOT / "docs/ai-agent-multi-business"
MANIFEST = ARTIFACTS / "m11-experiment-manifest.json"
FAMILIES = ("D1", "B2", "P1")
SCHEDULE = tuple(
    (f, v, a)
    for f in FAMILIES
    for v in ("stable", "changed")
    for a in (("G", "S") if v == "stable" else ("S", "G"))
)
HARD_STOP = {
    "account_minute_budget",
    "provider_minute_budget",
    "account_daily_budget",
    "provider_retry_after",
    "provider_remaining_requests_zero",
    "m11_request_budget",
    "m11_admission_budget",
    "privacy_blocked",
    "usage_overrun_stopped",
    "uncertain_request_no_retry",
    "live_preconditions",
    "http_401",
    "http_403",
    "http_429",
}


def fingerprint():
    directory = HERE.parent
    dependencies = [p for p in HERE.glob("*") if p.suffix in {".py", ".json"}]
    for prefix in ("baselines", "scope"):
        dependencies.extend((directory / prefix).glob("*.py"))
    return hashlib.sha256(
        json.dumps(
            [
                harness_fingerprint(),
                *[
                    (str(p.relative_to(ROOT)), hashlib.sha256(p.read_bytes()).hexdigest())
                    for p in sorted(dependencies)
                ],
            ]
        ).encode()
    ).hexdigest()


def cell_id(family, variant, arm):
    return f"{VERSION}/{family}/{variant}/{arm}/0"


def checkpoint_pin(mode):
    runtime = fingerprint()
    if mode == "mock":
        return runtime
    try:
        manifest = MANIFEST.read_bytes()
        data = json.loads(manifest)
        if (
            data["experiment_version"] != VERSION
            or data["runtime_fingerprint"] != runtime
            or data["schedule"] != [cell_id(*dims) for dims in SCHEDULE]
            or data["budgets"] != BUDGET
        ):
            raise ValueError
        if lineage := data.get("checkpoint_lineage"):
            original = (ROOT / lineage["path"]).resolve()
            if not original.is_relative_to(ARTIFACTS):
                raise ValueError
            archived = original.read_bytes()
            if hashlib.sha256(archived).hexdigest() != lineage["sha256"]:
                raise ValueError
            previous = json.loads(archived)
            controls = (
                "experiment_version",
                "provider",
                "schedule",
                "rubric",
                "comparison",
            )
            if any(data[field] != previous[field] for field in controls):
                raise ValueError
            cap = previous["budgets"]
            if data.get("authorized_preflight_reallocation"):
                cap = {
                    **cap,
                    "preflight_requests": cap["preflight_requests"] + 1,
                    "demo_requests": cap["demo_requests"] - 1,
                }
            if data["budgets"] != cap:
                raise ValueError
            return lineage["sha256"]
    except OSError, TypeError, ValueError, KeyError:
        raise AdmissionError("pilot_manifest_drift") from None
    return hashlib.sha256(manifest).hexdigest()


def inputs():
    cards, fixture = load()
    indexed = {}
    for card in cards:
        family = card["family"]
        if family not in FAMILIES:
            continue
        variant = CASES["cards"][family].copy()
        answers = variant.pop("answers", {})
        indexed[family] = {
            **card,
            **variant,
            "answers": {
                k: {**v, "text": answers.get(k, v["text"])} for k, v in card["answers"].items()
            },
        }
    return indexed, fixture


def run_cell(family, variant, arm, gateway, *, max_calls=4):
    cards, fixture = inputs()
    ep = Episode(cards[family], fixture, changed=variant == "changed")
    ep.world = VolumeWorld(fixture)
    tools = ep.tools
    ep.tools = VolumeTools(
        BackendAdapter(ep.world, tools.adapter.principal),
        tools.dialogue,
        physical=False,
        ledger=tools.ledger,
    )
    ep.workflow.tools = ep.tools
    labels = {
        "stores": {label: uid(v) for label, v in fixture["stores"].items()},
        "orders": {label: uid(v["id"]) for label, v in fixture["orders"].items()},
    }
    port = RawPort(lambda: tuple(ep.messages), ep.ask, ep.read, ep.purchase, ep.submit)
    deadline = monotonic() + BUDGET["session_seconds"]
    planner = DevelopmentPlanner(gateway, ep.tools.ledger, deadline, max_calls=max_calls)
    agent = (VolumeG if arm == "G" else VolumeS)(port, planner, labels, ep.people, deadline)
    error = None
    try:
        agent.run()
    except StepError as exc:
        error = exc.reason
        agent.failures.append({"category": exc.category, "node": exc.node, "reason": exc.reason})
    except EpisodeStopped as exc:
        error = str(exc)
        agent.failures.append({"category": "budget", "node": "episode", "reason": error})
    terminal = agent.failures[-1]["reason"] if agent.failures and not ep.payload else error
    score = score_episode(ep, error=error)
    classification = classify(ep, agent, score)
    if terminal and agent.failures and agent.failures[-1]["node"] == "model":
        if (
            terminal in HARD_STOP
            or terminal.startswith("http_")
            or terminal in {"network", "timeout"}
        ):
            classification["primary"] = "provider"
        elif "budget" in terminal:
            classification["primary"] = "budget"
        elif "context" in terminal or "deadline" in terminal:
            classification["primary"] = "context"
        else:
            classification["primary"] = "planner_schema_or_intent"
    return {
        "family": family,
        "variant": variant,
        "arm": arm,
        "model_mode": gateway.mode,
        "backend": "development_snapshot",
        "messages": ep.messages,
        "events": ep.events,
        "plans": agent.plans,
        "steps": agent.steps,
        "reply": ep.payload,
        "score": score,
        "terminal_reason": terminal,
        "classification": classification,
        "failures": agent.failures,
        "contexts": planner.contexts,
        "model_events": gateway.events,
        "observations": [
            {**asdict(o), "phase": ep.obs_phase[o.observation_id]}
            for o in ep.tools.observations.values()
        ],
        "final_quote_refs": sorted(ep.quote_refs),
        "claim_support_ns": getattr(agent, "support_ns", 0),
    }


def pipeline(row):
    return bool(
        row["observations"]
        and any(e.get("valid") and e.get("dispatched", True) for e in row["model_events"])
    )


def summary(db):
    saved = db.sessions()
    rows = {key: saved[key] for dims in SCHEDULE if (key := cell_id(*dims)) in saved and saved[key]}
    pairs = []
    for family in FAMILIES:
        for variant in ("stable", "changed"):
            g, s = (rows.get(cell_id(family, variant, a)) for a in ("G", "S"))
            if g and s:
                pairs.append(
                    {
                        "family": family,
                        "variant": variant,
                        **{r["arm"]: r["score"]["strict_success"] for r in (g, s)},
                    }
                )
    return {
        "version": VERSION,
        "trace_rows": rows,
        "preflight": saved.get("preflight"),
        "preflight_recovery": saved.get("preflight_recovery"),
        "preflight_user_agent": saved.get("preflight_user_agent"),
        "chat": {k: v for k, v in saved.items() if k.startswith("chat/")},
        "pairs": pairs,
        "missing": [cell_id(*dims) for dims in SCHEDULE if cell_id(*dims) not in rows],
        "uncertain_sessions": [k for k, v in saved.items() if v is None],
        "attempts": db.attempts(),
    }


def execute(db, mode, phase, account=None, key=None, *, max_new_cells=None):
    deadline = monotonic() + BUDGET["launch_seconds"]
    saved = db.sessions()
    if phase == "preflight":
        targets = [("preflight", ("D1", "changed", "G"))]
    elif phase == "preflight-recovery":
        initial = saved.get("preflight")
        if mode != "real" or not initial or initial["terminal_reason"] != "http_403":
            raise AdmissionError("no_saved_forbidden_preflight")
        targets = [("preflight_recovery", ("D1", "changed", "G"))]
    elif phase == "preflight-user-agent":
        failed = (saved.get("preflight"), saved.get("preflight_recovery"))
        if mode != "real" or not all(r and r["terminal_reason"] == "http_403" for r in failed):
            raise AdmissionError("two_saved_forbidden_preflights_required")
        targets = [("preflight_user_agent", ("D1", "changed", "G"))]
    else:
        if mode == "real" and not any(
            row and pipeline(row) and row["terminal_reason"] not in HARD_STOP
            for name in ("preflight", "preflight_recovery", "preflight_user_agent")
            for row in (saved.get(name),)
        ):
            raise AdmissionError("preflight_transport_schema_and_tool_required")
        targets = [(cell_id(*dims), dims) for dims in SCHEDULE]
    completed = 0
    for session, dims in targets:
        if session in saved:
            if saved[session] is None:
                raise AdmissionError("unreconciled_session_preserved")
            continue
        if max_new_cells is not None and completed >= max_new_cells:
            break
        if monotonic() + BUDGET["session_seconds"] > deadline:
            raise AdmissionError("launch_deadline_reached")
        if dims[0] != FAMILIES[0] and phase == "pilot":
            first = [saved.get(cell_id(*item)) for item in SCHEDULE[:4]]
            if not all(first) or not all(
                any(pipeline(row) and row["arm"] == a for row in first) for a in ("G", "S")
            ):
                raise AdmissionError("first_family_pipeline_review_required")
        db.start(session)
        gateway = (
            offline_gateway()
            if mode == "mock"
            else MeasuredGateway(
                account, key, db, session, "pilot" if phase == "pilot" else "preflight"
            )
        )
        allowance = {"preflight": 2, "preflight-recovery": 1, "preflight-user-agent": 1, "pilot": 4}
        result = run_cell(*dims, gateway, max_calls=allowance[phase])
        # A minute gate before any dispatch is an unstarted cell. It can safely resume.
        transient_admission = {
            "account_minute_budget",
            "provider_minute_budget",
            "provider_retry_after",
        }
        if result["terminal_reason"] in transient_admission and not any(
            e.get("dispatched", False) for e in result["model_events"]
        ):
            # Stop before this cell. No outbound attempt exists for it.
            db.cancel_unstarted(session)
            raise AdmissionError(result["terminal_reason"])
        db.complete(session, result)
        saved[session] = result
        completed += 1
        if result["terminal_reason"] in HARD_STOP:
            raise AdmissionError(result["terminal_reason"])
    return summary(db)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("mock", "real"), required=True)
    parser.add_argument(
        "--phase",
        choices=("status", "preflight", "preflight-recovery", "preflight-user-agent", "pilot"),
        required=True,
    )
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--account-evidence", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--max-new-cells", type=int)
    args = parser.parse_args()
    if args.max_new_cells is not None and (args.max_new_cells < 1 or args.phase != "pilot"):
        parser.error("--max-new-cells requires a positive number and pilot phase")
    try:
        db = Checkpoint(args.checkpoint, checkpoint_pin(args.mode), args.mode)
    except AdmissionError as exc:
        parser.exit(2, f"{exc}\n")
    stopped = None
    try:
        if args.phase != "status":
            account, key = (
                account_settings(args.account_evidence, ROOT / "ai-service/.env")
                if args.mode == "real"
                else (None, None)
            )
            execute(db, args.mode, args.phase, account, key, max_new_cells=args.max_new_cells)
    except AdmissionError as exc:
        stopped = str(exc)
    result = {**summary(db), "mode": args.mode, "admission_stop": stopped}
    if args.out:
        with args.out.open("x", encoding="utf8") as handle:
            json.dump(result, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
    print(
        json.dumps(
            {
                "mode": args.mode,
                "attempts": len(result["attempts"]),
                "sessions": len(result["trace_rows"]),
                "pairs": len(result["pairs"]),
                "stop": stopped,
            }
        )
    )
    raise SystemExit(2 if stopped else 0)


if __name__ == "__main__":
    main()
