"""Build and verify a successor to the Phase 4 candidate lock."""

import argparse
import inspect
import sys
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

from app.agent_runtime import AgentRuntime, RuntimeReply
from app.backend_contracts import Selection
from app.models import ExecutionBudget, Parsed, ToolObservation, VerificationAction
from app.routing_planning import PlannerConfig
from app.slot_wire import DescribedSlotWire, ResolvedSlotWire, SlotWire
from research.evaluation import METRIC_VERSION
from research.llm_baselines import SLOT_RULES
from research.oracle import ORACLE_VERSION
from research.phase3b import digest
from research.phase4_close import (
    ARCHIVES,
    DOCS,
    GATE,
    REPO,
    ROOT,
    calibration_audit,
    check,
    checked_manifest,
    code_inventory,
    compare_matrix,
    fingerprint,
    git,
    locked_runtime_hash,
    read_json,
    records,
    repo_path,
    runtime_files,
    sha,
    write_json,
)

PHASE5 = DOCS.parent / "05-experimental-evaluation" / "5a-readiness"
PARENT = DOCS / "candidate_manifest.json"
CANDIDATE = PHASE5 / "candidate.json"
FIT = PHASE5 / "frozen-comparators.json"


def repo_file(name):
    path = (REPO / name).resolve()
    check(path.is_relative_to(REPO) and path.is_file(), "invalid repository artifact path")
    return path


def verify_file(ref):
    path = repo_file(ref["path"])
    check(sha(path) == ref["sha256"], f"artifact hash mismatch: {ref['path']}")
    return path


def inventory():
    extra = {
        *(ROOT / "app").glob("*.py"),
        *(ROOT / "tests/fixtures").rglob("*.json"),
    }
    return {**code_inventory(), **{repo_path(p): sha(p) for p in sorted(extra)}}


def runtime_snapshot():
    return {
        "sha256": locked_runtime_hash(),
        "files": [repo_path(p) for p in runtime_files()],
        "schemas": {
            model.__name__: digest(model.model_json_schema())
            for model in (
                VerificationAction,
                ExecutionBudget,
                ToolObservation,
                Parsed,
                SlotWire,
                ResolvedSlotWire,
                DescribedSlotWire,
                Selection,
                RuntimeReply,
            )
        },
        "planner_default": PlannerConfig().model_dump(mode="json"),
        "prompt_source": {
            "runtime_proposal": sha256(
                inspect.getsource(AgentRuntime._proposal).encode()
            ).hexdigest(),
            "baseline_slot_rules": sha256(SLOT_RULES.encode()).hexdigest(),
        },
    }


def dependencies():
    return {
        "python": list(sys.version_info[:3]),
        **{name: version(name) for name in ("langgraph", "pydantic", "pytest", "ruff")},
        "lock": fingerprint(ROOT / "uv.lock"),
    }


def verify_candidate(expected=None):
    lock = read_json(CANDIDATE)
    content = {k: v for k, v in lock.items() if k != "candidate_sha256"}
    check(digest(content) == lock["candidate_sha256"], "candidate fingerprint mismatch")
    check(expected is None or expected == lock["candidate_sha256"], "wrong candidate fingerprint")
    check(lock["version"] == "phase5a-candidate-v2", "unsupported candidate")
    actual = inventory()
    changed = sorted(
        k for k in actual.keys() | lock["sources"].keys() if actual.get(k) != lock["sources"].get(k)
    )
    check(not changed, f"candidate source drift: {changed}")
    check(dependencies() == lock["dependencies"], "dependency lock or Python version drift")
    check(runtime_snapshot() == lock["runtime"], "runtime schema, prompt or configuration drift")
    check([ORACLE_VERSION, METRIC_VERSION] == lock["scoring"], "scoring version drift")
    for ref in lock["artifacts"].values():
        verify_file(ref)
    return lock


def replay_audit(replays, parent):
    archives = {key: DOCS / name / "artifacts" for key, name in ARCHIVES.items()}
    manifests = {key: checked_manifest(path) for key, path in archives.items()}
    for ref in parent["archives"].values():
        verify_file(ref)
    for key in ("4a", "4c", "4d", "4e"):
        checked_manifest(replays / key)
    splits = calibration_audit(archives["4a"], replays / "4a", manifests["4a"])
    check(splits == parent["calibration"]["splits"], "calibration provenance drift")
    baseline = archives["4a"] / "baseline-4a-v1"
    comparisons = {
        "3e": (baseline, ("pilot_arm", "pilot_cap", "task"), "trace", "raw.jsonl.gz"),
        "4c": (archives["4c"], ("policy", "cap", "task"), "trace", "runs.jsonl.gz"),
        "4d": (
            archives["4d"],
            ("parser", "branch", "cap", "pool_mode", "task"),
            "execution",
            "runs.jsonl.gz",
        ),
        "4e": (archives["4e"], ("arm", "task"), "execution", "runs.jsonl.gz"),
    }
    matches = {
        key: compare_matrix(archive, replays / key, keys, trace, raw)
        for key, (archive, keys, trace, raw) in comparisons.items()
    }
    matches["4b_via_4c"] = read_json(replays / "4c/manifest.json")["4b_regression_matches"]
    shadow = records(replays / "4e/shadow.jsonl.gz")
    check(shadow == records(archives["4e"] / "shadow.jsonl.gz"), "4E shadow differs")
    e_rows = records(replays / "4e/runs.jsonl.gz")
    for row in e_rows:
        trace = row["execution"]
        check(not trace["physical_hops"] and not trace["llm_attempts"], "non-offline 4E trace")
        if row["score"]["claimed"]:
            check(trace["final_admissions"] and row["score"]["valid"], "missing final gate")
    return {
        "matrix_matches": matches,
        "4e_shadow_matches": len(shadow),
        "calibration_splits": splits,
        "archive_manifests_checked": list(archives),
        "replay_manifests_sha256": {
            key: sha(replays / key / "manifest.json") for key in ("3e", "4a", "4c", "4d", "4e")
        },
    }


