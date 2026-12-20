"""Verify exact Phase 5C authorization and stage the immutable offline execution."""

import json
import sys
from pathlib import Path
from zipfile import ZipFile

from scripts.phase5b.closeout.review import canonical, read, require, sha, write
from scripts.phase5b.closeout.setup import prepare as isolated_setup
from scripts.phase5b.closeout.setup import ref
from scripts.phase5b.escrow import BASE, OUT, PARENT, REPO

FINAL = OUT / "finalization"
SEALED = FINAL / "sealed-v3"
DEST = REPO / BASE / "5c-verification-policy-evaluation"
BINDINGS = {
    "candidate": "042e76a29e4313f5a0a6c2e90ac06cb12937c4d0c34570799a89a74f76452075",
    "dataset": "32708af2b8ca8e3b25b36f4c5f0f9a51eaacee8dd08e0ae9f90b66970bba37ad",
    "config": "13e2137b93eed6b4b22d34dbb5383a6207df030f6cdf0eb29da9d20669d8c94d",
    "protocol": "e887db905918c0df4cb0d2b55dd455844069acacadb964515a7cd42303f846ad",
    "amendment_sha256": "54ed858a847b02ad1694c8d0683cfad356ae05b9691a61280c9119fa3d769dc0",
    "seal": "012a342feb1d348b52afbe7fc694dfdc7add584f7b8ac3ba2ffc83e9c9fad020",
    "seal_evidence": "8c9027f055a8788a47b339f25a4dafee4f86b247548cd13c6062ac417e39def3",
    "benchmark": "4ad79f3c9c9aa37e73af1b742f4f000e81bae1c961dce42b40049bbfc1016f4b",
    "data": "c7a11081dd3b01a295540d4da2b37894800f50a996e8b656ddbd4b5e56b2b7a7",
    "package": "ea5a8f2ca78d837faef7cf46db72d5a177460ad6d2d8217191feeb542e54ede5",
    "owner_review": "c35922d63289d10e815b38795559797a4365dc27235511fe00fe0560f318ba00",
}


def verify_inputs():
    confirmed = {}

    def checked(receipt):
        path = (REPO / receipt["path"]).resolve()
        require(path.is_relative_to(REPO) and ref(path) == receipt, f"Artifact drift: {path}")
        confirmed[path] = receipt
        return path

    def inner(obj):
        if isinstance(obj, dict):
            if {"path", "sha256"} <= obj.keys() and len(obj) == 2:
                checked(obj)
            else:
                for value in obj.values():
                    inner(value)
        elif isinstance(obj, list):
            for value in obj:
                inner(value)

    archive = REPO / BASE / "phase5b-final-review.zip"
    with ZipFile(archive) as zipped:
        index = dict(
            line.split("  ", 1)[::-1]
            for line in zipped.read("SHA256SUMS.txt").decode().splitlines()
        )
        require(
            len(index) == 31
            and len(zipped.namelist()) == 32
            and set(zipped.namelist()) == {*index, "SHA256SUMS.txt"},
            "Review archive inventory",
        )
        for name, expected in index.items():
            require(sha(zipped.read(name)) == expected, f"Review archive drift: {name}")
            if name != "START-HERE.md":
                checked({"path": name, "sha256": expected})
    candidate = read(REPO / PARENT / "candidate.json")
    package_path = SEALED / "exact-approval-package.json"
    package = read(package_path)
    cfg_path = SEALED / "phase5c-exact-config.json"
    config = read(cfg_path)
    dataset = read(checked(config["dataset"]))
    benchmark_path = checked(dataset["lineage_review"])
    benchmark = read(benchmark_path)
    amendment = read(checked(benchmark["amendment"]))
    seal_path = checked(package["approval_bindings"]["seal"])
    seal = read(seal_path)
    protocol = package["protocol_on_approval"]
    protocol_raw = (
        json.dumps(protocol, sort_keys=True, indent=2, ensure_ascii=False) + "\n"
    ).encode()
    require(
        protocol == {**read(SEALED / "phase5c-protocol-proposed.json"), "status": "approved"},
        "Authorized protocol semantics drift",
    )
    # Verify the repository-only predecessor through the exact pinned v3 amendment.
    parent = checked(amendment["parent"])
    assisted_parent = checked(read(parent)["parent"])
    previous_protocol = checked(read(assisted_parent)["technical_protocol"])
    require(
        read(previous_protocol) == read(SEALED / "phase5c-protocol-proposed.json"),
        "Protocol predecessor differs",
    )
    for obj in (
        package,
        dataset,
        benchmark,
        amendment,
        read(parent),
        read(assisted_parent),
        read(SEALED / "supplemental-metric.json"),
        read(OUT / "evaluator-only/semantic-lineage-resolution.json"),
    ):
        inner(obj)
    # Every source/artifact in the lock is separately checked against escrow by isolated_setup.
    measured = {
        "candidate": sha(
            canonical({k: v for k, v in candidate.items() if k != "candidate_sha256"})
        ),
        "dataset": ref(checked(config["dataset"]))["sha256"],
        "config": ref(cfg_path)["sha256"],
        "protocol": sha(protocol_raw),
        "amendment_sha256": sha(
            canonical({k: v for k, v in amendment.items() if k != "amendment_sha256"})
        ),
        "seal": ref(seal_path)["sha256"],
        "seal_evidence": sha(canonical(benchmark)),
        "benchmark": ref(benchmark_path)["sha256"],
        "data": ref(checked(dataset["data"]))["sha256"],
        "package": ref(package_path)["sha256"],
        "owner_review": ref(checked(benchmark["original_review"]))["sha256"],
    }
    for key, expected in BINDINGS.items():
        require(measured[key] == expected, f"Exact approval mismatch: {key} ({measured[key]})")
    require(
        seal["status"] == "sealed"
        and seal["evidence_sha256"] == measured["seal_evidence"]
        and seal["dataset_manifest_sha256"] == measured["dataset"],
        "Seal binding drift",
    )
    require(
        config["protocol"]["sha256"] == measured["protocol"]
        and config["candidate"] == measured["candidate"]
        and config["blocks"] == [["verification", cap] for cap in (14, 7, 10, 100)],
        "Config drift",
    )
    require(
        package["approval_record"] is None
        and package["admission_limits"] == {"minimum_families": 94, "maximum_rows": 2160},
        "Unexpected approval package scope",
    )
    require(
        sha((REPO / BASE / "phase5b-final-review.zip").read_bytes())
        == "618a3cde429bf91ad798ed35da0f219e8a20780828036c30c0db30799d484f86",
        "Review ZIP drift",
    )
    return measured, confirmed, protocol_raw, config


