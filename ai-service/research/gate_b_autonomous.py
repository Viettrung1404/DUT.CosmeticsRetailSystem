"""Scoped Gate B pilot dispatcher under the owner's standing Free Plan authorization."""

import argparse
import hashlib
import json
import os
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from time import sleep

from app.llm_gateway import Limits, Permit
from research.gate_b_probes import (
    ACTION_HINT,
    BUDGET_DIAGNOSTIC,
    BUDGET_SLOTS,
    CATALOG,
    DESCRIBED,
    GROUNDED,
    GROUNDED_768,
    LOW,
    LOW_768,
    NAMED_SKU,
    NAMED_SKU_DIAGNOSTIC,
    OUT,
    RESOLVED,
    ROLE_STORE,
    ROLE_STORE_DIAGNOSTIC,
    VERSION,
    capability,
    live,
    requests,
    write_json,
)

LEDGER = OUT / "gate-b-autonomous-ledger.json"
PROFILES = {
    "slot-diagnostic-low": LOW,
    "strict-slots-low": LOW,
    "slot-diagnostic-low-768": LOW_768,
    "strict-slots-low-768": LOW_768,
    "slot-diagnostic-grounded": GROUNDED,
    "strict-slots-grounded": GROUNDED,
    "slot-diagnostic-grounded-768": GROUNDED_768,
    "strict-slots-grounded-768": GROUNDED_768,
    "strict-slots-resolved": RESOLVED,
    "strict-slots-catalog": CATALOG,
    "strict-slots-catalog-descriptions": DESCRIBED,
    "strict-slots-catalog-descriptions-actions": ACTION_HINT,
    BUDGET_DIAGNOSTIC: BUDGET_SLOTS,
    ROLE_STORE_DIAGNOSTIC: ROLE_STORE,
    NAMED_SKU_DIAGNOSTIC: NAMED_SKU,
}
AUTHORIZATION = "Owner standing authorization, 2026-11-30, Gate B synthetic development only"
PRIOR_LIVE = (
    "real-groq-pilot.json",
    "real-groq-diagnostic.json",
    "real-groq-pilot-identified-client.json",
    "gate-b-original-probe-diagnostic.json",
    "gate-b-original-probe-controls.json",
    "gate-b-revised-pilot.json",
    "gate-b-slot-v3-live.json",
)


def tokens(event, reserve, reply=None):
    usage = event.get("usage")
    if usage:
        return usage["input_tokens"] + usage["output_tokens"]
    raw_usage = (reply or {}).get("usage") or {}
    return raw_usage.get("total_tokens", reserve)


def recorded_daily_usage(ledger):
    recent = datetime.now(UTC) - timedelta(days=1)
    entries = []
    for name in (*PRIOR_LIVE, *(block["artifact"] for block in ledger["blocks"])):
        path = OUT / name
        report = json.loads(path.read_bytes())
        timestamp = report.get("recorded_utc")
        end = (
            datetime.fromisoformat(timestamp)
            if timestamp
            else datetime.fromtimestamp(path.stat().st_mtime, UTC)
        )
        if end > recent:
            charge = sum(
                tokens(event, event["reserved_input"] + event["reserved_output"])
                for event in report["events"]
            )
            entries.append(
                {"artifact": name, "accounted_tokens": charge, "recorded_utc": end.isoformat()}
            )
    return entries


def prior_development_attempts(output=None):
    for path in OUT.glob("gate-b-autonomous-development*.json"):
        if path != output:
            report = json.loads(path.read_bytes())
            diagnostic = report.get("classification", "").startswith("diagnostic/remediation,")
            for attempt in report["attempts"]:
                yield attempt | {"diagnostic": diagnostic}


def load_ledger(now):
    if LEDGER.exists():
        return json.loads(LEDGER.read_bytes())
    diagnostic = OUT / "gate-b-autonomous-01-diagnostic.json"
    evidence = json.loads(diagnostic.read_bytes())
    original = requests(capability(VERSION), "slot-diagnostic")
    assert [row["wire_hash"] for row in evidence["rows"]] == [row["wire_hash"] for row in original]
    assert len(evidence["events"]) == 2
    return {
        "authorization": AUTHORIZATION,
        "expires_utc": (now + timedelta(hours=24)).isoformat(),
        "diagnostic_attempts_limit": 30,
        "diagnostic_reserve_limit": 150000,
        "total_reserve_limit": 2000000,
        "blocks": [
            {
                "artifact": diagnostic.name,
                "block": "slot-diagnostic",
                "attempts": 2,
                "reserved": 9398,
                "recorded_utc": evidence["recorded_utc"],
                "status": "finished",
            }
        ],
    }


