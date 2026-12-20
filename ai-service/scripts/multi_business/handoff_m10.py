"""Read the pinned M10 inputs and build or verify the reviewer ZIP without running an agent."""

import argparse
import hashlib
import io
import json
import re
from pathlib import Path, PurePosixPath
from statistics import mean, median
from urllib.parse import unquote
from zipfile import ZIP_DEFLATED, ZipFile

from scripts.multi_business.check_m07 import DOCS, ROOT, digest, read, require, verify

EVIDENCE = DOCS / "evidence"
AUDIT = EVIDENCE / "m10-archive-audit.json"
EXAMPLES = EVIDENCE / "m10-trace-examples.json"
FAMILIES = ("B1", "B2", "D1", "D2", "P1", "P2")
ARMS = ("G", "S", "F")
VARIANTS = ("stable", "changed")
METERS = (
    "logical_calls",
    "adapter_attempts",
    "physical_http",
    "model_calls",
    "tokens_in_reserved",
    "tokens_out_reserved",
    "tokens_in_reported",
    "tokens_out_reported",
    "retries",
)
DOC_NAMES = (
    "02_research_spec.md",
    "03_adapter_contracts.md",
    "04_harness_and_scoring.md",
    "05_g_baseline_and_failures.md",
    "06_scope_mechanism.md",
    "07_pilot_report.md",
    "08_evaluation_protocol.md",
    "09_evaluation_results.md",
    "10_integration_and_demo.md",
    "11_final_report.md",
    "12_handoff.md",
    "RUNBOOK.md",
    "STATE.json",
    "ledger.jsonl",
    "m06-pilot-budget.json",
    "m07-run-matrix.json",
    "review/README.md",
    "review/ballot.csv",
    "review/m10_agent_review.md",
)
EVIDENCE_NAMES = (
    "m06-six-family-pilot.json",
    "m08-evaluation-results.json",
    "m09-integration-checks-v2.json",
    "m09-browser-checks.json",
    AUDIT.name,
    EXAMPLES.name,
)
PRIVATE_MARKERS = re.compile(
    rb"(?i)(?:eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{10,}"
    rb"|(?:bearer[ \t]+|api[_-]?key[ \t]*=[ \t]*)[A-Za-z0-9_-]{16,}"
    rb"|-----begin [A-Z ]*private key-----|sk-(?:proj-)?[A-Za-z0-9_-]{18,}"
    rb"|[A-Za-z0-9.%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})"
)
LINK = re.compile(r"\[[^\]\n]+\]\(([^)\s]+)\)")


