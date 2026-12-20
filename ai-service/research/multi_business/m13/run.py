"""Execute or resume isolated M13 engineering checks."""

import argparse
import json
from pathlib import Path

from research.multi_business.m11.runner import SCHEDULE
from research.multi_business.m12.repair import RevisionTransport
from research.multi_business.m12.run import ACCOUNT, STOPS
from research.multi_business.m12.transport import DOCS, ROOT, Journal, Stop, Transport, digest
from research.multi_business.m13.admission import CHECKPOINT, admit
from research.multi_business.m13.replay import case

DIAGNOSTIC = (("D1", "changed", "S"), ("B2", "changed", "G"), ("P1", "changed", "G"))
VERSIONS = {"diagnostic": "m13-post-v4-diagnostic", "regression": "m13-context-v4"}
MANIFEST = DOCS / "m13-manifest.json"


def verify_release():
    release = json.loads(MANIFEST.read_text("utf8"))
    if release["release"] != VERSIONS["regression"] or not all(
        digest(ROOT / path) == expected for path, expected in release["files"].items()
    ):
        raise Stop("m13_release_manifest_mismatch")


def available(journal, block):
    snapshot = journal.snapshot()
    if block in snapshot["cases"]:
        return False
    if any(r["scenario"] == block for r in snapshot["attempts"]):
        raise Stop("interrupted_case_preserved")
    return True


def has_attempts(journal, block):
    return any(row["scenario"] == block for row in journal.snapshot()["attempts"])


def regression(stage, journal, transport, family_filter=None):
    if stage == "diagnostic":
        runtime = RevisionTransport(transport)
        options = {}
    else:
        from research.multi_business.m13.context import ContextPlanner
        from research.multi_business.m13.evidence import ContextG, ContextS

        runtime = transport
        options = {"planner_type": ContextPlanner, "agents": (ContextG, ContextS)}
    schedule = DIAGNOSTIC if stage == "diagnostic" else SCHEDULE
    for family, variant, arm in schedule:
        if family_filter and family != family_filter:
            continue
        ident = f"{VERSIONS[stage]}/{stage}/{family}/{variant}/{arm}/0"
        if not available(journal, ident):
            continue
        result = case(family, variant, arm, runtime, ident, stage, **options)
        reason = result["terminal_reason"]
        if reason in STOPS and not has_attempts(journal, ident):
            print(json.dumps({"id": ident, "state": "not_started", "reason": reason}), flush=True)
            break
        journal.case(ident, result)
        print(
            json.dumps({"id": ident, "pass": result["score"]["strict_success"], "reason": reason}),
            flush=True,
        )
        if reason in STOPS:
            break


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "stage", choices=["status", "diagnostic", "regression", "demo", "legacy", "fresh"]
    )
    parser.add_argument("--account-evidence", type=Path, default=ACCOUNT)
    parser.add_argument("--family", choices=["D1", "B2", "P1"])
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    journal = Journal(CHECKPOINT)
    if args.stage == "status":
        snapshot = journal.snapshot()
        if args.out:
            with args.out.open("x", encoding="utf8") as out:
                json.dump(snapshot, out, ensure_ascii=False, indent=2)
        print(json.dumps({"attempts": len(snapshot["attempts"]), "cases": len(snapshot["cases"])}))
        return
    account, key, receipt = admit(args.account_evidence)
    print(json.dumps({"admission": receipt}), flush=True)
    if args.stage != "diagnostic":
        verify_release()
    transport = Transport(journal, account, key)
    if args.stage in VERSIONS:
        regression(args.stage, journal, transport, args.family)
    else:
        from research.multi_business.m13.chat import live

        live(args.stage, journal, transport)


if __name__ == "__main__":
    main()
