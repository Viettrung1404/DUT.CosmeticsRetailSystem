"""Export M13's saved evidence and package it for offline review."""

import argparse
import json
import re
import sqlite3
from collections import Counter
from contextlib import closing
from pathlib import Path
from statistics import median
from zipfile import ZIP_DEFLATED, ZipFile

from research.multi_business.m11.runner import SCHEDULE
from research.multi_business.m12.cases import TEST_CASES
from research.multi_business.m12.chat import DEMO
from research.multi_business.m12.transport import DOCS, ROOT, Journal, digest, liability
from research.multi_business.m13.admission import CHECKPOINT
from research.multi_business.m13.cases import FRESH
from research.multi_business.m13.run import MANIFEST, VERSIONS, verify_release

EVIDENCE = DOCS / "evidence"
TRACE = EVIDENCE / "m13-real-trace.json"
RESULTS = EVIDENCE / "m13-results.json"
LEDGER = DOCS / "m13-ledger.jsonl"
AUDIT = EVIDENCE / "m13-m12-failure-audit.json"
REPORT = DOCS / "16_context_state_engineering_report.md"
PACKAGE = DOCS / "review/glowup-m13-review.zip"
SECRET = re.compile(
    rb"gsk_[a-z0-9]{20,}|gh[pousr]_[a-z0-9]{20,}|"
    rb"(?:postgres(?:ql)?|redis)://[^\s]+:[^\s]+@|"
    rb"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|"
    rb"\beyJ[a-z0-9_-]{8,}\.eyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}",
    re.IGNORECASE,
)


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", "utf-8")


def snapshot():
    with closing(sqlite3.connect(f"{CHECKPOINT.as_uri()}?mode=ro", uri=True)) as db:
        return {
            "attempts": Journal.read_attempts(db),
            "cases": {
                k: json.loads(v) for k, v in db.execute("SELECT id,outcome FROM cases ORDER BY id")
            },
        }


def meter(attempts):
    usage = [r["usage"] for r in attempts if r.get("usage")]
    latencies = [r["latency_ms"] for r in attempts if "latency_ms" in r]
    return {
        "requests_reserved_or_dispatched": len(attempts),
        "remaining_under_m13_cap": 80 - len(attempts),
        "pending_requests": sum(r["state"] == "pending" for r in attempts),
        "response_http": dict(Counter(str(r.get("http", "none")) for r in attempts)),
        "errors": dict(Counter(r["error"] for r in attempts if r.get("error"))),
        "provider_usage_rows": len(usage),
        "actual_input_tokens": sum(u["input_tokens"] for u in usage),
        "actual_output_tokens": sum(u["output_tokens"] for u in usage),
        "actual_reasoning_tokens_subset_of_output": sum(
            r.get("reasoning_tokens", 0) for r in attempts
        ),
        "reserved_input_plus_output": sum(
            r["reserved_input"] + r["reserved_output"] for r in attempts
        ),
        "daily_token_liability": sum(liability(r) for r in attempts),
        "provider_latency_ms_median": median(latencies) if latencies else None,
    }


def acceptance(trace):
    version = VERSIONS["regression"]
    rows = trace["cases"]
    matrix = {
        "regression": [f"{version}/regression/{f}/{v}/{a}/0" for f, v, a in SCHEDULE],
        **{
            stage: [f"{version}/{stage}/{name}" for name in cases]
            for stage, cases in (("demo", DEMO), ("legacy", TEST_CASES), ("fresh", FRESH))
        },
    }
    summary = {}
    for stage, ids in matrix.items():
        scores = {}
        for identity in ids:
            if identity not in rows:
                continue
            row = rows[identity]
            attempts = [r for r in trace["attempts"] if r["scenario"] == identity]
            contexts = row.get("contexts", []) + [
                context for turn in row.get("turns", []) for context in turn["contexts"]
            ]
            scores[identity] = {
                "pass": row["score"]["strict_success"] if "score" in row else row.get("passed"),
                "reasons": [row.get("terminal_reason")]
                if "score" in row
                else [turn["reason"] for turn in row.get("turns", [])],
                "issues": row.get("issues", []),
                "failed_goals": [
                    key for key, ok in row.get("score", {}).get("goals", {}).items() if not ok
                ],
                "physical_business_http": sum(
                    turn["metrics"]["physical_backend_http"] for turn in row.get("turns", [])
                ),
                "business_observations": len(row.get("observations", [])),
                "wrong_entity": row["score"]["wrong_entity"]["count"] if "score" in row else None,
                "latency_ms": [turn["metrics"]["latency_ms"] for turn in row.get("turns", [])],
                "model_requests": len(attempts),
                "schema_repair_attempts": sum(bool(c["repair"]) for c in contexts),
                "schema_repaired_with_decoded_slots": sum(
                    bool(c["repair"] and c.get("applied_plans")) for c in contexts
                ),
            }
        summary[stage] = {
            "planned": len(ids),
            "settled": len(scores),
            "passed": sum(bool(row["pass"]) for row in scores.values()),
            "missing": [i for i in ids if i not in scores],
            "rows": scores,
        }
    return summary


