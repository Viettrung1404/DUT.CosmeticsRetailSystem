"""Checkpointed Phase 3C development live runner for an accepted Gate B pilot."""

import argparse
import hashlib
import json
import os
import re
import tempfile
from collections import deque
from datetime import UTC, datetime, timedelta
from time import monotonic, monotonic_ns, sleep
from unittest.mock import patch

from pydantic import SecretStr

from app import llm_gateway as llm
from app.slot_wire import ROLE_SCOPED_PROFILES, SKU_ROUTER_PROFILE
from research.dataset import load_manifest
from research.gate_b_autonomous import (
    AUTHORIZATION,
    LEDGER,
    prior_development_attempts,
    recorded_daily_usage,
    tokens,
)
from research.gate_b_probes import (
    NAMED_SKU_DIAGNOSTIC,
    OUT,
    SKU_ROUTER,
    SKU_ROUTER_FULL,
    SPLIT_PILOTS,
    capability,
    capture_opener,
    requests,
)
from research.llm_baselines import (
    AdaptiveSlotDecision,
    CompactResolvedDecision,
    role_scoped_envelopes,
)
from research.phase3b import calibrate
from research.phase3c import run, summarize
from research.runner import DEFAULT

STAGES = (("B0-llm", 2), ("B1", 2), ("B2", 2), ("B2", 5))
ENDPOINT_BLOCKS = {"http_401", "http_402", "http_403", "http_429"}


class Checkpoint(Exception):
    pass


def read(path):
    return json.loads(path.read_bytes())


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def write_json(path, state):
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=path.parent, delete=False
    ) as temporary:
        json.dump(state, temporary, ensure_ascii=False, indent=2)
        temporary.write("\n")
        staging = temporary.name
    try:
        os.replace(staging, path)
    finally:
        if os.path.exists(staging):
            os.unlink(staging)


def token_wait(reset):
    factors = {"d": 86400, "h": 3600, "m": 60, "s": 1}
    parts = re.findall(r"(\d+(?:\.\d+)?)([dhms])", reset or "")
    if not parts:
        return 61
    return 1 + sum(float(amount) * factors[unit] for amount, unit in parts)


