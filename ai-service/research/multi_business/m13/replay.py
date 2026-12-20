"""Run the archived M11 scenarios and judge with an injected engineering candidate."""

from dataclasses import asdict
from time import monotonic

from app.backend_contracts import BackendAdapter
from research.multi_business.baselines.g import StepError
from research.multi_business.m11.catalog import VolumeTools
from research.multi_business.m11.runner import RawPort, classify, inputs
from research.multi_business.m12.catalog import SnapshotWorld
from research.multi_business.m12.intent import Planner
from research.multi_business.m12.repair import AlignedS, RepairedG
from research.multi_business.pilot.judge import score_episode
from research.multi_business.pilot.session import Episode, EpisodeStopped
from research.multi_business.pilot.world import uid


def case(
    family,
    variant,
    arm,
    transport,
    ident,
    stage,
    *,
    planner_type=Planner,
    agents=(RepairedG, AlignedS),
):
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
    planner = planner_type(transport, ident, stage, allowed, deadline)
    agent = agents[arm == "S"](port, planner, labels, ep.people, deadline)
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
        "support": agent.book.trace if arm == "S" else [],
        "metrics": {
            key: getattr(ep.tools.ledger, key)
            for key in ("logical_calls", "adapter_attempts", "physical_http")
        },
        "support_ns": getattr(agent, "support_ns", 0),
    }