def seal(replays):
    check(not CANDIDATE.exists(), "candidate already sealed; use a new candidate version")
    sources = inventory()
    check(read_json(replays / "inputs-before.json") == sources, "replay input drift")
    parent = read_json(PARENT)
    parent_hash = parent["candidate_sha256"]
    check(
        digest({k: v for k, v in parent.items() if k != "candidate_sha256"}) == parent_hash,
        "Phase 4 parent digest mismatch",
    )
    audit = replay_audit(replays, parent)
    suite = ElementTree.parse(replays / "tests.xml").find(".//testsuite")
    check(
        suite is not None and suite.get("failures") == suite.get("errors") == "0",
        "regression evidence failed",
    )
    audit["regression_tests"] = int(suite.get("tests"))
    audit["regression_xml_sha256"] = sha(replays / "tests.xml")
    older = parent["source_files_sha256"]
    runtime = runtime_snapshot()
    exported = ROOT / "ai-service.zip"
    differences = {}
    with ZipFile(exported) as snapshot:
        for path in sorted(older.keys() | sources.keys()):
            if older.get(path) != sources.get(path):
                name = path.removeprefix("ai-service/")
                differences[path] = {
                    "parent": older.get(path),
                    "current": sources.get(path),
                    "export": (
                        sha256(snapshot.read(name)).hexdigest()
                        if name in snapshot.namelist()
                        else None
                    ),
                    "runtime": path in runtime["files"],
                }
    PHASE5.mkdir(parents=True, exist_ok=True)
    fit = parent["configuration"]["frozen_non_development_fit"]
    # This command is a development reproduction, outside the execution runner.
    from research.dataset import load_manifest
    from research.phase3b import calibrate

    reproduced = calibrate(load_manifest(verify_file(parent["development"]["dataset"])))
    check(
        digest(reproduced) == parent["configuration"]["fit_sha256"]
        and reproduced["all-development"] == fit,
        "development comparator fit drift",
    )
    audit["development_fit_sha256"] = digest(reproduced)
    write_json(
        FIT,
        {
            "version": "phase5a-comparator-fit-v1",
            "phase4_candidate": parent_hash,
            "development_sha256": parent["development"]["dataset"]["sha256"],
            "fit_source": "Phase 4 all-development H rejection-per-cost and F/H TTL",
            "fit": fit,
        },
    )
    refs = {
        "parent": fingerprint(PARENT),
        "comparators": fingerprint(FIT),
        "development": parent["development"]["dataset"],
        "model": parent["calibration"]["model"],
        "features": parent["calibration"]["features"],
        **{f"archive_{k}": v for k, v in parent["archives"].items()},
    }
    for key, name in ARCHIVES.items():
        directory = DOCS / name / "artifacts"
        manifest = checked_manifest(directory)
        for filename in manifest.get("artifacts_sha256", manifest.get("sha256", {})):
            refs[f"{key}/{filename}"] = fingerprint(directory / filename)
    for folder in ("baseline-3f-v2", "baseline-4a-v1"):
        directory = DOCS / ARCHIVES["4a"] / "artifacts" / folder
        for path in sorted(directory.iterdir()):
            if path.is_file():
                refs[f"{folder}/{path.name}"] = fingerprint(path)
    # Files used to assess live readiness are receipts, outside offline execution inputs.
    audit["gate_b_receipts"] = {
        name: fingerprint(GATE / name)
        for name in (
            "gate-b-autonomous-05-catalog.json",
            "gate-b-autonomous-05-catalog.manifest.json",
            "gate-b-autonomous-development.json",
            "gate-b-autonomous-development-action-hint-check.json",
            "gate-b-autonomous-06-action-hint.plan.json",
            "gate-b-closeout-backend/verification.json",
        )
    }
    audit["source_diff"] = differences
    audit["export_sha256"] = sha(exported)
    write_json(PHASE5 / "reconciliation.json", audit)
    refs["reconciliation"] = fingerprint(PHASE5 / "reconciliation.json")
    for ref in refs.values():
        verify_file(ref)
    lock = {
        "version": "phase5a-candidate-v2",
        "parent_candidate_sha256": parent_hash,
        "git": {
            "revision": git("rev-parse", "HEAD").decode().strip(),
            "tracked_diff_sha256": sha256(git("diff", "--binary", "HEAD")).hexdigest(),
            "tracked_changed_paths": git("diff", "--name-status", "HEAD").decode().splitlines(),
        },
        "dependencies": dependencies(),
        "sources": sources,
        "runtime": runtime,
        "scoring": [ORACLE_VERSION, METRIC_VERSION],
        "artifacts": refs,
        "policy": parent["configuration"],
        "calibration_splits": parent["calibration"]["splits"],
        "live_execution": "blocked",
    }
    check(inventory() == sources, "source changed during reconciliation")
    write_json(CANDIDATE, {**lock, "candidate_sha256": digest(lock)})
    return verify_candidate()["candidate_sha256"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seal-from", type=Path)
    args = parser.parse_args()
    print(seal(args.seal_from) if args.seal_from else verify_candidate()["candidate_sha256"])


if __name__ == "__main__":
    main()
