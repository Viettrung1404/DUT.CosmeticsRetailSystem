"""Build and verify the Phase 4 candidate lock using development evidence only."""

import argparse
import ast
import gzip
import inspect
import json
import subprocess
import sys
from collections import defaultdict
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from xml.etree import ElementTree

from app.adaptive_verification import POLICY_VERSION as ADAPTIVE_VERSION
from app.agent_runtime import RUNTIME_VERSION, AgentRuntime, RuntimeReply
from app.backend_contracts import Selection
from app.execution_contract import COST_MODEL, adapter_cost
from app.models import ExecutionBudget, Parsed, ToolObservation, VerificationAction
from app.routing_planning import PLANNER_VERSION, ROUTER_VERSION, PlannerConfig
from app.slot_wire import VERSION as SLOT_WIRE_VERSION
from app.slot_wire import SlotWire
from app.static_verification import METHOD
from app.static_verification import POLICY_VERSION as STATIC_VERSION
from app.verification_utility import FEATURE_VERSION, LABEL_VERSION, MODEL_VERSION, Features
from research.dataset import load_manifest
from research.evaluation import METRIC_VERSION
from research.llm_baselines import SLOT_RULES
from research.oracle import ORACLE_VERSION
from research.phase3b import CONFIG as B0_CONFIG
from research.phase3b import calibrate, digest
from research.phase3e import CONFIG as PAIRED_CONFIG
from research.phase4b import DOCS, read_json, sha, write_json
from research.phase4d import K
from research.phase4e import CAP
from research.runner import DEFAULT, ROOT, validate_gold, version_hash

REPO = ROOT.parent
OUTPUT = DOCS
ARCHIVES = {
    "4a": "4a-evidence-and-estimation",
    "4b": "4b-e-static",
    "4c": "4c-e-adaptive",
    "4d": "4d-routing-and-planning",
    "4e": "4e-agent-orchestration",
}
GATE = REPO / "docs/ai-agent/03-baseline/3f-baseline-hardening/results"
LOCK_VERSION = "phase4-candidate-v1"


def repo_path(path):
    return path.relative_to(REPO).as_posix()


def fingerprint(path):
    return {"path": repo_path(path), "sha256": sha(path)}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=REPO)


def records(path):
    with gzip.open(path, "rt", encoding="utf8") as stream:
        return [json.loads(line) for line in stream]


def checked_manifest(directory):
    path = directory / "manifest.json"
    data = read_json(path)
    hashes = data.get("artifacts_sha256", data.get("sha256"))
    check(isinstance(hashes, dict) and hashes, f"missing hashes in {path}")
    for name, expected in hashes.items():
        check(sha(directory / name) == expected, f"artifact hash mismatch: {directory / name}")
    return data


def calibration_audit(archive, replay, manifest):
    for name in (
        "calibration.jsonl.gz",
        "model.json",
        "feature-schema.json",
        "synthetic-scenarios.json",
    ):
        check(sha(archive / name) == sha(replay / name), f"calibration replay differs: {name}")
    blocks = defaultdict(list)
    families = defaultdict(set)
    identifiers = set()
    for row in records(archive / "calibration.jsonl.gz"):
        split = row["calibration_split"]
        check(split in ("train", "validation"), "unexpected calibration split")
        Features.model_validate(row["features"])
        identity = (row["state"], tuple(row["action"]))
        check(identity not in identifiers, "duplicate action for one calibration state")
        identifiers.add(identity)
        families[split].add(row["family"])
        blocks[split].append(row)
    check(not families["train"] & families["validation"], "calibration family leakage")
    splits = {}
    for name in ("train", "validation"):
        actual = {
            "families": sorted(families[name]),
            "rows": len(blocks[name]),
            "positive": sum(r["label"]["meaningful"] for r in blocks[name]),
        }
        check(
            all(manifest["splits"][name][k] == v for k, v in actual.items()), "split count mismatch"
        )
        splits[name] = {**actual, "content_sha256": digest(blocks[name])}

    def without_timing(path):
        data = read_json(path)
        for model in data["models"].values():
            model.pop("mean_inference_ns")
        return data

    check(
        without_timing(archive / "evaluation.json") == without_timing(replay / "evaluation.json"),
        "calibration evaluation differs",
    )
    return splits


