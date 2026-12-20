"""Account admission and durable Groq budget shared by preflight, pilot and local chat."""

import hashlib
import json
import re
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from time import monotonic, time
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

from pydantic import SecretStr

from app.llm_gateway import (
    URLS,
    Capability,
    Gateway,
    GatewayError,
    Limits,
    NoRedirect,
    Permit,
    Quota,
    Reply,
    privacy_guard,
    wire_bytes,
)

HERE = Path(__file__).resolve().parent
BUDGET = json.loads((HERE / "budget.json").read_text("utf8"))
REAL_CHECKPOINT = HERE.parents[2] / f".runs/{BUDGET['version']}-real.sqlite"
MODEL = BUDGET["model"]
INPUT = BUDGET["input_reserved_per_request"]
OUTPUT = BUDGET["output_per_request"]
CAPABILITY = Capability(
    provider="groq",
    model=MODEL,
    revision="unavailable",
    structured="schema",
    context_limit=INPUT + OUTPUT,
    output_limit=OUTPUT,
)
USER_AGENT = "GlowUp-M11-Development/2.0"


class AdmissionError(Exception):
    """Safe reason code, carried unchanged to the transcript."""


def account_settings(path, dotenv):
    if path is None or not path.is_file():
        raise AdmissionError("account_free_plan_and_model_limits_missing")
    try:
        account = json.loads(path.read_text("utf-8-sig"))
        observed = datetime.fromisoformat(account["observed_utc"])
        now = datetime.now(UTC)
        if not (
            account["source"] == "account_console_free_plan_and_limits"
            and account["plan"] == "Free"
            and account["paid_billing_enabled"] is False
            and account["model"] == MODEL
            and observed.tzinfo
            and now - timedelta(hours=24) < observed <= now
        ):
            raise ValueError
        for field in ("rpm", "tpm", "rpd_remaining", "tpd_remaining"):
            if type(account[field]) is not int or account[field] <= 0:
                raise ValueError
        for field in ("itpm", "otpm"):
            if field in account and (type(account[field]) is not int or account[field] <= 0):
                raise ValueError
        text = dotenv.read_text("utf-8-sig")
        key = next(
            (
                line.partition("=")[2].strip().strip("\"'")
                for line in text.splitlines()
                if line.partition("=")[0].strip() == "GROQ_API_KEY"
            ),
            "",
        )
        if not key or any(char.isspace() for char in key):
            raise AdmissionError("groq_key_unavailable")
    except KeyError, ValueError, TypeError, AttributeError, OSError:
        raise AdmissionError("account_evidence_invalid_or_expired") from None
    public = BUDGET["public_free_limits_upper_bound"]
    cap = {
        "rpm": min(account["rpm"], public["rpm"]),
        "tpm": min(account["tpm"], public["tpm"]),
        "itpm": min(account["tpm"], public["tpm"], account.get("itpm", account["tpm"])),
        "otpm": min(account["tpm"], public["tpm"], account.get("otpm", account["tpm"])),
        "requests": min(account["rpd_remaining"], BUDGET["max_requests"]),
        "daily_units": min(account["tpd_remaining"], public["tpd"]),
        "expires": (observed + timedelta(hours=24)).isoformat(),
    }
    return cap, SecretStr(key)


