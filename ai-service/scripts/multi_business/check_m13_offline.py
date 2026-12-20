"""Run archived decoded-slot controls without contacting the model provider."""

import argparse
import json
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from research.multi_business.m11.runner import SCHEDULE
from research.multi_business.m12.cases import TEST_CASES, assess
from research.multi_business.m12.chat import DEMO, conversation
from research.multi_business.m12.intent import Slots, fold
from research.multi_business.m12.transport import DOCS, Stop
from research.multi_business.m13.chat import ContextHub
from research.multi_business.m13.context import ContextPlanner
from research.multi_business.m13.evidence import ContextG, ContextS
from research.multi_business.m13.replay import case
from scripts.multi_business.chat_server import Handler

SOURCE = DOCS / "evidence/m12-real-trace.json"


class ArchivedSlots:
    def __init__(self, contexts):
        self.decoded = {}
        for context in contexts:
            if "decoded" in context:
                turn = json.loads(context["request"]["messages"][-1]["content"])["turn"]
                self.decoded.setdefault(fold(turn), Slots.model_validate(context["decoded"]))

    def call(self, request, **options):
        turn = json.loads(request["messages"][-1]["content"])["turn"]
        slots = self.decoded.get(fold(turn))
        if slots is None:
            raise Stop("archived_decoded_slots_missing")
        return slots.model_dump_json()


def replay(rows):
    results = {}
    for family, variant, arm in SCHEDULE:
        label = f"{family}/{variant}/{arm}"
        source = rows[f"m12-engineering-v4/regression/{label}/0"]
        runner = ArchivedSlots(source["contexts"])
        result = case(
            family,
            variant,
            arm,
            runner,
            label,
            "offline_archived_slots",
            planner_type=ContextPlanner,
            agents=(ContextG, ContextS),
        )
        result["mode"] = "offline_archived_model_slots_on_snapshot"
        results[label] = result
    return results


def nest(rows, scenarios):
    contexts = [
        context
        for name in scenarios
        for turn in rows[f"m12-engineering-v4/{'demo' if name in DEMO else 'new'}/{name}"]["turns"]
        for context in turn["contexts"]
    ]
    hub = ContextHub(ArchivedSlots(contexts), scenarios, "offline_archive_nest")
    output = {}
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.hub = hub
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            for name, messages in scenarios.items():
                turns = conversation(server, messages, name)
                output[name] = {
                    "mode": "archived_model_slots_on_isolated_nest",
                    "turns": turns,
                    **assess(name, turns, new=name not in DEMO),
                }
        finally:
            server.shutdown()
            worker.join()
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nest", action="store_true")
    parser.add_argument("--nest-legacy-only", action="store_true")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    rows = json.loads(SOURCE.read_text("utf8"))["cases"]
    result = {"source": SOURCE.name}
    if not args.nest_legacy_only:
        result["snapshot"] = replay(rows)
    if args.nest:
        result["nest"] = nest(
            rows, {**DEMO, "inventory_other_store": TEST_CASES["inventory_other_store"]["messages"]}
        )
    if args.nest_legacy_only:
        result["nest"] = nest(
            rows,
            {
                name: row["messages"]
                for name, row in TEST_CASES.items()
                if name != "inventory_other_store"
            },
        )
    if args.out:
        with args.out.open("x", encoding="utf8") as stream:
            json.dump(result, stream, ensure_ascii=False, indent=2)
    print(
        json.dumps(
            {
                "snapshot": {
                    name: row["score"]["strict_success"]
                    for name, row in result.get("snapshot", {}).items()
                },
                "nest": {name: row["passed"] for name, row in result.get("nest", {}).items()},
            }
        )
    )


if __name__ == "__main__":
    main()
