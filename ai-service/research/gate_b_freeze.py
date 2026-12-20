"""Verify and freeze Gate B from existing development artifacts, without transport access."""

import argparse
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from importlib.metadata import version

from app import llm_gateway as llm
from app.slot_wire import ROLE_STORE_GUIDANCE, SKU_ROUTER_PROFILE, slot_profile
from research.dataset import load_manifest
from research.gate_b_autonomous import LEDGER, prior_development_attempts, tokens
from research.gate_b_development import OUT, STAGES, digest, qualify_pilot, rate_delayed_cells, read
from research.gate_b_probes import SKU_ROUTER, SKU_ROUTER_FULL, capability, evaluate_content, plan
from research.llm_baselines import SLOT_RULES, TOOLS, CompactResolvedDecision, role_scoped_envelopes
from research.phase3b import calibrate
from research.phase3c import CONFIG, run, summarize
from research.phase4_close import REPO, ROOT, module_imports, repo_path
from research.runner import DEFAULT

LOCK = OUT / "gate-b-baseline-freeze-v1.json"
MAIN = "gate-b-autonomous-development-sku-router.json"
CONTINUATION = "gate-b-autonomous-development-sku-router-continuation.json"
ANCHOR = "gate-b-autonomous-09-named-sku.json"


def require(condition, error):
    if not condition:
        raise SystemExit(error)


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def file_hash(path):
    return digest(path.read_bytes())


def source_closure():
    paths = {
        *(
            ROOT / f"{name}.py"
            for name in (
                "research/gate_b_freeze",
                "research/gate_b_development",
                "app/backend_reads",
                "app/agent_runtime",
                "app/__init__",
                "research/__init__",
            )
        ),
        ROOT / "pyproject.toml",
        ROOT / "uv.lock",
    }
    pending = [p for p in paths if p.suffix == ".py"]
    while pending:
        for name in module_imports(pending.pop()):
            if not name.startswith(("app.", "research.")):
                continue
            module = ROOT.joinpath(*name.split(".")).with_suffix(".py")
            if module.is_file() and module not in paths:
                paths.add(module)
                pending.append(module)
    return {repo_path(p): file_hash(p) for p in sorted(paths)}


class EvidenceGateway:
    """Reconstruct each exact request and replay its sanitized archived response."""

    mode = "live"

    def __init__(self, cap, attempts, cell, deadline_ms, deadline_stop):
        self.capability, self.attempts, self.cell = cap, attempts, cell
        self.events, self.observations = [], []
        self.contracts = {}
        self.elapsed_ns = 0
        self.deadline_ms, self.deadline_stop = deadline_ms, deadline_stop

    def clock(self):
        return self.elapsed_ns

    def call(self, request, schema, **_options):
        require(request.data_class == "synthetic_public", f"Wrong data class: {self.cell}")
        if llm.SENSITIVE.search(request.system + "\n" + request.input):
            raise llm.GatewayError("privacy_blocked")
        raw = llm.wire_bytes(self.capability, request, schema)
        reserve = len(raw) + 128 + request.max_output
        if reserve > 8000:
            raise llm.GatewayError("development_request_exceeds_tpm")
        offset = len(self.events)
        body = json.loads(raw)
        contract = {
            "arm": request.task,
            "system": body["messages"][0]["content"],
            "response_format": body["response_format"],
            "temperature": body["temperature"],
            "max_completion_tokens": body["max_completion_tokens"],
            "reasoning_effort": body.get("reasoning_effort"),
        }
        self.contracts[digest(canonical(contract))] = contract
        require(offset < len(self.attempts), f"Missing recorded turn: {self.cell}/{offset + 1}")
        recorded = self.attempts[offset]
        require(
            (recorded["number"], recorded["wire_hash"], recorded["reserve"], recorded["status"])
            == (offset + 1, digest(raw), reserve, "finished"),
            f"Wire mismatch: {self.cell}",
        )
        if request.task == "B2":
            obs = json.loads(request.input)["observations"]
            self.observations.append(obs)
            require(
                recorded["observations"]
                == {
                    "count": len(obs),
                    "sha256": digest(json.dumps(obs, sort_keys=True).encode()),
                }
                and recorded["schema"] == schema.__name__,
                f"Observation mismatch: {self.cell}",
            )
        event = recorded["event"]
        self.events.append(event)
        self.elapsed_ns += round(event["latency_ms"] * 1_000_000)
        if self.deadline_stop and len(self.events) == len(self.attempts):
            self.elapsed_ns = self.deadline_ms * 1_000_000
        if recorded["error"]:
            raise llm.GatewayError(recorded["error"])
        value = llm.TurnResponse.model_validate(recorded["response"])
        require(
            schema.model_validate_json(recorded["reply"]["content"]).model_dump(mode="json")
            == value.value,
            f"Raw output mismatch: {self.cell}",
        )
        return value