def dispatch_signature(row, trace_name):
    trace = row[trace_name]
    return {
        "result": row["result"],
        "oracle": row.get("score", row.get("oracle")),
        "decision_trace": row.get("selection_trace"),
        "plan_trace": row.get("plan"),
        "transitions": row.get("transitions"),
        "logical_calls": trace["logical_calls"],
        "simulated_hops": trace["simulated_hops"],
        "dispatch": [
            (o["action"], o["stage"], o["code"], o["data"]) for o in trace["observations"]
        ],
    }


def compare_matrix(archive, updated, keys, trace_name, filename="runs.jsonl.gz"):
    def indexed(path):
        rows = records(path)
        indexed = {tuple(r[k] for k in keys): dispatch_signature(r, trace_name) for r in rows}
        check(len(indexed) == len(rows), "duplicate case/cap/arm signature")
        return indexed

    before = indexed(archive / filename)
    after = indexed(updated / filename)
    check(before.keys() == after.keys(), f"matrix keys differ: {updated}")
    for key in before:
        check(
            before[key] == after[key], f"result/score/cost/dispatch mismatch: {updated.name}/{key}"
        )
    return len(after)


def module_imports(path):
    imports = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf8"))):
        if isinstance(node, ast.Import):
            imports.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imports.add(node.module)
    return imports


def runtime_files():
    # Follow the public runtime and the supported wire/loopback adapters.
    pending = [
        ROOT / f"app/{name}.py"
        for name in (
            "__init__",
            "agent_runtime",
            "backend_reads",
            "backend_test_transport",
        )
    ]
    seen = set()
    while pending:
        path = pending.pop()
        if path in seen:
            continue
        seen.add(path)
        for name in module_imports(path):
            if name.startswith("app."):
                module = ROOT.joinpath(*name.split(".")).with_suffix(".py")
                if module.is_file():
                    pending.append(module)
    return sorted(seen)


def locked_runtime_hash():
    result = sha256()
    for path in [*runtime_files(), ROOT / "uv.lock"]:
        result.update(repo_path(path).encode() + path.read_bytes())
    return result.hexdigest()


def code_inventory():
    files = [
        *runtime_files(),
        *ROOT.glob("research/*.py"),
        *ROOT.glob("tests/*.py"),
        *ROOT.glob("scripts/*.py"),
        *ROOT.glob("tests/fixtures/*.json"),
        ROOT / "pyproject.toml",
        ROOT / "uv.lock",
        DEFAULT,
        REPO / "backend/prisma/migrations/20261130120000_add_product_video_url/migration.sql",
    ]
    # Capability diagnostics operate outside the selected offline runner.
    files = [p for p in files if p.name not in ("gate_b_probes.py", "test_gate_b_probes.py")]
    docs = REPO / "docs/ai-agent/02-literature-review"
    files.extend(
        docs / name
        for name in (
            "07_refined_research_questions.md",
            "08_experimental_protocol.md",
            "09_benchmark_design_and_annotation.md",
        )
    )
    files.append(REPO / "docs/3-planning/glowup-ai-agent-master-plan.md")
    return {repo_path(p): sha(p) for p in sorted(files)}


