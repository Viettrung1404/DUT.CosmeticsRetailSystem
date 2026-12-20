"""Launch Block V from verified escrow with a process egress guard."""

import json
import socket
import sys
import traceback
from collections import Counter
from pathlib import Path


def main():
    scratch, output, evidence, cfg = map(Path, sys.argv[1:])
    scratch = scratch.resolve()
    sys.path.insert(0, str(scratch / "ai-service"))
    denied = []

    def deny_egress(event, args):
        if event.startswith("socket.") or event in {
            "subprocess.Popen",
            "os.system",
            "os.exec",
            "os.spawn",
        }:
            denied.append(
                {
                    "event": event,
                    "stack": [
                        {"file": fr.filename, "line": fr.lineno, "function": fr.name}
                        for fr in traceback.extract_stack(limit=14)[:-1]
                    ],
                }
            )
            raise PermissionError(f"Offline execution guard: {event}")

    sys.addaudithook(deny_egress)
    try:
        socket.socket()
    except PermissionError:
        assert [item["event"] for item in denied] == ["socket.__new__"]
        denied.clear()
    else:
        raise RuntimeError("Offline guard did not block socket creation")

    from research.oracle import enumerate_domain
    from research.phase3b import digest, encoded
    from research.phase5 import preflight, run
    from research.phase5_lock import ROOT

    assert ROOT == scratch / "ai-service"
    path = scratch / cfg
    assert path.resolve().is_relative_to(scratch)
    context, data, blocks, protocol, strata, reps, _, _ = preflight(path)
    assert [b.cap for b in blocks] == [14, 7, 10, 100]
    assert all(
        b.kind == "verification" and b.arms == ("H", "E-adaptive", "E-static", "A", "F")
        for b in blocks
    )
    assert (protocol.bootstrap_seed, protocol.bootstrap_draws, context["approval"]["claim"]) == (
        31,
        10000,
        "estimation",
    )
    eligible = [t for t in data.tasks if not t.protocol]
    basket = [t for t in eligible if t.goal == "basket"]
    fd, fc = set(), set()
    for task in basket:
        states, best = enumerate_domain(data, task)
        if "SATISFIED" in states.values():
            fd.add(task.familyId)
        if best:
            fc.add(task.familyId)
    members = {}
    for t in eligible:
        members.setdefault(t.familyId, []).append(t.taskId)
    assert (
        len(data.tasks),
        len(data.families),
        len(eligible),
        len(members),
        len(basket),
        len({t.familyId for t in basket}),
        len(fd),
        len(fc),
    ) == (108, 106, 96, 94, 84, 82, 64, 53)
    distribution = Counter(strata[f] for f in members)
    assert distribution == Counter(
        stable=16, incomplete=16, drift=16, shared=15, retrieval=15, resources=16
    )
    assert {tuple(sorted(v)) for v in members.values() if len(v) > 1} == {
        ("b5-in09-stale-fixed-addon-r1", "b5-sh05-shared-expired-label-r1"),
        ("b5-in12-missing-preview-r1", "b5-rt16-insufficient-domain-quote-r1"),
    }
    assert all(
        reps[f] == min(v) and strata[f] == "incomplete" for f, v in members.items() if len(v) > 1
    )
    full_c = [t.taskId for t in data.tasks if len(t.candidates) == 5]
    assert len(full_c) == 3
    run_id = digest(context)
    cells = []
    for block in blocks:
        for task in data.tasks:
            scenario = digest([context["dataset_sha256"], task.model_dump(mode="json"), block.cap])
            for arm in block.arms:
                cells.append(
                    {
                        "cell_id": digest([run_id, scenario, arm]),
                        "scenario_sha256": scenario,
                        "task": task.taskId,
                        "family": task.familyId,
                        "policy": arm,
                        "cap": block.cap,
                        "protocol_control": bool(task.protocol),
                    }
                )
    assert len(cells) == len({r["cell_id"] for r in cells}) == 2160
    contents = {
        "run_id": run_id,
        "context": context,
        "cells": cells,
        "strata": distribution,
        "candidate_import_root": str(ROOT),
        "full_five_candidate_tasks": full_c,
        "network_guard": "CPython audit hook denies socket events and process launch; socket probe passed",
    }
    preregistration = evidence / "expected-matrix.json"
    if preregistration.exists():
        assert json.loads(preregistration.read_bytes()) == json.loads(encoded(contents))
    else:
        with preregistration.open("xb") as stream:
            stream.write(encoded(contents) + b"\n")
    try:
        result = run(path, output)
    finally:
        with (evidence / "execution-attempts.jsonl").open("ab") as stream:
            stream.write(
                encoded(
                    {
                        "run_id": run_id,
                        "denied_external_attempt_events": denied,
                        "returned": "result" in locals(),
                    }
                )
                + b"\n"
            )
    if denied:
        print(json.dumps({"blocked_events": denied}), file=sys.stderr)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