def replay_cell(cap, data, task, fit, catalog, cell, archived, attempts, deadline_stop):
    arm, iteration_cap, _ = cell.split("/")
    gateway = EvidenceGateway(cap, attempts, cell, archived["trace"]["deadline_ms"], deadline_stop)
    actual = run(
        data,
        task,
        arm,
        int(iteration_cap),
        fit,
        catalog,
        run_key="gate-b-live",
        gateway=gateway,
        clock=gateway.clock,
    )
    for field in (
        "pred_fields",
        "input_doc_keys",
        "actions",
        "proposal",
        "error",
        "result",
        "oracle",
    ):
        require(canonical(actual[field]) == canonical(archived[field]), f"{cell} differs: {field}")
    require(len(gateway.events) == len(attempts), f"Unused recorded attempt: {cell}")
    return gateway


def score(rows, physical):
    stats = summarize(rows)
    for name in ("p50_mock_ms", "p95_mock_ms", "http_429_mock"):
        stats[name.replace("mock", "live")] = stats.pop(name)
    stats["cloud_egress_attempts"] = physical
    return stats


def backend_evidence():
    root = OUT / "gate-b-closeout-backend"
    counts = {}
    for name, rows, passed, size in (
        ("nest-summary.json", "results", "passed", 35),
        ("handoff.json", "results", "passed", 21),
        ("phase3f.json", "cases", "pass", 21),
    ):
        report = read(root / name)
        require(len(report[rows]) == size and all(r[passed] for r in report[rows]), name)
        counts[name] = size
    nest = read(root / "nest-summary.json")
    handoff = read(root / "handoff.json")
    adapter = read(root / "phase3f.json")
    require(
        nest["physicalHttpAttempts"] == 56
        and len((root / "nest-http.jsonl").read_bytes().splitlines()) == 56
        and nest["before"] == nest["after"]
        and handoff["liveHttpAttempts"] == 22
        and handoff["faultHttpAttempts"] == 3
        and adapter["physical_adapter_attempts"] == 27
        and adapter["business_counts_before"] == adapter["business_counts_after"]
        and adapter["cluster"]["dockerAndTcpIdentityMatch"],
        "Backend attempt or isolation receipts differ",
    )
    evidence = read(root / "verification.json")
    require(
        all(file_hash(REPO / p) == h for p, h in evidence["sourceSha256"].items()),
        "Backend source drift",
    )
    require([r["status"] for r in evidence["scores"]["authCurrent"]] == [401, 401], "Auth failures")
    migration = read(OUT / "gate-b-backend/migration.json")
    require(
        migration["retained"]["migrationCount"] == migration["clean"]["migrationCount"] == 45,
        "Migration count mismatch",
    )
    return counts