def encoded(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def plan_hash(data):
    packed = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(packed.encode("utf-8")).hexdigest()


def name(path):
    return path.relative_to(ROOT).as_posix()


def observed_refusals(cell):
    return [
        (c["goal_id"], c.get("reason"))
        for c in (cell["reply"] or {}).get("claims", [])
        if c["status"] == "unknown"
    ]


def audit():
    archive, _ = verify()
    sources = {
        p: read(EVIDENCE / f"{p}.json")
        for p in (
            "m03-reference-traces",
            "m04-g-initial-v1",
            "m04-g-mock-traces",
            "m04-initial-plans",
            "m05-replay-traces",
            "m05-scope-diagnostics",
            "m06-six-family-pilot",
            "m08-evaluation-results",
            "m09-integration-checks-v2",
            "m09-browser-checks",
        )
    }
    raw = sources["m05-replay-traces"]["cells"]
    version = sources["m05-replay-traces"]["version"]
    base = {
        (f, v, a): raw[f"{version}/{f}/{v}/m04/{a}/0"]
        for f in FAMILIES
        for v in VARIANTS
        for a in ARMS
    }
    faults = {f"{version}/{f}/changed/fault/{a}/0" for f in ("D1", "B1") for a in ARMS}
    require(len(raw) == len(base) + len(faults) and faults <= raw.keys(), "unexpected replay grid")
    require(all(raw[k]["score"]["strict_success"] == 1 for k in faults), "fault control mismatch")
    final_g = sources["m04-g-mock-traces"]["cells"]
    export = sources["m04-initial-plans"]
    require(
        export["source_trace_sha256"] == digest(EVIDENCE / "m04-g-mock-traces.json"),
        "M04 plan source changed",
    )
    require(export["plans"] == {k: r["initial_plan"] for k, r in final_g.items()}, "M04 plan drift")
    plans = {(r["family"], r["variant"]): r["initial_plan"] for r in final_g.values()}
    formal = sources["m08-evaluation-results"]["formal_execution"]
    require(
        formal["status"] == "NOT_RUN"
        and formal["freeze"] == "NOT_STARTED"
        and formal["cells_scheduled"] == formal["cells_completed"] == 0
        and formal["coverage"] is formal["ci95_pp"] is formal["attempt_ledger"] is None
        and not formal["missing_cell_ids"],
        "unexpected formal execution",
    )
    rows = sources["m08-evaluation-results"]["archived_pilot"]
    table = {(r["family"], r["variant"], r["arm"]): r for r in rows["rows"]}
    included = {key for key in base if key[2] != "F" or key[1] == "changed"}
    require(
        table.keys() == included and len(table) == len(rows["rows"]),
        "M08 pairing/coverage mismatch",
    )
    for key, cell in base.items():
        require(cell["initial_plan"] == plans[key[:2]], f"initial plan mismatch {key}")
        require(
            all(event["mode"] == "mock" for event in cell["model_usage"]), f"nonmock event {key}"
        )
        cost = cell["score"]["cost"]
        require(cost["retries"] == cost["physical_http"] == 0, f"external HTTP or retry {key}")
        require(cost["model_calls"] == len(cell["model_usage"]), f"mock count mismatch {key}")
        if key in table:
            f, v, arm = key
            listed = table[key]
            require(
                listed["archive_cell_id"] == f"{version}/{f}/{v}/m04/{arm}/0"
                and listed["plan_id"] == plan_hash(cell["initial_plan"])
                and listed["strict_success"] == cell["score"]["strict_success"]
                and listed["cost"] == {m: cost[m] for m in METERS},
                f"raw/M08 mismatch {key}",
            )

    def total(arm, keys):
        kept = [base[k]["score"] for k in sorted(keys) if k[2] == arm]
        return {
            "cells": len(kept),
            "strict": sum(r["strict_success"] for r in kept),
            **{m: sum(r["cost"][m] for r in kept) for m in METERS},
        }

    effects = {
        f: 100
        * mean(
            base[f, v, "S"]["score"]["strict_success"] - base[f, v, "G"]["score"]["strict_success"]
            for v in VARIANTS
        )
        for f in FAMILIES
    }
    costs = {a: total(a, included) for a in ARMS}
    require(
        effects == rows["family_effects_pp"]
        and mean(effects.values()) == rows["paired_S_minus_G_pp"]
        and rows["ci95_pp"] is None
        and rows["outcomes"] == {"tie_pass": 12}
        and all(row["cells"] == row["strict"] for row in costs.values())
        and all(
            all(row[m] == rows["cost_by_arm"][arm][m] for m in METERS) for arm, row in costs.items()
        ),
        "M08 estimate/cost drift",
    )
    changed_g = total("G", {key for key in included if key[1] == "changed"})
    f_delta = {m: costs["F"][m] - changed_g[m] for m in ("logical_calls", "adapter_attempts")}
    pilot = sources["m06-six-family-pilot"]["report"]
    require(
        f_delta
        == {
            m: pilot["F_changed_only"][f"F_minus_G_{tag}"]
            for m, tag in (("logical_calls", "logical"), ("adapter_attempts", "adapter"))
        },
        "M06 F drift",
    )
    refs = sources["m03-reference-traces"]["cells"]
    require(set(refs) == {f"{f}-{v}" for f in FAMILIES for v in VARIANTS}, "reference coverage")
    require(
        sum(r["score"]["strict_success"] for r in refs.values()) == pilot["reference_strict"] == 12,
        "reference aggregate mismatch",
    )
    unknown = {
        "/".join(k): [list(item) for item in observed_refusals(base[k])]
        for k in sorted(included)
        if observed_refusals(base[k])
    }
    require(
        unknown == {f"D2/changed/{arm}": [["stock", "store_not_returned"]] for arm in ARMS},
        "unexpected unknown scopes",
    )
    require(
        all(
            base[k]["score"]["feasibility"]
            == ("partial_missing_data" if k[:2] == ("D2", "changed") else "feasible")
            for k in included
        ),
        "feasibility labels changed",
    )
    require(
        not any(
            base[k]["score"]["permission_denials"]["count"]
            or base[k]["score"]["wrong_principal_claims"]
            for k in included
        ),
        "access metric drift",
    )
    require(
        all(
            set(c) == {"messages", "host_labels", "previous_plan", "observations", "failure"}
            for r in final_g.values()
            for c in r["model_contexts"]
        ),
        "planner context schema changed",
    )
    ledger = [
        json.loads(line) for line in (DOCS / "ledger.jsonl").read_text("utf-8-sig").splitlines()
    ]
    prior = [entry for entry in ledger if not entry["id"].startswith("M10-")]
    require(
        len(prior) == 27
        and len({e["id"] for e in ledger}) == len(ledger)
        and all(
            digest(ROOT / e["manifest"]) == e["manifest_sha256"] for e in prior if "manifest" in e
        ),
        "historical ledger or manifest mismatch",
    )
    state = read(DOCS / "STATE.json")
    require(
        archive["decision"] == state["research_decision"] == "INCONCLUSIVE"
        and digest(ROOT / state["repo"]["source_file"]) == state["repo"]["source_sha256"]
        and state["current_execution"]["provider_calls"] == 0
        and state["m07_closeout"]["review"]["human_ballots"] == 0,
        "state/evidence mismatch",
    )
    smoke = sources["m09-integration-checks-v2"]["nest_test"]
    browser = sources["m09-browser-checks"]
    prior_by_id = {e["id"]: e for e in prior}
    require(
        smoke["identity_verified"]
        and smoke["language"] == "mock"
        and sum(r["physical_http"] for r in smoke["operational_metrics"])
        == smoke["physical_http"]
        == prior_by_id["M09-001"]["backend_physical_http_in_checkpoint"]
        and browser["nest_test"]["turns"]
        == browser["fixture"]["turns"]
        == prior_by_id["M09-002"]["turns_per_backend"],
        "M09 checkpoint/ledger mismatch",
    )
    initial = sources["m04-g-initial-v1"]["cells"]
    data = {
        "schema_version": 1,
        "scope": "archive checksum and recount; no new dispatch",
        "source_sha256": {
            name(EVIDENCE / f"{p}.json"): digest(EVIDENCE / f"{p}.json") for p in sources
        },
        "historical_ledger_events_verified": len(prior),
        "paired_families": len(effects),
        "paired_variants": 12,
        "reported_rows": len(included),
        "archive_base_replay_rows": len(base),
        "diagnostic_plan_fault_rows": len(faults),
        "structured_controls": len(sources["m05-scope-diagnostics"]["cases"]),
        "excluded_stable_F_rows": len(FAMILIES),
        "missing_pilot_cells": 0,
        "reference_strict": 12,
        "family_effects_pp": effects,
        "paired_S_minus_G_pp": mean(effects.values()),
        "ci95_pp": None,
        "formal_execution": formal,
        "cost_by_arm": costs,
        "changed_G": changed_g,
        "F_minus_G_on_changed": f_delta,
        "S_median_support_ns": median(
            base[f, v, "S"]["runtime_ns"]["claim_support"] for f in FAMILIES for v in VARIANTS
        ),
        "unknown_claims": unknown,
        "access_denials_in_reported_cells": 0,
        "M04_mock_v1": {
            "strict": sum(r["score"]["strict_success"] for r in initial.values()),
            "mock_calls": sum(r["score"]["cost"]["model_calls"] for r in initial.values()),
        },
        "M04_mock_v2": {
            "strict": sum(r["score"]["strict_success"] for r in final_g.values()),
            "mock_calls": sum(r["score"]["cost"]["model_calls"] for r in final_g.values()),
            "initial_plan_calls_excluded_per_replay_arm": len(plans),
        },
        "M09": {
            "language": smoke["language"],
            "nest_test_smoke_http": smoke["physical_http"],
            "browser_turns_per_backend": browser["nest_test"]["turns"],
        },
    }
    cases = {}
    for f in ("D1", "B2", "D2", "P1"):
        for arm in ("G", "S", "F") if f == "D1" else ("G",):
            cell = base[f, "changed", arm]
            cases[f"{version}/{f}/changed/m04/{arm}/0"] = {
                **{k: cell[k] for k in ("messages", "events", "reply", "score")},
                "observations": [
                    {
                        k: o[k]
                        for k in (
                            "observation_id",
                            "tool",
                            "status",
                            "reason",
                            "phase",
                            "requested_json",
                            "projection_json",
                        )
                    }
                    for o in cell["observation_log"]
                ],
            }
    examples = {
        "label": "assistant-authored development fixture / mock only",
        "source": name(EVIDENCE / "m05-replay-traces.json"),
        "source_sha256": data["source_sha256"][name(EVIDENCE / "m05-replay-traces.json")],
        "cells": cases,
    }
    for path, content in ((AUDIT, data), (EXAMPLES, examples)):
        if path.exists():
            require(read(path) == content, f"retain mismatched checkpoint {path.name}")
        else:
            with path.open("xb") as out:
                out.write(encoded(content))
    return data


def package_members():
    members = {name(DOCS / p): (DOCS / p).read_bytes() for p in DOC_NAMES}
    members.update({name(EVIDENCE / p): (EVIDENCE / p).read_bytes() for p in EVIDENCE_NAMES})
    members.update(
        {
            name(DOCS / f"m{i:02}-manifest.json"): (DOCS / f"m{i:02}-manifest.json").read_bytes()
            for i in range(1, 11)
        }
    )
    members["README.md"] = (DOCS / "review/m10_bundle_readme.md").read_bytes()
    external = set()
    for path, payload in members.items():
        require(
            not PRIVATE_MARKERS.search(payload), f"possible credential or account data in {path}"
        )
        if not path.endswith(".md"):
            continue
        for target in LINK.findall(payload.decode("utf-8-sig")):
            if target.startswith(("https://", "http://", "#")) or target == "PACKAGE_CONTENTS.json":
                continue
            resolved = ((ROOT / path).parent / unquote(target.split("#", 1)[0])).resolve()
            require(
                resolved.is_relative_to(ROOT) and resolved.is_file(),
                f"broken link {path}: {target}",
            )
            if name(resolved) not in members:
                external.add(name(resolved))
    members["PACKAGE_CONTENTS.json"] = encoded(
        {
            "scope": "evidence for reading; repository required for code and full traces",
            "files_sha256": {
                path: hashlib.sha256(raw).hexdigest() for path, raw in sorted(members.items())
            },
            "markdown_links_resolved_in_source_repo_only": sorted(external),
        }
    )
    return members


def check_zip(data, members):
    with ZipFile(data) as bundle:
        paths = bundle.namelist()
        require(
            len(paths) == len(set(paths)) and set(paths) == members.keys(), "ZIP member mismatch"
        )
        require(bundle.testzip() is None, "ZIP read/CRC failed")
        for path in paths:
            require(
                not PurePosixPath(path).is_absolute()
                and ".." not in PurePosixPath(path).parts
                and bundle.read(path) == members[path],
                f"ZIP content mismatch: {path}",
            )


def package(output):
    members = package_members()
    if output.exists():
        check_zip(output, members)
    else:
        out = io.BytesIO()
        with ZipFile(out, "w", compression=ZIP_DEFLATED) as bundle:
            for path, content in sorted(members.items()):
                bundle.writestr(path, content)
        out.seek(0)
        check_zip(out, members)
        with output.open("xb") as handle:
            handle.write(out.getvalue())
        check_zip(output, members)
    return {"files": len(members), "bytes": output.stat().st_size, "sha256": digest(output)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path, help="Build or verify the evidence ZIP")
    args = parser.parse_args()
    data = audit()
    summary = {
        k: data[k]
        for k in (
            "paired_families",
            "paired_variants",
            "reported_rows",
            "missing_pilot_cells",
            "paired_S_minus_G_pp",
        )
    }
    if args.package:
        summary["package"] = package(args.package)
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