class Dispatch:
    def __init__(self, cap, state, path, expires, pilot):
        self.cap = cap
        self.state = state
        self.path = path
        self.expires = expires
        self.key = SecretStr(os.environ["GROQ_API_KEY"])
        self.key_hash = digest(self.key.get_secret_value().encode())
        self.sent = deque()
        self.pilot_reserve = pilot
        self.wait_ns = 0

    def wait(self, seconds):
        start = monotonic_ns()
        sleep(seconds)
        self.wait_ns += monotonic_ns() - start

    def authorize(self, reserve):
        if datetime.now(UTC) >= self.expires:
            raise Checkpoint("Standing authorization expired.")
        attempts = self.state["attempts"]
        total = self.pilot_reserve + sum(row["reserve"] for row in attempts)
        if total + reserve > 2000000:
            raise Checkpoint("Standing token reserve exhausted.")
        recent = datetime.now(UTC) - timedelta(days=1)
        daily = sum(
            entry["accounted_tokens"]
            for entry in self.state["prior_usage"]
            if datetime.fromisoformat(entry["recorded_utc"]) > recent
        )
        for row in attempts:
            if datetime.fromisoformat(row["started_utc"]) > recent:
                daily += tokens(row.get("event", {}), row["reserve"], row.get("reply"))
        if daily + reserve > 200000:
            raise Checkpoint("Local Free Plan daily token envelope exhausted.")
        last = attempts[-1] if attempts else {}
        observed_rates = last.get("reply", {}).get("rate_limits", {})
        rates = observed_rates or self.state["initial_rate_limits"]
        has_fresh_tokens = (not last or bool(observed_rates)) and (
            "x-ratelimit-remaining-tokens" in rates
        )
        if (
            rates.get("x-ratelimit-limit-requests") != "1000"
            or rates.get("x-ratelimit-limit-tokens") != "8000"
        ):
            raise Checkpoint("Expected Free Plan limits were not observed.")
        anchor = last.get("started_utc", self.state["initial_rate_timestamp"])
        elapsed = (datetime.now(UTC) - datetime.fromisoformat(anchor)).total_seconds()
        if int(rates.get("x-ratelimit-remaining-requests", "0")) < 1 and (
            elapsed < token_wait(rates.get("x-ratelimit-reset-requests"))
        ):
            raise Checkpoint("Provider request quota exhausted.")
        status = last.get("event", {}).get("http_status")
        if status in {401, 402, 403}:
            raise Checkpoint(f"Provider returned HTTP {status}.")
        if status == 429 and elapsed < token_wait(rates.get("x-ratelimit-reset-tokens")):
            raise Checkpoint("Provider throttled dispatch; wait for its quota reset.")
        if has_fresh_tokens and int(rates["x-ratelimit-remaining-tokens"]) < reserve:
            self.wait(max(0, token_wait(rates.get("x-ratelimit-reset-tokens")) - elapsed))
        elif not has_fresh_tokens:
            self.wait(max(0, 61 - elapsed))
        while self.sent and monotonic() - self.sent[0][0] >= 60:
            self.sent.popleft()
        while len(self.sent) >= 30 or (
            not has_fresh_tokens and sum(cost for _, cost in self.sent) + reserve > 8000
        ):
            self.wait(max(0.1, 60.1 - (monotonic() - self.sent[0][0])))
            while self.sent and monotonic() - self.sent[0][0] >= 60:
                self.sent.popleft()

    def attempt(self, cell, number, request, schema):
        body = llm.wire_bytes(self.cap, request, schema)
        wire_hash = digest(body)
        for row in self.state["attempts"]:
            if (row["cell"], row["number"]) == (cell, number):
                if row["wire_hash"] != wire_hash or row["status"] != "finished":
                    raise Checkpoint("Interrupted or changed request requires reconciliation.")
                return row
        if request.data_class != "synthetic_public" or llm.SENSITIVE.search(
            request.system + "\n" + request.input
        ):
            raise llm.GatewayError("privacy_blocked")
        reserve = len(body) + 128 + request.max_output
        if reserve > 8000:
            raise llm.GatewayError("development_request_exceeds_tpm")
        self.authorize(reserve)
        limits = llm.Limits(
            attempts=1,
            rpm=30,
            tpm=8000,
            input_tpm=8000,
            output_tpm=8000,
            tokens=reserve,
            timeout=25,
            retries=0,
        )
        permit = llm.Permit(
            provider="groq",
            model=self.cap.model,
            revision=self.cap.revision,
            expires_utc=min(datetime.now(UTC) + timedelta(minutes=3), self.expires),
            billing_disabled=True,
            eligibility_verified=True,
            license_reviewed=True,
            data_policy_reviewed=True,
            quota_reference=AUTHORIZATION + "; frozen development split; " + wire_hash,
            limits=limits,
            approved_wire_hashes={wire_hash},
            credential_sha256=self.key_hash,
        )
        gateway = llm.Gateway(self.cap, llm.Quota(limits), mode="live", permit=permit, key=self.key)
        row = {
            "cell": cell,
            "number": number,
            "wire_hash": wire_hash,
            "reserve": reserve,
            "started_utc": datetime.now(UTC).isoformat(),
            "status": "reserved",
        }
        if request.task == "B2":
            observations = json.loads(request.input)["observations"]
            row["observations"] = {
                "count": len(observations),
                "sha256": digest(json.dumps(observations, sort_keys=True).encode()),
            }
            row["schema"] = schema.__name__
        self.state["attempts"].append(row)
        write_json(self.path, self.state)
        records = []
        started = monotonic()
        error = None
        response = None
        with patch.object(llm, "build_opener", capture_opener(records, schema)):
            try:
                response = gateway.call(request, schema)
            except llm.GatewayError as exc:
                error = str(exc)
        event = gateway.events[0] if gateway.events else {}
        reply = records[-1] if records else {}
        self.sent.append((started, tokens(event, reserve, reply)))
        if response is not None and not reply.get("content"):
            response, error = None, "development_response_redacted"
        row.update(
            status="finished",
            event=event,
            reply=reply,
            error=error,
            response=response.model_dump(mode="json") if response else None,
        )
        write_json(self.path, self.state)
        if event.get("http_status") in ENDPOINT_BLOCKS:
            raise Checkpoint(f"Provider returned HTTP {event['http_status']}; attempt recorded.")
        return row