def build():
    cap = capability(SKU_ROUTER)
    ledger, original, continuation = read(LEDGER), read(OUT / MAIN), read(OUT / CONTINUATION)
    _, qualified = qualify_pilot(OUT / ANCHOR, cap, ledger["blocks"])
    require(
        qualified == original["profile"]["qualified_probes"], "Qualification provenance changed"
    )
    for request, schema, expected in plan(SKU_ROUTER_FULL):
        receipt = qualified[request.task]
        source = OUT / receipt["source"]
        row = next(r for r in read(source)["rows"] if r["probe"] == request.task)
        require(
            evaluate_content(row["reply"], schema, expected)["semantic_match"] is True,
            f"Raw probe failed: {request.task}",
        )

    data = load_manifest(DEFAULT)
    tasks = {t.taskId: t for t in data.tasks}
    require(
        len(tasks) == 25 and all(t.split == "development" for t in tasks.values()), "Wrong split"
    )
    catalog = tuple((sku, data.products[v.product].role) for sku, v in data.variants.items())
    roles = tuple(sorted({role for _, role in catalog}))
    fit = calibrate(data)
    require(file_hash(DEFAULT) == original["profile"]["data_sha256"], "Dataset mismatch")
    require(cap.model_dump(mode="json") == original["profile"]["capability"], "Capability drift")
    schemas = [*role_scoped_envelopes(roles), CompactResolvedDecision]
    for field, schema in zip(
        ("adaptive_wire_schema_sha256", "named_sku_adaptive_schema_sha256"),
        schemas[2:],
        strict=True,
    ):
        require(
            digest(json.dumps(schema.model_json_schema(), sort_keys=True).encode())
            == original["profile"][field],
            f"Schema drift: {field}",
        )
    cases = {f"{arm}/{n}/{task}" for arm, n in STAGES for task in tasks}
    require(original["status"] == continuation["status"] == "complete", "Incomplete matrix")
    require(set(original["rows"]) == cases, "Original matrix coverage mismatch")
    continuation_cells = set(rate_delayed_cells(original))
    cont_profile = continuation["profile"]["continuation"]
    require(
        set(continuation["rows"]) == continuation_cells == set(cont_profile["cells"])
        and cont_profile["parent"] == MAIN
        and cont_profile["sha256"] == file_hash(OUT / MAIN)
        and {k: v for k, v in continuation["profile"].items() if k != "continuation"}
        == original["profile"],
        "Continuation provenance mismatch",
    )
    prefixes = defaultdict(list)
    for attempt in original["attempts"]:
        prefixes[attempt["cell"]].append(attempt)
    require(
        len(original["attempts"]) == 87 and len(continuation["attempts"]) == 1,
        "Attempt count drift",
    )
    deadline_stops = {
        cell
        for cell, row in original["rows"].items()
        if row["result"]["status"] == "budget_exhausted"
        and row["trace"]["runtime_ns"] > row["trace"]["deadline_ms"] * 1_000_000
    }
    contracts = {}
    for cell, row in original["rows"].items():
        task = tasks[cell.split("/")[-1]]
        checked = replay_cell(
            cap,
            data,
            task,
            fit[task.familyId],
            catalog,
            cell,
            row,
            prefixes[cell],
            cell in deadline_stops,
        )
        contracts.update(checked.contracts)
    for arm, n in STAGES:
        prefix = f"{arm}/{n}"
        rows = [row for cell, row in original["rows"].items() if cell.startswith(prefix + "/")]
        physical = sum(len(v) for k, v in prefixes.items() if k.startswith(prefix + "/"))
        require(score(rows, physical) == original["scorecard"][prefix], f"Score drift: {prefix}")

    adaptive = {}
    for cell, row in continuation["rows"].items():
        task = tasks[cell.split("/")[-1]]
        suffix = [a for a in continuation["attempts"] if a["cell"] == cell]
        replay = replay_cell(
            cap, data, task, fit[task.familyId], catalog, cell, row, prefixes[cell] + suffix, False
        )
        contracts.update(replay.contracts)
        previews = [
            o for o in replay.observations[-1] if o["tool"] == "preview" and o.get("code") == 200
        ]
        adaptive[cell] = {
            "prefix_attempts": len(prefixes[cell]),
            "new_attempts": len(suffix),
            "observations_on_final_request": len(replay.observations[-1]),
            "successful_preview_observations": len(previews),
            "result": row["result"],
            "oracle_success": row["oracle"]["success"],
        }
    witness = adaptive["B2/5/U04"]
    require(
        witness["successful_preview_observations"] == 4
        and witness["oracle_success"]
        and witness["result"]["status"] == "verified"
        and witness["result"]["amount"] == 360000,
        "Adaptive witness did not pass",
    )

    # Preserve the original scorecard. Substitute only into this labeled sensitivity projection.
    cap5 = {k: v for k, v in original["rows"].items() if k.startswith("B2/5/")}
    cap5.update(continuation["rows"])
    sensitivity = score(
        list(cap5.values()), original["scorecard"]["B2/5"]["cloud_egress_attempts"] + 1
    )
    provider = [read(OUT / b["artifact"]) for b in ledger["blocks"]]
    for block, report in zip(ledger["blocks"], provider, strict=True):
        require(len(report["events"]) == block["attempts"], "Pilot block attempt mismatch")
        if block.get("manifest_sha256"):
            require(
                file_hash((OUT / block["artifact"]).with_suffix(".manifest.json"))
                == block["manifest_sha256"],
                "Ledger manifest digest drift",
            )
    measurement = list(prior_development_attempts())
    sub = [a for a in measurement if a["diagnostic"]]
    diag_count = sum(b["attempts"] for b in ledger["blocks"]) + len(sub)
    reserved = sum(b["reserved"] for b in ledger["blocks"])
    diag_reserve = reserved + sum(a["reserve"] for a in sub)
    total_reserve = reserved + sum(a["reserve"] for a in measurement)
    end = datetime.fromisoformat(continuation["attempts"][-1]["started_utc"])
    day = sum(
        x["accounted_tokens"]
        for x in original["prior_usage"]
        if end - timedelta(days=1) < datetime.fromisoformat(x["recorded_utc"]) <= end
    )
    latest = original["attempts"] + continuation["attempts"]
    day += sum(tokens(a["event"], a["reserve"], a["reply"]) for a in latest)
    require(
        (diag_count, diag_reserve, total_reserve, day) == (33, 142015, 1105123, 170456)
        and diag_count <= ledger["diagnostic_attempts_limit"]
        and diag_reserve <= ledger["diagnostic_reserve_limit"]
        and total_reserve <= ledger["total_reserve_limit"]
        and day <= 200000,
        "Ledger/accounting mismatch",
    )
    require(Counter(a["event"]["http_status"] for a in latest) == {200: 86, 400: 2}, "HTTP totals")
    require(
        all(
            a["reply"]["rate_limits"]["x-ratelimit-limit-tokens"] == "8000"
            and a["reply"]["rate_limits"]["x-ratelimit-limit-requests"] == "1000"
            for a in latest
        ),
        "Provider quota drift in evidence",
    )
    require(
        slot_profile(SKU_ROUTER_PROFILE, "r2", catalog) == "catalog-roles"
        and slot_profile(SKU_ROUTER_PROFILE, '{"utterance":"shop","catalog":["R2"]}', catalog)
        == "catalog-role-store",
        "Selector accepted non-utterance data",
    )

    provenance = {
        OUT / MAIN,
        OUT / CONTINUATION,
        OUT / ANCHOR,
        LEDGER,
        DEFAULT,
        OUT / "gate-b-autonomous-sku-router-status.json",
        OUT / "gate-b-backend/migration.json",
        *(OUT / v["source"] for v in qualified.values()),
        *(OUT / b["artifact"] for b in ledger["blocks"]),
        *(
            (OUT / b["artifact"]).with_suffix(".manifest.json")
            for b in ledger["blocks"]
            if b.get("manifest_sha256")
        ),
        *((OUT / "gate-b-closeout-backend").glob("*.json*")),
    }
    return {
        "version": "gate-b-baseline-freeze-v1",
        "status": "closed_pass_development",
        "scope": "synthetic public Phase 3C development",
        "capability": cap.model_dump(mode="json"),
        "qualification": {"mode": "assembled_exact_wire_from_archived_live", "probes": qualified},
        "experiment": {
            "main": list(STAGES[:3]),
            "iteration_sensitivity": STAGES[3],
            "deadline_sensitivity": "diagnostic continuation only, preserve primary wall-clock scorecard",
            "config": CONFIG,
            "deadline": "per-fixture resources.deadline_ms; main wall clock",
            "retrieval": "lexical top-k, displayed candidates, authorized scopes",
            "post_gate": "Phase 3B verification and Phase 3A oracle",
            "tool_contract": TOOLS,
            "snapshot_pairs": sorted({tuple(t.snapshots) for t in tasks.values()}),
            "development_cases": 25,
            "development_scored_cells": 100,
            "protocol": "docs/ai-agent/02-literature-review/08_experimental_protocol.md",
            "data": repo_path(DEFAULT),
            "data_sha256": file_hash(DEFAULT),
        },
        "wire_contract": {
            "system_slot_rules": SLOT_RULES,
            "system_role_store": ROLE_STORE_GUIDANCE,
            "selector": "catalog SKU whole-token match in utterance only",
            "reasoning_effort": "low for strict slot, B1 and B2",
            "slot_strict": True,
            "proposal_and_action_strict": False,
            "temperature": 0,
            "schemas_sha256": {
                s.__name__: digest(canonical(s.model_json_schema())) for s in schemas
            },
            "provider_request_contracts_by_sha256": contracts,
            "mapper": "app.slot_wire.to_domain and bind_slots; reject duplicate JSON members",
            "timeout_seconds": 25,
            "retries": 0,
            "rpm": 30,
            "rpd": 1000,
            "tpm": 8000,
            "tpd": 200000,
        },
        "original_scorecard": original["scorecard"],
        "original_wall_clock_deadline_stops": sorted(deadline_stops),
        "deadline_sensitivity_cap5_scorecard": sensitivity,
        "adaptive_proof": adaptive,
        "backend_contract_receipts": backend_evidence(),
        "accounting": {
            "diagnostic_attempts": diag_count,
            "diagnostic_reserved_tokens": diag_reserve,
            "task_reserved_tokens": total_reserve,
            "end_local_24h_tokens": day,
        },
        "provenance_sha256": {repo_path(p): file_hash(p) for p in sorted(provenance)},
        "sources_sha256": source_closure(),
        "dependencies": {"python": list(sys.version_info[:3]), "pydantic": version("pydantic")},
        "integrated_phase4e_live": "not verified",
        "held_out_loaded": False,
        "audit_network_requests": 0,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-new-lock", action="store_true")
    args = parser.parse_args()
    record = build()
    record["freeze_sha256"] = digest(canonical(record))
    if args.write_new_lock:
        with LOCK.open("x", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    else:
        require(canonical(record) == canonical(read(LOCK)), "Gate B freeze mismatch")
    print("Gate B freeze verified", record["freeze_sha256"])


if __name__ == "__main__":
    main()
