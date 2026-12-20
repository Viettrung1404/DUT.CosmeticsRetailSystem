"""M12 Groq transport and persistent admission ledger; M11 remains read-only."""

import hashlib
import json
import re
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic, sleep, time
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

from app.llm_gateway import SENSITIVE, URLS, NoRedirect
from research.multi_business.m11.provider import account_settings, safe_id, transport_receipt

ROOT = Path(__file__).resolve().parents[4]
DOCS = ROOT / "docs/ai-agent-multi-business"
CHECKPOINT = ROOT / "ai-service/.runs/m12-development.sqlite"
MODEL = "openai/gpt-oss-20b"
CAP = 80
USER_AGENT = "GlowUp-M11-Development/2.0"
M11_TRACE = DOCS / "evidence/m11-real-status.json"
ERROR_NAMES = {
    "json_validate_failed",
    "invalid_request_error",
    "invalid_api_key",
    "model_permission_blocked_org",
    "model_permission_blocked_project",
    "rate_limit_exceeded",
    "context_length_exceeded",
    "invalid_value",
}
ERROR_PARAMETERS = {
    "response_format",
    "reasoning_effort",
    "messages",
    "model",
    "max_completion_tokens",
}


class Stop(Exception):
    """Safe code plus a bounded recovery classification."""

    def __init__(self, code, *, recoverable=False):
        super().__init__(code)
        self.recoverable = recoverable


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def liability(row):
    if usage := row.get("usage"):
        return usage["input_tokens"] + usage["output_tokens"]
    return row["reserved_input"] + row["reserved_output"]


def m11_observed():
    return json.loads(M11_TRACE.read_text("utf8"))["attempts"]


def verified_account(path):
    account, key = account_settings(path, ROOT / "ai-service/.env")
    # The attestation is for the same project and predates the archived M11 run.
    evidence = json.loads(path.read_text("utf-8-sig"))
    marked = datetime.fromisoformat(evidence["observed_utc"]).timestamp()
    recent = [r for r in m11_observed() if r["started_unix_s"] >= marked]
    account["requests"] = min(CAP, evidence["rpd_remaining"] - len(recent))
    account["daily_units"] -= sum(liability(r) for r in recent)
    return account, key


