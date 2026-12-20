"""Reconstruct exact Phase 5A inputs in a portable allowlisted source archive."""

import argparse
import json
from hashlib import sha256
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

REPO = Path(__file__).resolve().parents[3]
BASE = "docs/ai-agent/05-experimental-evaluation"
PARENT = f"{BASE}/5a-readiness"
OUT = REPO / BASE / "5b-independent-benchmark"
CANDIDATE = "042e76a29e4313f5a0a6c2e90ac06cb12937c4d0c34570799a89a74f76452075"


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def digest(raw):
    return sha256(raw).hexdigest()


def dump(path, value):
    path.write_bytes(
        (json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode()
    )


def require(condition, message):
    if not condition:
        raise ValueError(message)


def expected_files():
    manifest = (REPO / PARENT / "candidate.json").read_bytes()
    lock = json.loads(manifest)
    fingerprint = lock.pop("candidate_sha256")
    require(fingerprint == CANDIDATE == digest(canonical(lock)), "wrong Phase 5A candidate")
    files = {
        **lock["sources"],
        **{v["path"]: v["sha256"] for v in lock["artifacts"].values()},
        f"{PARENT}/candidate.json": digest(manifest),
    }
    return lock, files


def validate_member(name):
    path = PurePosixPath(name)
    barred = {".env", ".venv", ".runs", "__pycache__", ".aws", ".git", "credentials"}
    require(
        not path.is_absolute()
        and ".." not in path.parts
        and "\\" not in name
        and ":" not in name
        and not any(p.lower() in barred or p.lower().startswith(".env") for p in path.parts),
        f"unsafe archive member {name}",
    )


def reconstruct(destination):
    lock, expected = expected_files()
    export = REPO / "ai-service/ai-service.zip"
    sources = {}
    with ZipFile(export) as archived, ZipFile(destination, "w") as output:
        for name, fingerprint in sorted(expected.items()):
            validate_member(name)
            raw = (REPO / name).read_bytes()
            origin = "workspace"
            if digest(raw) != fingerprint:
                origin = "ai-service.zip"
                raw = archived.read(name.removeprefix("ai-service/"))
            require(digest(raw) == fingerprint, f"no byte-identical locked copy: {name}")
            output.writestr(ZipInfo(name), raw, compress_type=ZIP_DEFLATED, compresslevel=9)
            sources[name] = {"sha256": fingerprint, "origin": origin}
    report = {
        "candidate_sha256": CANDIDATE,
        "artifact": destination.name,
        "zip_sha256": digest(destination.read_bytes()),
        "sources": sources,
        "locked_runtime_sha256": lock["runtime"]["sha256"],
        "live_workspace_drift_recovered": [
            name for name, meta in sources.items() if meta["origin"] == "ai-service.zip"
        ],
        "formal_registry_included": False,
    }
    dump(destination.with_suffix(".json"), report)
    return report


def verify_snapshot(archive, root=None):
    lock, expected = expected_files()
    with ZipFile(archive) as zipped:
        require(sorted(zipped.namelist()) == sorted(expected), "snapshot inventory differs")
        contents = {}
        for name, fingerprint in expected.items():
            validate_member(name)
            raw = zipped.read(name)
            require(digest(raw) == fingerprint, f"snapshot content drift: {name}")
            contents[name] = raw
    if root is not None:
        root.mkdir(parents=True, exist_ok=False)
        for name, raw in contents.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
        # An extracted source-only snapshot must also start with a closed gate.
        (root / PARENT / "formal-admissions.json").write_bytes(b"[]\n")
    return lock


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reconstruct", action="store_true")
    parser.add_argument("--extract-to", type=Path)
    args = parser.parse_args()
    archive = OUT / "offline-candidate-v2.zip"
    if args.reconstruct:
        require(not archive.exists(), "offline escrow exists")
        reconstruct(archive)
    verify_snapshot(archive, args.extract_to)


if __name__ == "__main__":
    main()