def stage(scratch, authorization):
    fingerprints, confirmed, protocol_raw, config = verify_inputs()
    require(
        read(REPO / PARENT / "formal-admissions.json") == [], "Expected closed repository registry"
    )
    require(not (REPO / config["protocol"]["path"]).exists(), "Authorized protocol already exists")
    require(not DEST.exists(), "Phase 5C evidence destination already exists")
    setup = isolated_setup(scratch)
    DEST.mkdir()
    owner_request = DEST / "owner-authorization-submitted.txt"
    owner_request.write_bytes(authorization.read_bytes())
    approval = {
        "decision": "approved",
        "approved_by": "project-owner",
        "decision_date": "2026-12-02",
        "rationale": "Project owner authorizes exact offline Block V following AI-assisted scientific review; no independent human reviewer or signature is claimed.",
        **{
            k: fingerprints[k]
            for k in ("config", "candidate", "protocol", "dataset", "amendment_sha256")
        },
        "seal": ref(SEALED / "benchmark-seal.json"),
        "claim": "estimation",
    }
    approval_path = DEST / "approval-record.json"
    write(approval_path, approval)
    admission = {
        **{k: fingerprints[k] for k in ("config", "candidate", "protocol", "dataset")},
        "approval_record": ref(approval_path),
        "minimum_families": 94,
        "maximum_rows": 2160,
        "claim": "estimation",
    }
    paths = {
        *confirmed,
        SEALED / "phase5c-exact-config.json",
        approval_path,
        owner_request,
        REPO / PARENT / "protocol.json",
    }
    for path in paths:
        dest = scratch / path.relative_to(REPO)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            require(dest.read_bytes() == path.read_bytes(), f"Escrow/staged input differs: {path}")
        else:
            dest.write_bytes(path.read_bytes())
    authorized = scratch / config["protocol"]["path"]
    authorized.write_bytes(protocol_raw)
    require(sha(authorized.read_bytes()) == fingerprints["protocol"], "Authorized bytes drift")
    registry = scratch / PARENT / "formal-admissions.json"
    require(read(registry) == [], "Scratch registry must start closed")
    registry.write_bytes(json.dumps([admission], ensure_ascii=False, indent=2).encode() + b"\n")
    write(
        DEST / "approval-receipt.json",
        {
            "fingerprints": fingerprints,
            "approval": approval,
            "admission": admission,
            "authorization_source": ref(owner_request),
            "provenance": "AI-assisted scientific review reported by project owner; actual authorization supplied by owner.",
            "scope": "Offline Block V, estimator unchanged, estimates only, no live work",
            "refs_verified": sorted(confirmed.values(), key=lambda r: r["path"]),
            "isolated_setup": setup,
            "registry_scope": "isolated candidate workspace",
        },
    )
    (DEST / "phase5c-exact-config.json").write_bytes(
        (SEALED / "phase5c-exact-config.json").read_bytes()
    )
    (DEST / "phase5c-protocol-authorized.json").write_bytes(protocol_raw)
    (DEST / "formal-admissions.json").write_bytes(registry.read_bytes())
    print(f"Verified {len(confirmed)} artifact references and staged exact approval in {scratch}")


if __name__ == "__main__":
    stage(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
