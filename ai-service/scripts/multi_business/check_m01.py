"""Run the M01 component audit offline. Publish only sanitized aggregate results."""

import argparse
import hashlib
import json
import os
import platform
import sys
import tempfile
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

SERVICE = Path(__file__).resolve().parents[2]
ROOT = SERVICE.parent
SUITES = (
    "test_backend_contracts",
    "test_phase4d",
    "test_phase4e",
    "test_deterministic",
    "test_oracle",
    "test_runner",
    "test_llm_baselines",
    "test_multi_business_claim",
)


def history_digest():
    base = ROOT / "docs/ai-agent/05-experimental-evaluation"
    digest = hashlib.sha256()
    entries = 0
    for name in ("5c-verification-policy-evaluation", "5d-ablation-and-robustness"):
        directory = base / name
        if not directory.is_dir():
            raise FileNotFoundError(directory)
        for path in sorted(p for p in directory.rglob("*") if p.is_file()):
            relative = path.relative_to(base).as_posix()
            digest.update(relative.encode() + b"\0" + hashlib.sha256(path.read_bytes()).digest())
            entries += 1
    return {"files": entries, "sha256": digest.hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path, help="New JSON file")
    output = parser.parse_args().out.resolve()
    if output.exists():
        parser.error("choose a new output file to retain earlier evidence")
    os.chdir(SERVICE)
    sys.path.insert(0, str(SERVICE))
    os.environ["PYTEST_DISABLE_PLUGIN_AUTOLOAD"] = "1"
    network_events = Counter()

    def offline(event, _args):
        if event in {"socket.connect", "socket.sendto", "socket.getaddrinfo"}:
            network_events[event] += 1
            raise RuntimeError("offline M01 component check")

    sys.addaudithook(offline)
    import pytest

    before = history_digest()
    with tempfile.TemporaryDirectory(prefix="glowup-m01-") as folder:
        report = Path(folder) / "suite.xml"
        args = ["-q", "-p", "no:cacheprovider", "--junitxml", str(report)]
        code = pytest.main([*args, *(f"tests/{suite}.py" for suite in SUITES)])
        suites = {}
        if report.exists():
            for case in ET.parse(report).iterfind(".//testcase"):
                suite = case.attrib["classname"].split(".")[-1]
                status = next(
                    (s for s in ("error", "failure", "skipped") if case.find(s) is not None),
                    "passed",
                )
                suites.setdefault(suite, Counter())[status] += 1
    after = history_digest()
    ok = (
        code == 0
        and before == after
        and not network_events
        and set(suites) == set(SUITES)
        and all(set(counts) == {"passed"} for counts in suites.values())
    )
    result = {
        "check": "M01 offline components and common claim format",
        "python": platform.python_version(),
        "pytest": pytest.__version__,
        "pytest_exit": int(code),
        "suites": suites,
        "passed": ok,
        "transport": "fixture/mock/replay",
        "blocked_network_events": network_events,
        "locked_history_before": before,
        "locked_history_after": after,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