def build(replays, output):
    before = replays / "inputs-before.json"
    check(read_json(before) == code_inventory(), "candidate inputs changed since replay started")
    development = load_manifest(DEFAULT)
    validate_gold(development)
    check(all(t.split == "development" for t in development.tasks), "development data required")
    check(
        not any(
            name.startswith("research") for path in runtime_files() for name in module_imports(path)
        ),
        "runtime imports research",
    )
    oracle_imports = module_imports(ROOT / "research/oracle.py")
    check(
        not oracle_imports.intersection(
            {
                "app.deterministic",
                "app.agent_runtime",
                "app.evidence_state",
                "app.verification_utility",
            }
        ),
        "oracle imports a verifier or selector",
    )

    archives = {key: DOCS / name / "artifacts" for key, name in ARCHIVES.items()}
    manifests = {key: checked_manifest(path) for key, path in archives.items()}
    replay_manifest = {key: checked_manifest(replays / key) for key in ("4a", "4c", "4d", "4e")}
    for key, oracle_field, metric_field in (
        ("4c", "oracle_version", "metric_version"),
        ("4d", "oracle", "metric"),
        ("4e", "oracle_version", "metric_version"),
    ):
        current = replay_manifest[key]
        check(
            (current[oracle_field], current[metric_field]) == (ORACLE_VERSION, METRIC_VERSION),
            f"stale evaluation versions: {key}",
        )
    splits = calibration_audit(archives["4a"], replays / "4a", manifests["4a"])
    matches = {
        "3e_vs_4a_archive": compare_matrix(
            archives["4a"] / "baseline-4a-v1",
            replays / "3e",
            ("pilot_arm", "pilot_cap", "task"),
            "trace",
            "raw.jsonl.gz",
        ),
        "4b_via_4c": replay_manifest["4c"]["4b_regression_matches"],
        "4c": compare_matrix(archives["4c"], replays / "4c", ("policy", "cap", "task"), "trace"),
        "4d": compare_matrix(
            archives["4d"],
            replays / "4d",
            ("parser", "branch", "cap", "pool_mode", "task"),
            "execution",
        ),
        "4e": compare_matrix(archives["4e"], replays / "4e", ("arm", "task"), "execution"),
    }
    checks_xml = replays / "tests.xml"
    suite = ElementTree.parse(checks_xml).find(".//testsuite")
    check(
        suite is not None and suite.get("failures") == suite.get("errors") == "0",
        "test evidence failed",
    )
    audit_count = int(suite.get("tests"))
    shadow = records(replays / "4e" / "shadow.jsonl.gz")
    check(shadow == records(archives["4e"] / "shadow.jsonl.gz"), "shadow results differ")
    e_rows = records(replays / "4e" / "runs.jsonl.gz")
    check(
        all(
            not r["execution"]["physical_hops"] and not r["execution"]["llm_attempts"]
            for r in e_rows
        ),
        "live resource usage in an offline block",
    )
    check(
        all(
            r["score"]["valid"] and r["execution"]["final_admissions"]
            for r in e_rows
            if r["score"]["claimed"]
        ),
        "verified without oracle/final admission",
    )
    check(all(r["response"]["budgetUsed"]["repairs"] <= 1 for r in e_rows), "repair limit breached")

    proof = output / "closeout-evidence"
    proof.mkdir(parents=True, exist_ok=True)
    (proof / "tests.xml").write_bytes(checks_xml.read_bytes())
    for key in ("4c", "4d", "4e"):
        scorecard = read_json(replays / key / "scorecard.json")
        write_json(proof / f"{key}-scorecard.json", scorecard)
    write_json(proof / "4c-contrasts.json", read_json(replays / "4c" / "contrasts.json"))
    write_json(
        proof / "audit.json",
        {
            "candidate_pytest": audit_count,
            "historical_raw_matches": matches,
            "4a_reproduced": [
                "calibration",
                "features",
                "fixtures",
                "model",
                "evaluation_except_timing",
            ],
            "4a_calibration_splits": splits,
            "4c_equal_s0_cases": replay_manifest["4c"]["e_pair_materialized_s0"],
            "4e_shadow_matches": len(shadow),
            "runtime_imports_research": False,
            "oracle_verifier_imports": [],
            "archive_hashes_checked": sorted(archives),
            "oracle_version": ORACLE_VERSION,
            "metric_version": METRIC_VERSION,
        },
    )

    fits = calibrate(development)
    gate = GATE / "gate-b-remediation-status.json"
    live = read_json(gate)
    historical_probe = GATE / "gate-b-revised-pilot.json"
    probe = read_json(historical_probe)
    inventory = code_inventory()
    dev_schedule = [
        {
            "task": t.taskId,
            "family": t.familyId,
            "snapshots": t.snapshots,
            "event": t.event.model_dump(mode="json"),
            "t1_remaining_cap": t.t1_remaining_cap,
            "budget": t.resources.model_dump(mode="json"),
            "faults": [
                tuple(f.model_dump(mode="json") for f in development.worlds[w].faults)
                for w in t.snapshots
            ],
        }
        for t in development.tasks
    ]
    schemas = {
        model.__name__: digest(model.model_json_schema())
        for model in (
            VerificationAction,
            ExecutionBudget,
            ToolObservation,
            Parsed,
            SlotWire,
            Selection,
            RuntimeReply,
        )
    }
    lock = {
        "version": LOCK_VERSION,
        "git": {
            "revision": git("rev-parse", "HEAD").decode().strip(),
            "branch": git("branch", "--show-current").decode().strip(),
            "tracked_diff_from_head_sha256": sha256(git("diff", "--binary", "HEAD")).hexdigest(),
            "tracked_changed_paths": git("diff", "--name-status", "HEAD").decode().splitlines(),
            "worktree_status": git("status", "--porcelain=v1", "--untracked-files=normal")
            .decode()
            .splitlines(),
            "scope_note": "tracked diff includes unrelated workspace edits; inventory pins operational and research inputs including untracked paths",
        },
        "source_files_sha256": inventory,
        "source_inventory_sha256": digest(inventory),
        "runtime_sha256": locked_runtime_hash(),
        "runtime_scope": "transitive Python modules of agent_runtime, backend_reads and backend_test_transport plus uv.lock",
        "parallel_gate_b_scope": "capability diagnostic sources and unwired app drafts are outside the selected runtime; historical live artifacts are locked separately",
        "repository_runner_source_sha256": version_hash(),
        "dependencies": {
            "lock": fingerprint(ROOT / "uv.lock"),
            "python": list(sys.version_info[:3]),
            "langgraph": version("langgraph"),
            "pydantic": version("pydantic"),
        },
        "development": {
            "dataset": fingerprint(DEFAULT),
            "families": sorted({t.familyId for t in development.tasks}),
            "cases": len(development.tasks),
            "schedule_sha256": digest(dev_schedule),
            "fault_schedule": dev_schedule,
        },
        "held_out": {
            "status": "sealed_unopened",
            "manifest_sha256": None,
            "reason": "no approved independent manifest fingerprint supplied to this audit",
        },
        "calibration": {
            "manifest": fingerprint(archives["4a"] / "manifest.json"),
            "model": fingerprint(archives["4a"] / "model.json"),
            "features": fingerprint(archives["4a"] / "feature-schema.json"),
            "splits": splits,
            "estimator": METHOD,
            "model_version": MODEL_VERSION,
            "feature_version": FEATURE_VERSION,
            "label_version": LABEL_VERSION,
            "smoothing": {
                "base": "Beta(1,1)",
                "operation_pseudocount": 8,
                "conditional_pseudocount": 8,
            },
            "weight": "1 + 0.25 * min(3, max(0, distinct_affected_baskets - 1))",
            "priority": "P(meaningful) * weight / estimated adapter attempts",
            "tie_break": "descending score, ascending cost, lexical action key",
            "fallback": "conditional -> operation -> global; invalid estimate or outside S0 universe: score 0, fixed cost/key",
        },
        "configuration": {
            "operational_default": PlannerConfig().model_dump(mode="json"),
            "research_candidate": "E-adaptive",
            "primary_comparator": "H",
            "primary_cap": CAP,
            "sensitivity_caps": [7, 10],
            "diagnostic_cap": 100,
            "cost_model": COST_MODEL,
            "estimated_action_costs": {
                tool: adapter_cost(tool)
                for tool in (
                    "directory",
                    "detail",
                    "ingredients",
                    "stock",
                    "preview",
                    "tracking",
                    "eligibility",
                )
            },
            "policy_versions": {
                "A/F/H": "B0-legacy",
                "E-static": STATIC_VERSION,
                "E-adaptive": ADAPTIVE_VERSION,
            },
            "variants": {
                "A": "no reuse",
                "F": "fixed TTL",
                "H": "static rejection-per-cost plus TTL",
                "E-static": "rank frozen at S0",
                "E-adaptive": "re-score eligible observed state",
            },
            "router": ROUTER_VERSION,
            "planner": PLANNER_VERSION,
            "runtime": RUNTIME_VERSION,
            "oracle": ORACLE_VERSION,
            "metrics": METRIC_VERSION,
            "candidate_K": K,
            "verification_pool": "gold slots / declared C with common B0, gold-D for component diagnosis",
            "fit_sha256": digest(fits),
            "development_fit_mode": B0_CONFIG["split"],
            "frozen_non_development_fit": fits["all-development"],
            "fit_grid": B0_CONFIG,
            "cache": "stage-local; T0 detail reuse at T1 only when TTL permits; final stock/preview always refresh; score cache off",
            "logical_cap_default": CAP,
            "adapter_attempt_cap": 2 * CAP,
            "fixture_execution_budgets_override_reserve_and_deadline": True,
            "final_reserve": "stock per distinct SKU + one whole-basket preview; admission checks current ledger",
            "repair_limit": 1,
            "runtime_repair": "requires observed hard violation and room for stock screening plus final gate",
            "primary_arms_repair": "common B0 behavior within the verification block",
        },
        "provider": {
            "offline_provider": None,
            "offline_model": None,
            "offline_llm_calls": 0,
            "selected_live_provider": None,
            "selected_live_model": None,
            "runtime_slot_wire_version": SLOT_WIRE_VERSION,
            "live_status": live["end_to_end_integration"],
            "runtime_public_sku_prompt_code_sha256": sha256(
                inspect.getsource(AgentRuntime._proposal).encode()
            ).hexdigest(),
            "baseline_slot_rules_sha256": sha256(SLOT_RULES.encode()).hexdigest(),
            "historical_diagnostic_only": fingerprint(historical_probe),
            "historical_prompt_wire_hashes": [
                {k: row[k] for k in ("probe", "prompt_hash", "schema_hash", "wire_hash")}
                for row in probe["rows"]
            ],
            "readiness_source": fingerprint(gate),
            "slot_wire_evidence": {
                kind: fingerprint(GATE / f"gate-b-slot-v3-{kind}.json")
                for kind in ("status", "offline-schema-audit", "permit-plan")
            },
        },
        "tool_schema_sha256": schemas,
        "archives": {key: fingerprint(path / "manifest.json") for key, path in archives.items()},
        "research_lock": {
            "rq": "RQ4",
            "primary_contrast": "H - E-adaptive",
            "offline_endpoint": "simulated adapter attempts / eligible task; family-paired",
            "live_endpoint": "measured physical attempts by declared hops; family-paired",
            "secondary": [
                "E-static - E-adaptive",
                "A/F comparisons",
                "coverage",
                "safe failure",
                "cost/success",
            ],
            "development_bootstrap_seed": PAIRED_CONFIG["seed"],
            "development_bootstrap_reps": PAIRED_CONFIG["bootstrap_reps"],
            "formal_thresholds": "pre-register before independent evaluation, no new thresholds from this audit",
            "selection_basis": "keep M1 and E-adaptive research candidate; H default because E was costlier and task success lower at 10/14 on development",
        },
    }
    output.mkdir(parents=True, exist_ok=True)
    write_json(output / "candidate_manifest.json", {**lock, "candidate_sha256": digest(lock)})
    return matches