class Checkpoint:
    def __init__(self, path, pin, mode):
        if mode == "real" and path.resolve() != REAL_CHECKPOINT.resolve():
            raise AdmissionError("use_shared_m11_real_checkpoint")
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS metadata (id INTEGER PRIMARY KEY, pin TEXT, mode TEXT);
                CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, result TEXT);
                CREATE TABLE IF NOT EXISTS attempts (
                    id INTEGER PRIMARY KEY, session TEXT, phase TEXT, started REAL,
                    units INTEGER, status TEXT, metadata TEXT);
            """)
            db.execute("INSERT OR IGNORE INTO metadata VALUES (1, ?, ?)", (pin, mode))
            if db.execute("SELECT pin, mode FROM metadata").fetchone() != (pin, mode):
                raise AdmissionError("checkpoint_version_or_mode_mismatch")

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=2)
        try:
            with db:
                yield db
        finally:
            db.close()

    def sessions(self):
        with self.connect() as db:
            return {
                k: json.loads(r) if r else None
                for k, r in db.execute("SELECT id, result FROM sessions")
            }

    def attempts(self):
        with self.connect() as db:
            return [
                {
                    "attempt_id": attempt,
                    "session": session,
                    "phase": phase,
                    "started_unix_s": started,
                    "reserved_units": units,
                    "status": status,
                    **json.loads(metadata or "{}"),
                }
                for attempt, session, phase, started, units, status, metadata in db.execute(
                    "SELECT id, session, phase, started, units, status, metadata FROM attempts ORDER BY id"
                )
            ]

    def start(self, session):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM sessions WHERE result IS NULL").fetchone():
                raise AdmissionError("unreconciled_session_preserved")
            db.execute("INSERT INTO sessions VALUES (?, NULL)", (session,))

    def complete(self, session, result):
        with self.connect() as db:
            db.execute(
                "UPDATE sessions SET result=? WHERE id=? AND result IS NULL",
                (json.dumps(result, ensure_ascii=False), session),
            )

    def cancel_unstarted(self, session):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM attempts WHERE session=?", (session,)).fetchone():
                raise AdmissionError("cannot_discard_dispatched_session")
            db.execute("DELETE FROM sessions WHERE id=? AND result IS NULL", (session,))

    def reserve(self, session, phase, incoming, outgoing, cap):
        units = incoming + outgoing
        now = time()
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            spent = db.execute(
                "SELECT phase, started, units, status, metadata FROM attempts"
            ).fetchall()
            if any(row[3] == "pending" for row in spent):
                raise GatewayError("uncertain_request_no_retry")
            if any(json.loads(row[4] or "{}").get("actual_over_reservation") for row in spent):
                raise GatewayError("usage_overrun_stopped")
            if (
                len(spent) >= cap["requests"]
                or sum(row[0] == phase for row in spent) >= BUDGET[f"{phase}_requests"]
            ):
                raise GatewayError("m11_request_budget")
            if sum(row[2] for row in spent) + units > BUDGET["total_admission_units"]:
                raise GatewayError("m11_admission_budget")
            recent = [row for row in spent if row[1] >= now - 60]
            day = [row for row in spent if row[1] >= now - 86400]
            if (
                len(recent) >= cap["rpm"]
                or sum(charged(row) for row in recent) + units > cap["tpm"]
            ):
                raise GatewayError("account_minute_budget")
            for direction, size, field in (
                ("input", incoming, "itpm"),
                ("output", outgoing, "otpm"),
            ):
                if sum(charged(row, direction) for row in recent) + size > cap.get(
                    field, cap["tpm"]
                ):
                    raise GatewayError("account_minute_budget")
            if sum(charged(row) for row in day) + units > cap["daily_units"]:
                raise GatewayError("account_daily_budget")
            if spent:
                latest = json.loads(spent[-1][4] or "{}")
                headers = latest.get("headers", {})
                if (
                    spent[-1][1] >= now - 86400
                    and headers.get("x-ratelimit-remaining-requests") == "0"
                ):
                    raise GatewayError("provider_remaining_requests_zero")
                tpm_remaining = headers.get("x-ratelimit-remaining-tokens")
                if (
                    spent[-1][1] >= now - 60
                    and tpm_remaining is not None
                    and int(tpm_remaining) < units
                ):
                    raise GatewayError("provider_minute_budget")
                if now < latest.get("resume_after_unix", 0):
                    raise GatewayError("provider_retry_after")
            return db.execute(
                "INSERT INTO attempts(session,phase,started,units,status) VALUES(?,?,?,?,?)",
                (session, phase, now, units, "pending"),
            ).lastrowid

    def finish(self, attempt, event):
        with self.connect() as db:
            db.execute(
                "UPDATE attempts SET status='terminal',metadata=? WHERE id=?",
                (json.dumps(event), attempt),
            )


def charged(row, direction=None):
    meta = json.loads(row[4] or "{}")
    usage = meta.get("usage")
    if direction:
        return usage[f"{direction}_tokens"] if usage else meta.get(f"reserved_{direction}", row[2])
    return usage["input_tokens"] + usage["output_tokens"] if usage else row[2]


HEADER_FIELDS = (
    "x-request-id",
    "x-groq-request-id",
    "retry-after",
    "x-ratelimit-limit-requests",
    "x-ratelimit-limit-tokens",
    "x-ratelimit-remaining-requests",
    "x-ratelimit-remaining-tokens",
    "x-ratelimit-reset-requests",
    "x-ratelimit-reset-tokens",
)


def safe_id(value):
    return (
        value
        if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9._:/-]{1,120}", value)
        else None
    )


def forbidden_diagnostic(response):
    """Keep only recognized permission diagnostics, never the response body."""
    meta = {
        "response_format": (
            "json" if response.headers.get_content_type() == "application/json" else "other"
        ),
        "cloudflare_response": response.headers.get("cf-ray") is not None,
    }
    if meta["response_format"] != "json":
        return meta
    try:
        error = json.loads(response.read(8192)).get("error", {})
        code = error.get("code")
        if code in {
            "model_permission_blocked_org",
            "model_permission_blocked_project",
            "invalid_api_key",
            "country_not_supported",
            "unsupported_country_region_territory",
            "organization_restricted",
        }:
            meta["provider_error_code"] = code
        if error.get("type") == "permissions_error":
            meta["provider_error_type"] = "permissions_error"
    except ValueError, TypeError, AttributeError, OSError:
        pass
    return meta


def transport_receipt(response):
    numeric = {
        k: response.headers.get(k)
        for k in HEADER_FIELDS
        if "limit-requests" in k or "limit-tokens" in k or "remaining-" in k or k == "retry-after"
    }
    meta = {k: v for k, v in numeric.items() if v and re.fullmatch(r"[0-9]{1,10}", v)}
    meta.update(
        {
            k: v
            for k in HEADER_FIELDS
            if k not in numeric and (v := safe_id(response.headers.get(k)))
        }
    )
    return meta


class MeasuredGateway(Gateway):
    def __init__(self, account, key, checkpoint, session, phase):
        cap = CAPABILITY
        limits = Limits(
            attempts=BUDGET[f"{phase}_requests"],
            rpm=account["rpm"],
            tpm=account["tpm"],
            input_tpm=account.get("itpm", account["tpm"]),
            output_tpm=account.get("otpm", account["tpm"]),
            tokens=BUDGET["total_admission_units"],
            timeout=BUDGET["transport_timeout_seconds"],
            retries=0,
        )
        permit = Permit(
            provider=cap.provider,
            model=cap.model,
            revision=cap.revision,
            expires_utc=datetime.fromisoformat(account["expires"]),
            billing_disabled=True,
            eligibility_verified=True,
            license_reviewed=True,
            data_policy_reviewed=True,
            quota_reference="M11 checked account plan and limits",
            limits=limits,
            credential_sha256=hashlib.sha256(key.get_secret_value().encode()).hexdigest(),
        )
        super().__init__(cap, Quota(limits), mode="live", permit=permit, key=key)
        self.transport = self.send
        self.account, self.checkpoint, self.session, self.phase = (
            account,
            checkpoint,
            session,
            phase,
        )
        self.raw_receipt = {}

    def call(self, request, schema, **kwargs):
        body = wire_bytes(self.capability, request, schema)
        # Gateway admission still checks this wire. Rolling rate and attempt limits
        # belong to the shared checkpoint, which reconciles actual provider usage.
        self.quota = Quota(self.permit.limits)
        # A caller must supply a prevalidated, pinned synthetic M11 turn. Keep both
        # the original exact-wire approval and the original sensitive-data guard.
        exact = hashlib.sha256(body).hexdigest()
        self.permit = self.permit.model_copy(update={"approved_wire_hashes": frozenset({exact})})
        privacy_guard(request, body, self.permit)
        self.raw_receipt = {}
        first = len(self.events)
        try:
            return super().call(request, schema, **kwargs)
        finally:
            if self.raw_receipt:
                receipt = self.raw_receipt
                attempt = receipt.pop("attempt_id")
                event = self.events[-1] if len(self.events) > first else {}
                if "observed_model" in event:
                    event["observed_model"] = safe_id(event["observed_model"])
                # Retain usage even when the completion has no usable schema value.
                usage = event.get("usage") or receipt.get("usage")
                if usage:
                    receipt["usage"] = usage
                    receipt["actual_over_reservation"] = (
                        usage["input_tokens"] > len(body) + 128
                        or usage["output_tokens"] > request.max_output
                    )
                event.update(receipt)
                self.checkpoint.finish(attempt, event)
            elif len(self.events) > first:
                self.events[-1]["dispatched"] = False

    def send(self, url, headers, body, timeout):
        if url != URLS["groq"]:
            raise GatewayError("unexpected_provider_endpoint")
        headers = {**headers, "User-Agent": USER_AGENT}
        output = json.loads(body)["max_completion_tokens"]
        attempt = self.checkpoint.reserve(
            self.session, self.phase, len(body) + 128, output, self.account
        )
        self.raw_receipt = {
            "attempt_id": attempt,
            "dispatched": True,
            "headers": {},
            "request_id": None,
            "fingerprint": None,
            "response_model": None,
            "usage": None,
        }
        opener = build_opener(ProxyHandler({}), NoRedirect())
        stop = monotonic() + timeout
        try:
            with opener.open(Request(url, data=body, headers=headers), timeout=timeout) as response:
                self.raw_receipt["headers"] = transport_receipt(response)
                parts = bytearray()
                while monotonic() < stop:
                    chunk = response.read1(8192)
                    if not chunk:
                        break
                    parts.extend(chunk)
                    if len(parts) > 1_048_576:
                        raise GatewayError("response_too_large")
                if monotonic() >= stop:
                    raise GatewayError("timeout")
                data = json.loads(parts)
                if not isinstance(data, dict):
                    raise GatewayError("invalid_response")
                meta = data.get("x_groq")
                self.raw_receipt.update(
                    request_id=self.raw_receipt["headers"].get("x-request-id")
                    or self.raw_receipt["headers"].get("x-groq-request-id")
                    or (safe_id(meta.get("id")) if isinstance(meta, dict) else None)
                    or safe_id(data.get("id")),
                    fingerprint=safe_id(data.get("system_fingerprint")),
                    response_model=safe_id(data.get("model")),
                )
                usage = data.get("usage")
                if isinstance(usage, dict):
                    incoming, outgoing = usage.get("prompt_tokens"), usage.get("completion_tokens")
                    if type(incoming) is type(outgoing) is int and min(incoming, outgoing) >= 0:
                        self.raw_receipt["usage"] = {
                            "input_tokens": incoming,
                            "output_tokens": outgoing,
                        }
                return Reply(response.status, data)
        except HTTPError as exc:
            with exc:
                meta = self.raw_receipt["headers"] = transport_receipt(exc)
                self.raw_receipt["request_id"] = meta.get("x-request-id") or meta.get(
                    "x-groq-request-id"
                )
                if exc.code == 403:
                    self.raw_receipt["forbidden_diagnostic"] = forbidden_diagnostic(exc)
                if exc.code == 429:
                    self.raw_receipt["resume_after_unix"] = time() + max(
                        60, int(meta.get("retry-after", 0))
                    )
                return Reply(exc.code, {}, meta.get("retry-after"))
        except TimeoutError:
            raise GatewayError("timeout") from None
        except URLError as exc:
            raise GatewayError(
                "timeout" if isinstance(exc.reason, TimeoutError) else "network"
            ) from None
        except UnicodeError, ValueError:
            raise GatewayError("invalid_response") from None
