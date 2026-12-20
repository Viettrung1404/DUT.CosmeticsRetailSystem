"""Stage an isolated Phase 5C workspace and prove the proposed inputs fail closed."""

import argparse
import json
import subprocess
import sys
from pathlib import Path

from scripts.phase5b.closeout.review import OUT, REPO, check_integrity, read, require, sha, write
from scripts.phase5b.escrow import CANDIDATE, PARENT, verify_snapshot

PROTOCOL = OUT / "phase5c-protocol-proposed.json"
CONFIG = OUT / "phase5c-formal-config-draft.json"
CAPS = (14, 7, 10, 100)


def ref(path):
    return {"path": path.relative_to(REPO).as_posix(), "sha256": sha(path.read_bytes())}


def draft():
    from research.phase5_inputs import Configuration, IndependentDataset, Protocol, select_blocks

    parent = REPO / PARENT / "protocol.json"
    proposal = read(OUT / "estimation-protocol.json")
    require(
        proposal["parent_protocol"] == ref(parent) and proposal["status"] == "proposed",
        "Protocol parent drift",
    )
    proposed = read(parent)
    require(proposed["status"] == "proposed", "Expected approval-free protocol")
    by_cap = {(b["kind"], b["cap"]): b for b in proposed["blocks"]}
    proposed["blocks"] = [by_cap["verification", n] for n in CAPS] + [
        b for b in proposed["blocks"] if b["kind"] != "verification"
    ]
    protocol = Protocol.model_validate(proposed)
    require(
        proposal["reference_criteria"]
        == {
            **protocol.thresholds.model_dump(),
            "valid_verified_coverage_margin": 0.03,
        },
        "Estimation reference criteria drift",
    )
    require(
        proposal["primary"]["cap"] == CAPS[0]
        and proposal["primary"]["contrast"] == list(protocol.primary)
        and proposal["secondary_at_cap_14"] == list(protocol.secondary)
        and proposal["bootstrap"]["draws"] == protocol.bootstrap_draws
        and proposal["bootstrap"]["seed"] == protocol.bootstrap_seed
        and proposal["required_future_admission_claim"] == "estimation",
        "Estimand drift",
    )
    dataset = OUT / "benchmark-manifest.json"
    independent = IndependentDataset.model_validate(read(dataset))
    require(len(independent.families) == 108, "Draft dataset scope changed")
    return proposed, dataset, Configuration, select_blocks


def write_draft():
    proposed, dataset, config_schema, select_blocks = draft()
    require(not PROTOCOL.exists() and not CONFIG.exists(), "Closeout draft already exists")
    write(PROTOCOL, proposed)
    config = {
        "version": "phase5-execution-v1",
        "mode": "formal",
        "candidate": CANDIDATE,
        "protocol": ref(PROTOCOL),
        "dataset": ref(dataset),
        "blocks": [["verification", cap] for cap in CAPS],
    }
    from research.phase5_inputs import Protocol

    select_blocks(config_schema.model_validate(config), Protocol.model_validate(proposed))
    write(CONFIG, config)


PREFLIGHT_ONLY = """
import json, sys
from pathlib import Path
from unittest.mock import patch
root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'ai-service'))
from research.phase5 import preflight, decision
from research.phase5_inputs import Configuration, IndependentDataset, Protocol, parse, select_blocks
from research.phase5_lock import PHASE5, verify_candidate
candidate = verify_candidate(sys.argv[2])
assert json.loads((PHASE5 / 'formal-admissions.json').read_bytes()) == []
config_path = root / sys.argv[3]
config = parse(config_path, Configuration)
protocol = parse(root / config.protocol.path, Protocol)
dataset = parse(root / config.dataset.path, IndependentDataset)
assert len(dataset.families) == 108 and protocol.status == 'proposed'
assert [b.cap for b in select_blocks(config, protocol)] == [14, 7, 10, 100]
assert decision({'approval': {'claim': 'estimation'}}, None, None, protocol) == 'descriptive_only'
# The gate must refuse before reading the independent dataset or dispatching.
with patch('research.phase5.parse_pinned', wraps=__import__('research.phase5_inputs', fromlist=['parse_pinned']).parse_pinned) as pinned:
    try:
        preflight(config_path)
    except ValueError as exc:
        assert str(exc) == 'formal mode requires an approved protocol and independent dataset reference', str(exc)
    else:
        raise AssertionError('Proposed input reached formal execution admission')
    assert pinned.call_count == 1 and pinned.call_args.args[1] is Protocol
print(json.dumps({'candidate': candidate['candidate_sha256'], 'source_paths': len(candidate['sources']),
                  'artifact_refs': len(candidate['artifacts']), 'formal_preflight': 'rejected_proposed'}))
"""


def prepare(destination):
    destination = destination.resolve()
    require(
        not destination.exists() and not destination.is_relative_to(OUT), "Use a new scratch path"
    )
    integrity = check_integrity()
    require(read(REPO / PARENT / "formal-admissions.json") == [], "Formal registry is open")
    receipt = read(OUT / "offline-candidate-v2.json")
    archive = OUT / receipt["artifact"]
    require(sha(archive.read_bytes()) == receipt["zip_sha256"], "Escrow bytes differ")
    proposed, dataset, _, _ = draft()
    config = read(CONFIG)
    require(
        read(PROTOCOL) == proposed
        and config["protocol"] == ref(PROTOCOL)
        and config["dataset"] == ref(dataset),
        "Staged proposals differ",
    )
    lock = verify_snapshot(archive, destination)
    require((len(lock["sources"]), len(lock["artifacts"])) == (71, 34), "Expected lock counts")
    manifest = read(dataset)
    paths = [
        PROTOCOL,
        CONFIG,
        dataset,
        *(REPO / manifest[k]["path"] for k in ("data", "dataset_card", "lineage_review")),
    ]
    for src in paths:
        output = destination / src.relative_to(REPO)
        output.parent.mkdir(exist_ok=True, parents=True)
        with output.open("xb") as stream:
            stream.write(src.read_bytes())
    # Use dependencies in the locked invoking environment, but source only from the scratch copy.
    checked = subprocess.run(
        [
            sys.executable,
            "-IB",
            "-c",
            PREFLIGHT_ONLY,
            str(destination),
            CANDIDATE,
            CONFIG.relative_to(REPO).as_posix(),
        ],
        cwd=destination,
        capture_output=True,
        check=False,
        text=True,
        encoding="utf-8",
    )
    require(checked.returncode == 0, "Isolated preflight failed: " + checked.stderr.strip())
    return {
        **json.loads(checked.stdout),
        "benchmark_draft": integrity["benchmark_sha256"],
        "dependency_lock_sha256": ref(REPO / "ai-service/uv.lock")["sha256"],
        "staged": [ref(src) for src in paths],
        "policy_runs_on_benchmark": 0,
        "live_requests": 0,
        "formal_admissions_created": 0,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--write-draft", action="store_true")
    modes.add_argument("--scratch", type=Path)
    parser.add_argument("--receipt", type=Path)
    args = parser.parse_args()
    if args.write_draft:
        write_draft()
    else:
        report = prepare(args.scratch)
        write(args.receipt or (args.scratch / "setup-receipt.json"), report)
        print(report["formal_preflight"], report["candidate"])


if __name__ == "__main__":
    main()