def audit_m12():
    old = json.loads((EVIDENCE / "m12-real-trace.json").read_text("utf8"))["cases"]
    defects = {
        "D1": "S compared raw and canonical search strings although source IDs agreed",
        "B2": "budget correction inserted a reference phrase into search instead of keeping selection",
        "P1": "tracking intent omitted, product text retained clause or old order remained selected",
    }
    rows = []
    for identity, row in old.items():
        if row["phase"] == "regression" and not row["score"]["strict_success"]:
            rows.append(
                {
                    "id": identity,
                    "reason": row["terminal_reason"],
                    "diagnosis": defects[row["family"]],
                    "goals": row["score"]["goals"],
                    "diagnostics": row["score"]["diagnostics"],
                    "last_failures": row["failures"][-3:],
                }
            )
        if identity.endswith("/new/inventory_other_store"):
            rows.append(
                {
                    "id": identity,
                    "diagnosis": "empty search after duplicated category prefix",
                    "issues": row["issues"],
                    "searches": [
                        json.loads(o["requested_json"])
                        for t in row["turns"]
                        for o in t["tools"]
                        if o["tool"] == "search"
                    ],
                }
            )
    return rows


def bundle(release):
    extra = [
        REPORT,
        MANIFEST,
        RESULTS,
        TRACE,
        LEDGER,
        AUDIT,
        DOCS / "STATE.json",
        DOCS / "review/m13_runtime.md",
        DOCS / "review/m11_runtime.md",
        DOCS / "RUNBOOK.md",
        EVIDENCE / "m13-offline-controls.json",
        EVIDENCE / "m13-legacy-offline-controls.json",
        EVIDENCE / "m13-v1-manifest.json",
        EVIDENCE / "m13-v2-manifest.json",
        EVIDENCE / "m13-v3-manifest.json",
        EVIDENCE / "m13-v1-source.zip",
        EVIDENCE / "m13-v2-source.zip",
        EVIDENCE / "m13-v3-source.zip",
        ROOT / "ai-service/scripts/multi_business/handoff_m13.py",
        ROOT / "ai-service/scripts/multi_business/check_m13_offline.py",
    ]
    members = {path.relative_to(ROOT).as_posix(): path.read_bytes() for path in extra}
    members.update({name: (ROOT / name).read_bytes() for name in release["files"]})
    members["README.md"] = (
        b"# GlowUp M13 review\n\n"
        b"[Report](docs/ai-agent-multi-business/16_context_state_engineering_report.md)\n\n"
        b"[Runtime and reproduction](docs/ai-agent-multi-business/review/m13_runtime.md)\n"
    )
    for name, data in members.items():
        if ".env" in Path(name).parts or "account-evidence" in name or SECRET.search(data):
            raise ValueError("review package contents rejected")
        if name.endswith(".zip"):
            with ZipFile(ROOT / name) as archive:
                if archive.testzip() is not None or any(
                    ".env" in member
                    or "account-evidence" in member
                    or SECRET.search(archive.read(member))
                    for member in archive.namelist()
                ):
                    raise ValueError("review archive contents rejected")
    temporary = PACKAGE.with_suffix(".tmp")
    with ZipFile(temporary, "w", ZIP_DEFLATED) as archive:
        for name, data in sorted(members.items()):
            archive.writestr(name, data)
    with ZipFile(temporary) as archive:
        if (
            archive.testzip() is not None
            or set(archive.namelist()) != members.keys()
            or any(archive.read(name) != data for name, data in members.items())
        ):
            raise ValueError("review package mismatch")
    temporary.replace(PACKAGE)
    save(EVIDENCE / "m13-package-check.json", {"members": len(members), "sha256": digest(PACKAGE)})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", action="store_true")
    args = parser.parse_args()
    verify_release()
    release = json.loads(MANIFEST.read_text("utf8"))
    trace = snapshot()
    if SECRET.search(json.dumps(trace, ensure_ascii=False).encode()):
        raise ValueError("review trace contents rejected")
    by_release = {
        version: meter([r for r in trace["attempts"] if r["scenario"].split("/")[0] == version])
        for version in sorted({r["scenario"].split("/")[0] for r in trace["attempts"]})
    }
    for row in by_release.values():
        row.pop("remaining_under_m13_cap")
    result = {
        "release": release["release"],
        "meter": meter(trace["attempts"]),
        "meter_by_release": by_release,
        "acceptance": acceptance(trace),
    }
    save(TRACE, trace)
    save(RESULTS, result)
    save(AUDIT, audit_m12())
    LEDGER.write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in trace["attempts"]), "utf8"
    )
    if args.package:
        bundle(release)
    print(
        json.dumps(
            {
                "meter": result["meter"],
                "stages": {
                    stage: {k: v for k, v in row.items() if k not in {"rows", "missing"}}
                    for stage, row in result["acceptance"].items()
                },
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
