"""Build and byte-verify the allowlisted M11 handoff ZIP."""

import argparse
import hashlib
import io
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from research.multi_business.m11.runner import ARTIFACTS, HERE, ROOT

SECRET = re.compile(
    rb"eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{10,}"
    rb"|gsk_[A-Za-z0-9]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----"
)
FILES = (
    "13_real_model_pilot_report.md",
    "m11-experiment-manifest.json",
    "m11-ledger.jsonl",
    "review/m11_runtime.md",
    "evidence/m11-real-status.json",
    "evidence/m11-real-results-table.json",
    "evidence/m11-offline-checks.json",
    "evidence/m11-prelive-v1-manifest.json",
    "evidence/m11-prelive-v1-status.json",
    "evidence/m11-v2-original-manifest.json",
    "evidence/m11-before-user-agent-manifest.json",
    "evidence/m11-before-preflight-reallocation-manifest.json",
    "evidence/m11-v2-before-dispatch-status.json",
)
README = """# GlowUp M11

Start with [the report](docs/ai-agent-multi-business/13_real_model_pilot_report.md) and
[the runtime guide](docs/ai-agent-multi-business/review/m11_runtime.md). The real-mode trace
contains the preflight access failures, the successful User-Agent probe, and the measured
pilot and demo rows. The isolated NestJS stub and mock wiring checks are labeled separately.

M11 source and tests are included at their repository paths. The existing shared gateway,
executor, scorer and project dependencies are needed from the GlowUp checkout. The experiment
manifest pins the upstream sources. No account evidence or credential is included.
"""


def payloads():
    selected = [
        *(ARTIFACTS / n for n in FILES),
        *sorted(p for p in HERE.iterdir() if p.suffix in {".py", ".json"}),
        ROOT / "ai-service/tests/test_multi_business_m11.py",
        Path(__file__).resolve(),
    ]
    members = {p.relative_to(ROOT).as_posix(): p.read_bytes() for p in selected}
    members["README.md"] = README.encode()
    for name, value in members.items():
        if SECRET.search(value):
            raise ValueError(f"suspicious credential in package member: {name}")
        if name.endswith(".md"):
            for link in re.findall(r"\[[^\]\n]+\]\(([^)\s]+)\)", value.decode("utf8")):
                if not link.startswith(("https://", "http://", "#")):
                    linked = ((ROOT / name).parent / link.split("#", 1)[0]).resolve()
                    if not linked.is_relative_to(ROOT) or not linked.is_file():
                        raise ValueError(f"unresolved source link in {name}: {link}")
    members["FILES_SHA256.json"] = (
        json.dumps({p: hashlib.sha256(b).hexdigest() for p, b in members.items()}, indent=2) + "\n"
    ).encode()
    return members


def verify(path, members):
    with ZipFile(path) as bundle:
        if (
            len(bundle.namelist()) != len(members)
            or set(bundle.namelist()) != members.keys()
            or bundle.testzip()
            or any(bundle.read(name) != body for name, body in members.items())
        ):
            raise ValueError("M11 ZIP verification failed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    members = payloads()
    if not args.out.exists():
        buf = io.BytesIO()
        with ZipFile(buf, "w", compression=ZIP_DEFLATED) as bundle:
            for name, value in members.items():
                bundle.writestr(name, value)
        buf.seek(0)
        verify(buf, members)
        with args.out.open("xb") as out:
            out.write(buf.getvalue())
    verify(args.out, members)
    print(
        json.dumps(
            {
                "status": "PASS",
                "members": len(members),
                "sha256": hashlib.sha256(args.out.read_bytes()).hexdigest(),
            }
        )
    )


if __name__ == "__main__":
    main()
