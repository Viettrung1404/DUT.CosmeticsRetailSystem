"""Read-only verification for the technical snapshot and live repeat check."""

import json
import re

from annotation.blind12 import DOC, PRIVATE, prepare, report
from annotation.round2_data import load, sha
from evaluation.g3_score import decide
from evaluation.stage3s import signature


def main():
    state = load(DOC / "STATE.json")
    ledger = [
        json.loads(line) for line in (DOC / "ledger.jsonl").read_bytes().splitlines()
    ]
    if state["signature"] != signature() or ledger != list(state["steps"].values()):
        raise ValueError("Snapshot or ledger mismatch")
    for event in ledger:
        for name, digest in event["files"].items():
            if sha(DOC / name) != digest:
                raise ValueError(f"Evidence drift: {name}")
    for doc in DOC.glob("*.md"):
        for relative in re.findall(
            r"\]\((?!https?://)([^)]+)\)", doc.read_text(encoding="utf8")
        ):
            if not (doc.parent / relative).is_file():
                raise ValueError(f"Missing link: {relative}")
    results = load(DOC / "results.json")
    metrics = results["metrics"]
    control = max(
        (k for k in metrics if k.startswith("lex")), key=lambda k: metrics[k]["pair"]
    )
    check = decide(
        metrics["two_stage"], metrics[control], results["delta"][control]["ci"]
    )
    if check != results["decision"] or control != results["control"]:
        raise ValueError("Decision drift")
    if (check["A"], check["B"]) != (state["3A"], state["3B"]):
        raise ValueError("State drift")
    batch, ref = prepare()
    blind = report(batch, ref, load(PRIVATE / "session.json"))
    live = load(DOC / state["steps"]["S3"]["source"])
    # During drafting, active seconds can advance between published saves.
    if blind["status"] == "WAITING_USER":
        blind.pop("seconds")
        live.pop("seconds")
    if blind != live:
        raise ValueError("Blind summary drift")
    print("3A", check["A"], "3B", check["B"], "STOP before P14")
    print("S3", blind)


if __name__ == "__main__":
    main()
