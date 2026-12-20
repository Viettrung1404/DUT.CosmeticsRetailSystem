"""Verify the archived development evidence and display the selected G demo traces."""

import argparse
import csv
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

from scripts.multi_business.check_m01 import history_digest

ROOT = Path(__file__).resolve().parents[3]
DOCS = ROOT / "docs/ai-agent-multi-business"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def repo_file(path):
    resolved = (ROOT / path).resolve()
    require(resolved.is_relative_to(ROOT), "manifest path outside repo")
    return resolved


def verify_lineage(state):
    link = {"path": state["manifest"], "sha256": state["manifest_sha256"]}
    current = {}
    manifests = []
    superseded = set()
    while link:
        file = repo_file(link["path"])
        require(
            file not in manifests and digest(file) == link["sha256"], "manifest lineage changed"
        )
        manifests.append(file)
        manifest = read(file)
        for entry in manifest["files"]:
            name, sha = entry["path"], entry["sha256"]
            if name in current:
                require(
                    current[name] == sha or name in superseded,
                    f"undocumented archive source drift: {name}",
                )
            else:
                require(digest(repo_file(name)) == sha, f"pinned file changed: {name}")
                current[name] = sha
        superseded.update(x["path"] for x in manifest.get("superseded_parent_files", ()))
        link = manifest.get("parent")
    return len(manifests), len(current)


def verify_demo(entry, trace):
    row = trace["cells"][entry["cell"]]
    require(
        row["arm"] == "G" and row["family"] == entry["case"] and row["variant"] == "changed",
        f"wrong archived cell for {entry['case']}",
    )
    require(row["score"]["strict_success"] == 1, f"archived case failed: {entry['case']}")
    require(
        row["score"]["cost"]["clarifications"] == entry["clarifications"],
        "clarification count changed",
    )
    claims = {claim["goal_id"]: claim for claim in row["reply"]["claims"]}
    for goal, expected in entry["claims"].items():
        require(
            all(k in claims[goal] and claims[goal][k] == v for k, v in expected.items()),
            f"claim mismatch: {entry['case']}/{goal}",
        )
    observations = row["observation_log"]
    for policy, scope in (
        ("observed_tools", observations),
        ("tools_after_change", [o for o in observations if o["phase"] == 1]),
    ):
        counts = Counter(obs["tool"] for obs in scope)
        require(
            all(counts[tool] == count for tool, count in entry[policy].items()),
            f"tool count mismatch: {entry['case']}/{policy}",
        )
    return {"case": entry["case"], "messages": row["messages"], "answer": row["reply"]["answer"]}


def verify():
    state = read(DOCS / "STATE.json")
    matrix = read(DOCS / "m07-run-matrix.json")
    track = state["m06_followup"]
    require(state["research_decision"] in {"NO_GO", "INCONCLUSIVE"}, "wrong closeout branch")
    require(
        matrix["scientific_decision"] == state["research_decision"],
        "decision differs from ledger state",
    )
    require(
        track["additional_budget_vnd"] == track["provider_attempts_allocated"] == 0,
        "expansion budget changed",
    )
    require(
        track["held_out"] == matrix["freeze"]["held_out"] == "UNOPENED", "held-out status changed"
    )
    require(not any(matrix["resource_ceiling"].values()), "execution budget must be zero")
    require(
        matrix["freeze"]["test_matrix"] is None
        and matrix["freeze"]["test_dataset"] is None
        and not matrix["m08"]["formal_eligible"],
        "unexpected formal admission",
    )
    manifests, pinned = verify_lineage(state)
    for item in matrix["archived_runs"]:
        data = read(repo_file(item["path"]))
        if "cells" in item:
            require(len(data["cells"]) == item["cells"], "archive row count changed")
        else:
            require(data["report"]["paired_variants"] == item["pairs"], "pilot pair count changed")
    with repo_file(matrix["review"]["ballot"]).open(encoding="utf-8-sig", newline="") as file:
        ballots = list(csv.DictReader(file))
    require(
        matrix["review"]["human_ballots"]
        == state["current_execution"]["human_ballots_received"]
        == 0
        and not any(row["completed_at"] or row["reviewer_id"] for row in ballots),
        "human review status changed",
    )
    require(
        history_digest() == read(DOCS / "evidence/m05-checks.json")["locked_history"],
        "Phase 5 archive changed",
    )
    trace = read(repo_file(matrix["demo"]["trace"]))
    demo = [verify_demo(entry, trace) for entry in matrix["demo"]["cases"]]
    require(len({row["case"] for row in demo}) == len(demo) == 5, "unexpected demo selection")
    if state["last_completed"] == "M07":
        m08 = next(step for step in state["steps"] if step["id"] == "M08")
        require(
            m08["status"] == "NOT_APPLICABLE" and state["next_step"] == "M09",
            "closeout handed off to wrong step",
        )
    return {
        "manifests": manifests,
        "pinned_files": pinned,
        "demo_cases": len(demo),
        "decision": state["research_decision"],
        "formal_eligible": False,
        "new_agent_cells": 0,
        "new_provider_calls": 0,
        "paid_vnd": 0,
    }, demo


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--show-demo",
        action="store_true",
        help="Print saved fixture transcripts without running agents",
    )
    options = parser.parse_args()
    summary, demo = verify()
    if options.show_demo:
        sys.stdout.reconfigure(encoding="utf-8")
        summary["archived_demo"] = demo
    print(json.dumps(summary, ensure_ascii=not options.show_demo, indent=2))


if __name__ == "__main__":
    main()