def verify(path):
    data = read_json(path)
    expected = data.pop("candidate_sha256")
    check(digest(data) == expected, "candidate manifest digest mismatch")
    check(
        digest(data["source_files_sha256"]) == data["source_inventory_sha256"],
        "source inventory digest mismatch",
    )
    check(locked_runtime_hash() == data["runtime_sha256"], "runtime dependency scope changed")
    for name, expected in data["source_files_sha256"].items():
        check(sha(REPO / name) == expected, f"locked input changed: {name}")
    for value in (
        *data["archives"].values(),
        data["calibration"]["model"],
        data["calibration"]["features"],
        data["provider"]["readiness_source"],
        data["provider"]["historical_diagnostic_only"],
        *data["provider"]["slot_wire_evidence"].values(),
    ):
        check(sha(REPO / value["path"]) == value["sha256"], f"artifact changed: {value['path']}")
    check(
        git("rev-parse", "HEAD").decode().strip() == data["git"]["revision"],
        "Git base revision changed",
    )
    for value in data["archives"].values():
        checked_manifest((REPO / value["path"]).parent)
    if (
        sha256(git("diff", "--binary", "HEAD")).hexdigest()
        != data["git"]["tracked_diff_from_head_sha256"]
    ):
        print("Tracked working-tree fingerprint differs; locked evaluation inputs still match.")
    print("Phase 4 candidate contents verified (development only)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replays", type=Path, default=ROOT / ".runs/phase4-close-final")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--check", type=Path)
    args = parser.parse_args()
    if args.check:
        verify(args.check)
    else:
        print(json.dumps(build(args.replays, args.output)))


if __name__ == "__main__":
    main()