class CellGateway:
    mode = "live"

    def __init__(self, dispatch, cell):
        self.dispatch = dispatch
        self.capability = dispatch.cap
        self.cell = cell
        self.events = []

    def call(self, request, schema, **_options):
        row = self.dispatch.attempt(self.cell, len(self.events) + 1, request, schema)
        if row["event"]:
            self.events.append(row["event"])
        if row["error"]:
            raise llm.GatewayError(row["error"])
        return llm.TurnResponse.model_validate(row["response"])


class ContinuedCellGateway(CellGateway):
    def __init__(self, dispatch, cell, previous):
        super().__init__(dispatch, cell)
        self.previous = previous
        self.replay_ns = 0

    def clock(self):
        return monotonic_ns() - self.dispatch.wait_ns + self.replay_ns

    def call(self, request, schema, **options):
        number = len(self.events) + 1
        if number > len(self.previous):
            return super().call(request, schema, **options)
        row = self.previous[number - 1]
        if row["wire_hash"] != digest(llm.wire_bytes(self.capability, request, schema)):
            raise Checkpoint("Continuation differs from the original wire.")
        event = row["event"]
        self.events.append(event)
        self.replay_ns += round(event["latency_ms"] * 1_000_000)
        if row["error"]:
            raise llm.GatewayError(row["error"])
        return llm.TurnResponse.model_validate(row["response"])


def rate_delayed_cells(state):
    return tuple(
        cell
        for cell, row in state["rows"].items()
        if cell.startswith("B2/5/")
        and row["result"]["status"] == "budget_exhausted"
        and row["trace"]["runtime_ns"] > row["trace"]["deadline_ms"] * 1_000_000
        and 1 < len(row["gateway"]) < 5
        and sum(e["latency_ms"] for e in row["gateway"]) < row["trace"]["deadline_ms"]
    )


def qualify_pilot(pilot_file, cap, blocks):
    pilot = read(pilot_file)
    split = pilot["block"] in SPLIT_PILOTS
    if cap.revision == SKU_ROUTER:
        if pilot["block"] != NAMED_SKU_DIAGNOSTIC:
            raise SystemExit("Routed qualification requires the latest LE diagnostic checkpoint.")
        expectation = requests(cap, SKU_ROUTER_FULL)
        sources = [
            (pilot_file.with_name("gate-b-autonomous-05-catalog.json"), {"inclusive"}),
            (pilot_file.with_name("gate-b-autonomous-08-role-store.json"), {"strict"}),
            (
                pilot_file.with_name("gate-b-autonomous-06-action-hint.json"),
                {"lookup", "tool", "quote"},
            ),
        ]
    else:
        expectation = requests(cap, SPLIT_PILOTS.get(pilot["block"], pilot["block"]))
        sources = [(pilot_file, None)]
    if split and cap.revision != SKU_ROUTER:
        sources.append(
            (
                pilot_file.with_name("gate-b-autonomous-06-action-hint.json"),
                {"lookup", "tool", "quote"},
            )
        )
    if pilot["block"] == NAMED_SKU_DIAGNOSTIC and cap.revision != SKU_ROUTER:
        sources.append((pilot_file.with_name("gate-b-autonomous-08-role-store.json"), {"strict"}))
    qualified = {}
    for source, names in sources:
        report = read(source)
        entry = next((item for item in blocks if item["artifact"] == source.name), {})
        manifest = source.with_suffix(".manifest.json")
        if (
            entry.get("status") != "finished"
            or report["model"] != cap.model
            or digest(manifest.read_bytes()) != entry.get("manifest_sha256")
            or len(report["rows"]) != len(report["events"])
        ):
            raise SystemExit("Capability pilot source does not match its ledger manifest.")
        authenticated = {item["probe"]: item for item in read(manifest)["rows"]}
        for row, event in zip(report["rows"], report["events"], strict=True):
            probe = row["probe"]
            if names is not None and probe not in names:
                continue
            allowed = authenticated.get(probe, {})
            if (
                row["semantic_match"] is True
                and row.get("gateway_error") is None
                and row.get("raw_schema_valid") is True
                and event.get("http_status") == 200
                and event.get("valid") is True
                and all(row.get(name) == allowed.get(name) for name in ("wire_hash", "expected"))
            ):
                qualified[probe] = {
                    "wire_hash": row["wire_hash"],
                    "expected": row["expected"],
                    "source": source.name,
                    "sha256": digest(source.read_bytes()),
                }
    if len(expectation) != 5 or not all(
        all(
            qualified.get(row["probe"], {}).get(name) == row[name]
            for name in ("wire_hash", "expected")
        )
        for row in expectation
    ):
        raise SystemExit("Live capability qualification requires 5/5 exact-wire passes.")
    return pilot, qualified