class Journal:
    def __init__(self, path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.open() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY, started REAL NOT NULL,
                    reserved_input INTEGER NOT NULL, reserved_output INTEGER NOT NULL,
                    scenario TEXT NOT NULL, stage TEXT NOT NULL, outcome TEXT);
                CREATE TABLE IF NOT EXISTS cases(id TEXT PRIMARY KEY, outcome TEXT NOT NULL);
            """)

    @contextmanager
    def open(self):
        db = sqlite3.connect(self.path, timeout=5)
        try:
            with db:
                yield db
        finally:
            db.close()

    @staticmethod
    def read_attempts(db):
        return [
            {
                "id": ident,
                "started": started,
                "reserved_input": incoming,
                "reserved_output": outgoing,
                "scenario": case,
                "stage": stage,
                "state": "terminal" if result else "pending",
                **json.loads(result or "{}"),
            }
            for ident, started, incoming, outgoing, case, stage, result in db.execute(
                "SELECT * FROM attempts ORDER BY id"
            )
        ]

    def snapshot(self):
        with self.open() as db:
            return {
                "attempts": self.read_attempts(db),
                "cases": {
                    k: json.loads(v)
                    for k, v in db.execute("SELECT id,outcome FROM cases ORDER BY id")
                },
            }

    def case(self, ident, row):
        with self.open() as db:
            db.execute("INSERT INTO cases VALUES (?,?)", (ident, encode(row).decode()))

    def reserve(self, case, stage, incoming, outgoing, account):
        now = time()
        with self.open() as db:
            db.execute("BEGIN IMMEDIATE")
            rows = self.read_attempts(db)
            if any(r["state"] == "pending" for r in rows):
                raise Stop("uncertain_request")
            if len(rows) >= account["requests"]:
                raise Stop("request_cap")
            if sum(liability(r) for r in rows) + incoming + outgoing > account["daily_units"]:
                raise Stop("daily_token_cap")
            active = [r for r in rows if now - r["started"] < 60.1]
            input_used = sum(
                (r.get("usage") or {"input_tokens": r["reserved_input"]})["input_tokens"]
                for r in active
            )
            output_used = sum(
                (r.get("usage") or {"output_tokens": r["reserved_output"]})["output_tokens"]
                for r in active
            )
            if (
                incoming > account["itpm"]
                or outgoing > account["otpm"]
                or incoming + outgoing > account["tpm"]
            ):
                raise Stop("single_request_token_cap")
            if (
                len(active) >= account["rpm"]
                or input_used + incoming > account["itpm"]
                or output_used + outgoing > account["otpm"]
                or input_used + output_used + incoming + outgoing > account["tpm"]
            ):
                return None, max(0.1, active[0]["started"] + 60.2 - now)
            if rows:
                last = rows[-1]
                provider = last.get("headers", {})
                if provider.get("x-ratelimit-remaining-requests") == "0":
                    raise Stop("provider_daily_requests")
                if (remaining := provider.get("x-ratelimit-remaining-tokens")) and (
                    int(remaining) < incoming + outgoing
                    and now
                    < last["started"] + reset_seconds(provider.get("x-ratelimit-reset-tokens"))
                ):
                    return None, last["started"] + reset_seconds(
                        provider.get("x-ratelimit-reset-tokens")
                    ) - now
                if last.get("http") == 429 and now < last["started"] + 60:
                    return None, last["started"] + 60.1 - now
            ident = db.execute(
                "INSERT INTO attempts(started,reserved_input,reserved_output,scenario,stage) VALUES(?,?,?,?,?)",
                (now, incoming, outgoing, case, stage),
            ).lastrowid
            return ident, 0

    def finish(self, ident, result):
        with self.open() as db:
            db.execute(
                "UPDATE attempts SET outcome=? WHERE id=? AND outcome IS NULL",
                (encode(result).decode(), ident),
            )


def reset_seconds(value):
    match = re.fullmatch(r"(?:(\d+)m)?(\d+(?:\.\d+)?)s", value or "")
    if not match:
        return 60
    return min(60, max(0.1, int(match[1] or 0) * 60 + float(match[2])))


def error_details(data):
    error = data.get("error", {}) if isinstance(data, dict) else {}
    if not isinstance(error, dict):
        return {}
    out = {}
    for name, allowed in (
        ("code", ERROR_NAMES),
        ("type", ERROR_NAMES),
        ("param", ERROR_PARAMETERS),
    ):
        value = error.get(name)
        if isinstance(value, str) and value in allowed:
            out[name] = value
    if "failed_generation" in error:
        out["failed_generation_present"] = True
    return out


def response_metadata(data):
    out = {
        "request_id": None,
        "fingerprint": None,
        "model": None,
        "finish_reason": None,
        "usage": None,
    }
    if not isinstance(data, dict):
        return out
    out.update(
        request_id=safe_id(data.get("id")),
        fingerprint=safe_id(data.get("system_fingerprint")),
        model=safe_id(data.get("model")),
    )
    choices = data.get("choices")
    if choices and isinstance(choices, list) and isinstance(choices[0], dict):
        out["finish_reason"] = safe_id(choices[0].get("finish_reason"))
    u = data.get("usage")
    if isinstance(u, dict):
        inp, outp = u.get("prompt_tokens"), u.get("completion_tokens")
        if type(inp) is type(outp) is int and min(inp, outp) >= 0:
            out["usage"] = {"input_tokens": inp, "output_tokens": outp}
        detail = u.get("completion_tokens_details")
        if isinstance(detail, dict) and type(detail.get("reasoning_tokens")) is int:
            out["reasoning_tokens"] = detail["reasoning_tokens"]
    return out


class Transport:
    def __init__(self, journal, account, key):
        self.journal, self.account, self.key = journal, account, key

    def call(self, request, *, case, stage, deadline):
        # Production/customer messages are excluded by caller and again filtered here.
        if any(SENSITIVE.search(row["content"]) for row in request["messages"]):
            raise Stop("private_input")
        if request["model"] != MODEL:
            raise Stop("unadmitted_model")
        raw = encode(request)
        if len(raw) > 5800:
            raise Stop("wire_size_cap")
        # Bytes upper-bound textual subword tokens; allow an envelope margin.
        incoming, outgoing = len(raw) + 128, request["max_completion_tokens"]
        while True:
            if datetime.fromisoformat(self.account["expires"]) <= datetime.now(UTC):
                raise Stop("account_evidence_expired")
            if monotonic() + 1 >= deadline:
                raise Stop("minute_window_deadline")
            ident, wait = self.journal.reserve(case, stage, incoming, outgoing, self.account)
            if ident is not None:
                break
            sleep(min(wait, 10, max(0.01, deadline - monotonic())))
        start = monotonic()
        record = {"wire_sha256": hashlib.sha256(raw).hexdigest(), "usage": None}
        try:
            http = build_opener(ProxyHandler({}), NoRedirect())
            headers = {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + self.key.get_secret_value(),
                "User-Agent": USER_AGENT,
            }
            req = Request(URLS["groq"], data=raw, headers=headers)
            with http.open(req, timeout=min(12, max(0.1, deadline - monotonic()))) as resp:
                record["http"] = resp.status
                record["headers"] = transport_receipt(resp)
                data = json.loads(resp.read(256_000))
            record.update(response_metadata(data))
            record["request_id"] = record["headers"].get("x-request-id") or record["request_id"]
            if record["finish_reason"] != "stop":
                raise Stop(
                    "finish_" + str(record["finish_reason"]),
                    recoverable=record["finish_reason"] == "length",
                )
            part = data["choices"][0]["message"]
            if part.get("refusal"):
                raise Stop("provider_refusal")
            return part["content"]
        except HTTPError as exc:
            with exc:
                record["http"] = exc.code
                record["headers"] = transport_receipt(exc)
                record["request_id"] = record["headers"].get("x-request-id")
                try:
                    record["provider_error"] = error_details(json.loads(exc.read(8192)))
                except OSError, ValueError:
                    record["provider_error"] = {}
            details = record["provider_error"]
            code = details.get("code") or f"http_{exc.code}"
            record["error"] = code
            raise Stop(code, recoverable=code == "json_validate_failed") from None
        except URLError, TimeoutError, OSError:
            record["error"] = "transport_unavailable"
            raise Stop("transport_unavailable") from None
        except ValueError, KeyError, IndexError, TypeError:
            record["error"] = "invalid_provider_envelope"
            raise Stop("invalid_provider_envelope", recoverable=True) from None
        except Stop as exc:
            record["error"] = str(exc)
            raise
        finally:
            record["latency_ms"] = (monotonic() - start) * 1000
            self.journal.finish(ident, record)