def run(block, output_name):
    cap = capability(PROFILES[block])
    path = OUT / output_name
    if path.parent != OUT or not path.name.startswith("gate-b-autonomous-") or path.exists():
        raise SystemExit("Expected an unused Gate B autonomous evidence filename.")
    lock = LEDGER.with_suffix(".lock")
    with lock.open("x", encoding="utf-8"):
        pass
    try:
        now = datetime.now(UTC)
        ledger = load_ledger(now)
        if datetime.fromisoformat(ledger["expires_utc"]) <= now:
            raise SystemExit("Standing authorization expired.")
        blocks = ledger["blocks"]
        previous = blocks[-1]
        if previous["status"] != "finished":
            raise SystemExit("Prior block requires reconciliation before dispatch.")
        prior = json.loads((OUT / previous["artifact"]).read_bytes())
        earlier_attempts = list(prior_development_attempts())
        latest = max(earlier_attempts, key=lambda item: item["started_utc"], default=None)
        last_dispatch = previous["recorded_utc"]
        event, reply = prior["events"][-1], prior["rows"][-1]["reply"]
        if latest and latest["started_utc"] > last_dispatch:
            if latest["status"] != "finished":
                raise SystemExit("Prior development attempt requires reconciliation.")
            last_dispatch = latest["started_utc"]
            event, reply = latest["event"], latest["reply"]
        if event.get("http_status") in {401, 402, 403, 429}:
            raise SystemExit("Provider authentication, billing or quota needs reconciliation.")
        rates = reply.get("rate_limits", {})
        if (
            rates.get("x-ratelimit-limit-requests") != "1000"
            or rates.get("x-ratelimit-limit-tokens") != "8000"
        ):
            raise SystemExit("Provider has not confirmed the expected Free Plan rate limits.")
        rows = requests(cap, block)
        count = len(rows)
        reserve = sum(row["reserved_tokens"] for row in rows)
        diagnoses = [item for item in earlier_attempts if item["diagnostic"]]
        prior_diag_attempts = sum(row["attempts"] for row in blocks) + len(diagnoses)
        prior_diag_reserve = sum(row["reserved"] for row in blocks) + sum(
            item["reserve"] for item in diagnoses
        )
        if (
            prior_diag_attempts + count > ledger["diagnostic_attempts_limit"]
            or prior_diag_attempts + count > 30
            and block not in {ROLE_STORE_DIAGNOSTIC, NAMED_SKU_DIAGNOSTIC}
            or prior_diag_attempts + count > 32
            and (block != NAMED_SKU_DIAGNOSTIC or [r["probe"] for r in rows] != ["inclusive"])
            or prior_diag_reserve + reserve > ledger["diagnostic_reserve_limit"]
            or int(rates.get("x-ratelimit-remaining-requests", "0")) < count
        ):
            raise SystemExit("Standing attempt, reserve or request quota exhausted.")
        daily = sum(item["accounted_tokens"] for item in recorded_daily_usage(ledger))
        recent = now - timedelta(days=1)
        for attempt in earlier_attempts:
            if datetime.fromisoformat(attempt["started_utc"]) > recent:
                daily += tokens(attempt.get("event", {}), attempt["reserve"], attempt.get("reply"))
        prior_reserve = sum(item["reserve"] for item in earlier_attempts)
        if (
            prior_reserve + sum(item["reserved"] for item in blocks) + reserve
            > ledger["total_reserve_limit"]
        ):
            raise SystemExit("Standing token reserve exhausted.")
        if daily + reserve > 200000:
            raise SystemExit("Conservative daily token envelope exhausted.")
        manifest = {
            "authorization": AUTHORIZATION,
            "block": block,
            "model": cap.model,
            "revision": cap.revision,
            "rows": rows,
            "attempts": count,
            "reserve": reserve,
            "limits": {"output_cap": cap.output_limit, "rpm": 30, "tpm": 8000, "retries": 0},
        }
        manifest_path = path.with_suffix(".manifest.json")
        write_json(manifest_path, manifest)
        fingerprint = hashlib.sha256(manifest_path.read_bytes()).hexdigest()
        entry = {
            "artifact": path.name,
            "block": block,
            "attempts": count,
            "reserved": reserve,
            "manifest_sha256": fingerprint,
            "status": "reserved",
        }
        blocks.append(entry)
        write_json(LEDGER, ledger)
        elapsed = (datetime.now(UTC) - datetime.fromisoformat(last_dispatch)).total_seconds()
        sleep(max(0, 61 - elapsed))
        key = os.environ["GROQ_API_KEY"]
        permit = Permit(
            provider="groq",
            model=cap.model,
            revision=cap.revision,
            expires_utc=min(
                datetime.now(UTC) + timedelta(minutes=9),
                datetime.fromisoformat(ledger["expires_utc"]),
            ),
            billing_disabled=True,
            eligibility_verified=True,
            license_reviewed=True,
            data_policy_reviewed=True,
            quota_reference=AUTHORIZATION + "; exact manifest " + fingerprint,
            limits=Limits(
                attempts=count,
                rpm=30,
                tpm=8000,
                input_tpm=8000,
                output_tpm=8000,
                tokens=reserve,
                timeout=25,
                retries=0,
            ),
            approved_wire_hashes={row["wire_hash"] for row in rows},
            credential_sha256=hashlib.sha256(key.encode()).hexdigest(),
        )
        with tempfile.TemporaryDirectory(prefix="glowup-autonomous-") as directory:
            temporary = Path(directory) / "permit.json"
            temporary.write_text(permit.model_dump_json(), encoding="utf-8")
            live(cap, block, temporary, path)
        evidence = json.loads(path.read_bytes())
        entry.update(
            status="finished",
            recorded_utc=evidence["recorded_utc"],
            dispatched_attempts=len(evidence["events"]),
        )
        write_json(LEDGER, ledger)
        print(path.name)
    finally:
        lock.unlink()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("block", choices=PROFILES)
    parser.add_argument("output_name")
    args = parser.parse_args()
    run(args.block, args.output_name)