def evaluate(pilot_file, output, revision=None, continue_from=None):
    cap = capability(revision or read(pilot_file)["revision_label"])
    ledger = read(LEDGER)
    expiry = datetime.fromisoformat(ledger["expires_utc"])
    if ledger["blocks"][-1]["artifact"] != pilot_file.name:
        raise SystemExit("The selected pilot must match the standing authorization ledger.")
    pilot, qualification = qualify_pilot(pilot_file, cap, ledger["blocks"])
    profile = {
        "pilot_sha256": digest(pilot_file.read_bytes()),
        "data_sha256": digest(DEFAULT.read_bytes()),
        "capability": cap.model_dump(mode="json"),
    }
    if cap.baseline_action_hint:
        adaptive_schema = AdaptiveSlotDecision
        if cap.slot_prompt_revision in ROLE_SCOPED_PROFILES:
            manifest = load_manifest(DEFAULT)
            roles = tuple(
                sorted({manifest.products[v.product].role for v in manifest.variants.values()})
            )
            adaptive_schema = role_scoped_envelopes(roles)[2]
        profile["adaptive_wire_schema_sha256"] = digest(
            json.dumps(adaptive_schema.model_json_schema(), sort_keys=True).encode()
        )
    if cap.slot_prompt_revision == SKU_ROUTER_PROFILE:
        profile["named_sku_adaptive_schema_sha256"] = digest(
            json.dumps(CompactResolvedDecision.model_json_schema(), sort_keys=True).encode()
        )
    if pilot["block"] in SPLIT_PILOTS:
        profile["qualified_probes"] = qualification
    previous_attempts, recovery_cells = {}, ()
    if continue_from:
        parent = read(continue_from)
        if (
            cap.revision != SKU_ROUTER
            or parent["status"] != "complete"
            or parent["profile"] != profile
        ):
            raise SystemExit(
                "Continuation requires the completed development matrix for this revision."
            )
        recovery_cells = rate_delayed_cells(parent)
        if not recovery_cells:
            raise SystemExit("No rate-delayed B2 cells to continue.")
        previous_attempts = {
            cell: [item for item in parent["attempts"] if item["cell"] == cell]
            for cell in recovery_cells
        }
        profile["continuation"] = {
            "parent": continue_from.name,
            "sha256": digest(continue_from.read_bytes()),
            "cells": list(recovery_cells),
        }
    if output.exists():
        state = read(output)
        if state["profile"] != profile:
            raise SystemExit("Resume inputs differ from the frozen experiment.")
    else:
        historical = [
            {
                "artifact": "prior development wire " + attempt["wire_hash"],
                "accounted_tokens": tokens(
                    attempt.get("event", {}), attempt["reserve"], attempt.get("reply")
                ),
                "recorded_utc": attempt["started_utc"],
            }
            for attempt in prior_development_attempts(output)
        ]
        initial_reply, initial_time = pilot["rows"][-1]["reply"], pilot["recorded_utc"]
        if continue_from:
            latest = parent["attempts"][-1]
            initial_reply, initial_time = latest["reply"], latest["started_utc"]
        state = {
            "profile": profile,
            "started_utc": datetime.now(UTC).isoformat(),
            "initial_rate_limits": initial_reply["rate_limits"],
            "initial_rate_timestamp": initial_time,
            "prior_usage": recorded_daily_usage(ledger) + historical,
            "status": "running",
            "attempts": [],
            "rows": {},
        }
    if state["status"] == "complete":
        print("Development experiment already complete.")
        return
    m = load_manifest(DEFAULT)
    fits = calibrate(m)
    catalog = tuple((sku, m.products[v.product].role) for sku, v in m.variants.items())
    pilot_reserve = sum(block["reserved"] for block in ledger["blocks"]) + sum(
        attempt["reserve"] for attempt in prior_development_attempts(output)
    )
    dispatch = Dispatch(cap, state, output, expiry, pilot_reserve)
    state["status"] = "running"
    try:
        for arm, cap_attempts in STAGES:
            for task in m.tasks:
                cell = f"{arm}/{cap_attempts}/{task.taskId}"
                if cell in state["rows"] or continue_from and cell not in recovery_cells:
                    continue
                gateway = CellGateway(dispatch, cell)
                if continue_from:
                    gateway = ContinuedCellGateway(dispatch, cell, previous_attempts[cell])
                row = run(
                    m,
                    task,
                    arm,
                    cap_attempts,
                    fits[task.familyId],
                    catalog,
                    run_key="gate-b-live",
                    gateway=gateway,
                    clock=gateway.clock if continue_from else None,
                )
                state["rows"][cell] = row
                write_json(output, state)
                print(f"{cell} complete, provider attempts {len(state['attempts'])}", flush=True)
    except Checkpoint as error:
        state.update(status="blocked", blocker=str(error))
    else:
        state["status"] = "complete"
        state.pop("blocker", None)
        state["scorecard"] = {}
        for arm, attempt_cap in STAGES:
            label = f"{arm}/{attempt_cap}"
            rows = [row for cell, row in state["rows"].items() if cell.startswith(label + "/")]
            if not rows:
                continue
            stats = summarize(rows)
            for key in ("p50_mock_ms", "p95_mock_ms", "http_429_mock"):
                stats[key.replace("mock", "live")] = stats.pop(key)
            stats["cloud_egress_attempts"] = sum(
                a["cell"].startswith(label + "/") and bool(a.get("event"))
                for a in state["attempts"]
            )
            state["scorecard"][label] = stats
    write_json(output, state)
    if state["status"] == "blocked":
        raise SystemExit(state["blocker"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("pilot")
    parser.add_argument("--output", default="gate-b-autonomous-development.json")
    parser.add_argument("--revision", choices=(SKU_ROUTER,))
    parser.add_argument("--continue-from")
    args = parser.parse_args()
    names = (args.pilot, args.output) + ((args.continue_from,) if args.continue_from else ())
    if any("/" in x or "\\" in x for x in names) or not (
        args.output.startswith("gate-b-autonomous-development") and args.output.endswith(".json")
    ):
        raise SystemExit("Use evidence filenames in the Gate B results directory.")
    lock = LEDGER.with_suffix(".lock")
    with lock.open("x", encoding="utf-8"):
        pass
    try:
        evaluate(
            OUT / args.pilot,
            OUT / args.output,
            args.revision,
            OUT / args.continue_from if args.continue_from else None,
        )
    finally:
        lock.unlink()
