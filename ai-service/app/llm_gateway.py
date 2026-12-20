"""Research-only provider adapters with an explicit live dispatch boundary."""

import hashlib
import json
import re
from collections import deque
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from threading import Lock
from time import monotonic, sleep
from typing import Literal
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from pydantic import Field, SecretStr, ValidationError

from app.models import Count, Model, Qty
from app.slot_wire import SlotWire

Provider = Literal["groq", "gemini", "ollama"]
URLS = {
    "groq": "https://api.groq.com/openai/v1/chat/completions",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/models/",
    "ollama": "http://127.0.0.1:11434/api/chat",
}


class GatewayError(Exception):
    """Safe code for experiment traces. No upstream body or prompt is exposed."""


class Capability(Model):
    provider: Provider
    model: str = Field(pattern=r"^[a-zA-Z0-9._:/-]+$", max_length=120)
    revision: str
    structured: Literal["schema", "json"]
    slot_contract: Literal["legacy", "slot-wire-v3"] = Field(
        default="legacy", exclude_if=lambda value: value == "legacy"
    )
    slot_reasoning_effort: Literal["low", "medium", "high"] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    slot_prompt_revision: Literal[
        "legacy",
        "grounded",
        "grounded-collections",
        "catalog-roles",
        "catalog-descriptions",
        "catalog-budget-slots",
        "catalog-role-store",
        "catalog-named-sku",
        "catalog-sku-router",
    ] = Field(default="legacy", exclude_if=lambda value: value == "legacy")
    baseline_action_hint: bool = Field(default=False, exclude_if=lambda value: not value)
    tool_protocol: Literal["json-action", "none"] = "json-action"
    context_limit: Qty
    output_limit: Qty


class Limits(Model):
    attempts: Qty
    rpm: Qty
    tpm: Qty
    input_tpm: Qty
    output_tpm: Qty
    tokens: Qty
    timeout: float = Field(gt=0, le=60)
    retries: int = Field(ge=0, le=2)
    retry_wait_limit: float = Field(default=2, ge=0, le=10)


class Permit(Model):
    provider: Provider
    model: str
    revision: str
    expires_utc: datetime
    billing_disabled: Literal[True]
    eligibility_verified: Literal[True]
    license_reviewed: Literal[True]
    data_policy_reviewed: Literal[True]
    quota_reference: str = Field(min_length=1)
    limits: Limits
    approved_wire_hashes: frozenset[str] = frozenset()
    credential_sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


class TurnRequest(Model):
    task: str
    system: str
    input: str
    max_output: Qty
    data_class: Literal["synthetic_public", "unreviewed"] = "unreviewed"


class Usage(Model):
    input_tokens: Count
    output_tokens: Count


class TurnResponse(Model):
    value: dict
    usage: Usage | None
    model: str
    observed_model: str | None = None


@dataclass(frozen=True)
class Reply:
    code: int
    data: dict
    retry_after: str | None = None


def fingerprint(request: TurnRequest) -> str:
    return hashlib.sha256(request.model_dump_json().encode()).hexdigest()


SENSITIVE = re.compile(
    r"\[sđt giả\]|\[giả\]|\b(?:số điện thoại|địa chỉ|thuốc|password|api[_ -]?key|bearer)\b"
    r"|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)\+?\d(?:[ .()-]*\d){8,}",
    re.IGNORECASE,
)


def privacy_guard(request: TurnRequest, body: bytes, permit: Permit):
    # Approve the complete payload, not only the customer utterance. A regex is a second check.
    if (
        request.data_class != "synthetic_public"
        or hashlib.sha256(body).hexdigest() not in permit.approved_wire_hashes
        or SENSITIVE.search(request.system + "\n" + request.input)
    ):
        raise GatewayError("privacy_blocked")


class Quota:
    """Single-process pilot accounting. Unknown usage remains reserved for the run."""

    def __init__(self, limits: Limits):
        self.limits = limits
        self.lock = Lock()
        self.window = deque()
        self.attempts = self.reserved = 0
        self.overrun = False

    def take(self, incoming, outgoing):
        with self.lock:
            now = monotonic()
            while self.window and now - self.window[0][0] >= 60:
                self.window.popleft()
            inputs = incoming + sum(i for _, i, _ in self.window)
            outputs = outgoing + sum(o for _, _, o in self.window)
            lim = self.limits
            if (
                self.overrun
                or self.attempts >= lim.attempts
                or len(self.window) >= lim.rpm
                or inputs + outputs > lim.tpm
                or inputs > lim.input_tpm
                or outputs > lim.output_tpm
                or self.reserved + incoming + outgoing > lim.tokens
            ):
                raise GatewayError("quota_blocked")
            self.attempts += 1
            self.reserved += incoming + outgoing
            self.window.append((now, incoming, outgoing))

    def reconcile(self, usage, incoming, outgoing):
        if usage and (usage.input_tokens > incoming or usage.output_tokens > outgoing):
            with self.lock:
                self.overrun = True


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def http(url, headers, body, timeout):
    opener = build_opener(ProxyHandler({}), NoRedirect())
    headers = {"User-Agent": "GlowUp-LLM-Capability-Probe/1.0", **headers}
    stop = monotonic() + timeout
    try:
        with opener.open(Request(url, data=body, headers=headers), timeout=timeout) as response:
            chunks = bytearray()
            while True:
                if monotonic() >= stop:
                    raise GatewayError("timeout")
                chunk = response.read1(8192)
                if monotonic() >= stop:
                    raise GatewayError("timeout")
                if not chunk:
                    break
                chunks.extend(chunk)
                if len(chunks) > 1_048_576:
                    raise GatewayError("response_too_large")
            return Reply(response.status, json.loads(chunks))
    except HTTPError as exc:
        with exc:
            return Reply(exc.code, {}, exc.headers.get("Retry-After"))
    except TimeoutError:
        raise GatewayError("timeout") from None
    except URLError as exc:
        raise GatewayError(
            "timeout" if isinstance(exc.reason, TimeoutError) else "network"
        ) from None
    except UnicodeError, ValueError:
        raise GatewayError("invalid_response") from None


def retry_after(value):
    if value is None:
        return None
    try:
        if value.isdecimal():
            return float(value)
        return max(0, (parsedate_to_datetime(value) - datetime.now(UTC)).total_seconds())
    except TypeError, ValueError, OverflowError:
        return None


def wire(cap, request, schema):
    strict_slots = issubclass(schema, SlotWire)
    if strict_slots and (cap.provider != "groq" or cap.structured != "schema"):
        raise GatewayError("unsupported_strict_slots")
    schema = schema.model_json_schema()
    messages = [
        {"role": "system", "content": request.system},
        {"role": "user", "content": request.input},
    ]
    if cap.provider == "gemini":
        return {
            "systemInstruction": {"parts": [{"text": request.system}]},
            "contents": [{"role": "user", "parts": [{"text": request.input}]}],
            "generationConfig": {
                "temperature": 0,
                "maxOutputTokens": request.max_output,
                "responseMimeType": "application/json",
                **({"responseJsonSchema": schema} if cap.structured == "schema" else {}),
            },
        }
    if cap.provider == "ollama":
        return {
            "model": cap.model,
            "messages": messages,
            "stream": False,
            "format": schema if cap.structured == "schema" else "json",
            "options": {
                "temperature": 0,
                "num_predict": request.max_output,
                "num_ctx": cap.context_limit,
            },
        }
    fmt = {"type": "json_object"}
    if cap.structured == "schema":
        fmt = {
            "type": "json_schema",
            "json_schema": {"name": "glowup_output", "strict": strict_slots, "schema": schema},
        }
    result = {
        "model": cap.model,
        "messages": messages,
        "temperature": 0,
        "max_completion_tokens": request.max_output,
        "response_format": fmt,
    }
    if cap.slot_reasoning_effort and (strict_slots or request.task in {"B1", "B2"}):
        result["reasoning_effort"] = cap.slot_reasoning_effort
    return result


def wire_bytes(cap, request, schema):
    payload = wire(cap, request, schema)
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    if cap.structured == "json":
        # JSON-only adapters need the same schema instructions as constrained decoding.
        extra = "\nJSON schema: " + json.dumps(schema.model_json_schema(), ensure_ascii=False)
        if cap.provider == "gemini":
            payload["systemInstruction"]["parts"][0]["text"] += extra
        else:
            payload["messages"][0]["content"] += extra
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    return body


def wire_hash(cap, request, schema):
    return hashlib.sha256(wire_bytes(cap, request, schema)).hexdigest()


def unpack(provider, data):
    usage = None
    if provider == "gemini":
        candidate = data["candidates"][0]
        if candidate.get("finishReason") not in (None, "STOP"):
            raise GatewayError("incomplete_output")
        raw = "".join(
            p["text"] for p in candidate["content"]["parts"] if "text" in p and not p.get("thought")
        )
        if u := data.get("usageMetadata"):
            incoming = u.get("promptTokenCount", 0)
            usage = Usage(
                input_tokens=incoming,
                output_tokens=max(
                    0,
                    u.get("totalTokenCount", incoming) - incoming,
                    u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0),
                ),
            )
    elif provider == "groq":
        choice = data["choices"][0]
        if choice.get("finish_reason") not in (None, "stop"):
            raise GatewayError("incomplete_output")
        raw = choice["message"]["content"]
        if u := data.get("usage"):
            usage = Usage(input_tokens=u["prompt_tokens"], output_tokens=u["completion_tokens"])
    else:
        if data.get("done_reason") not in (None, "stop"):
            raise GatewayError("incomplete_output")
        raw = data["message"]["content"]
        if "prompt_eval_count" in data and "eval_count" in data:
            usage = Usage(input_tokens=data["prompt_eval_count"], output_tokens=data["eval_count"])
    return raw, usage


class Gateway:
    def __init__(
        self,
        capability: Capability,
        quota: Quota,
        *,
        mode: Literal["mock", "replay", "live"],
        transport=None,
        permit: Permit | None = None,
        key: SecretStr | None = None,
    ):
        if mode not in ("mock", "replay", "live") or (mode == "live" and transport is not None):
            raise ValueError("invalid transport mode")
        if mode != "live" and transport is None:
            raise ValueError("offline transport required")
        self.capability, self.quota, self.mode = capability, quota, mode
        self.permit, self.key = permit, key
        self.transport = transport if mode != "live" else http
        self.events = []

    def call(
        self,
        request: TurnRequest,
        schema: type[Model],
        *,
        max_attempts=None,
        before_attempt=None,
        usage_observer=None,
        remaining_seconds=None,
    ) -> TurnResponse:
        c, permit = self.capability, self.permit
        if request.max_output > c.output_limit:
            raise GatewayError("output_cap")
        if self.mode == "live" and (
            not permit
            or permit.expires_utc.tzinfo is None
            or permit.expires_utc <= datetime.now(UTC)
            or (permit.provider, permit.model, permit.revision) != (c.provider, c.model, c.revision)
            or permit.limits != self.quota.limits
            or (
                c.provider != "ollama"
                and (
                    not self.key
                    or not self.key.get_secret_value().strip()
                    or hashlib.sha256(self.key.get_secret_value().encode()).hexdigest()
                    != permit.credential_sha256
                )
            )
            or (c.provider == "ollama" and c.model not in {"qwen2.5:7b", "qwen2.5:1.5b"})
        ):
            raise GatewayError("live_preconditions")
        body = wire_bytes(c, request, schema)
        # Run the same guard in offline cloud boundary tests when a permit is supplied.
        if c.provider != "ollama" and (self.mode == "live" or permit):
            privacy_guard(request, body, permit)
        incoming = len(body) + 128
        if incoming + request.max_output > c.context_limit:
            raise GatewayError("context_cap")
        url = URLS[c.provider]
        headers = {"Content-Type": "application/json"}
        if c.provider == "gemini":
            if not re.fullmatch(r"[A-Za-z0-9._-]+", c.model):
                raise GatewayError("invalid_model")
            url += c.model + ":generateContent"
        if self.mode == "live" and c.provider != "ollama":
            secret = self.key.get_secret_value()
            if c.provider == "gemini":
                headers["x-goog-api-key"] = secret
            else:
                headers["Authorization"] = "Bearer " + secret
        lim = self.quota.limits
        tries = min(lim.retries + 1, max_attempts) if max_attempts is not None else lim.retries + 1
        deadline = monotonic() + lim.timeout
        for attempt in range(tries):
            if self.mode == "live" and permit.expires_utc <= datetime.now(UTC):
                raise GatewayError("live_preconditions")
            left = deadline - monotonic()
            if remaining_seconds:
                left = min(left, remaining_seconds())
            if left <= 0:
                raise GatewayError("timeout")
            self.quota.take(incoming, request.max_output)
            if before_attempt:
                before_attempt(incoming, request.max_output, attempt > 0)
            started = monotonic()
            event = {
                "task": request.task,
                "attempt": attempt + 1,
                "mode": self.mode,
                "prompt_hash": fingerprint(request),
                "reserved_input": incoming,
                "reserved_output": request.max_output,
            }
            self.events.append(event)
            wait = None
            try:
                reply = self.transport(url, headers, body, left)
                event["http_status"] = reply.code
                if reply.code != 200:
                    wait = retry_after(reply.retry_after)
                    if reply.code == 429 and reply.retry_after is None:
                        # A 429 without a trustworthy reset must not create a retry storm.
                        wait = None
                    raise GatewayError(f"http_{reply.code}")
                if monotonic() >= deadline:
                    raise GatewayError("timeout")
                raw, usage = unpack(c.provider, reply.data)
                self.quota.reconcile(usage, incoming, request.max_output)
                if usage_observer and usage is not None:
                    usage_observer(usage, incoming, request.max_output)
                event["usage"] = usage.model_dump() if usage else None
                value = schema.model_validate_json(raw)
                event["valid"] = True
                observed_model = reply.data.get(
                    "modelVersion" if c.provider == "gemini" else "model"
                )
                event["observed_model"] = observed_model
                return TurnResponse(
                    value=value.model_dump(mode="json"),
                    usage=usage,
                    model=c.model,
                    observed_model=observed_model,
                )
            except ValidationError, KeyError, IndexError, TypeError, AttributeError:
                event["error"] = "invalid_structure"
                raise GatewayError("invalid_structure") from None
            except GatewayError as exc:
                code = str(exc)
                event["error"] = code
                delay = (
                    wait
                    if code == "http_429"
                    else (wait if wait is not None else 0.05 * (attempt + 1))
                )
                if (
                    code
                    not in {"http_429", "http_502", "http_503", "http_504", "timeout", "network"}
                    or attempt + 1 == tries
                    or delay is None
                    or delay > lim.retry_wait_limit
                    or monotonic() + delay >= deadline
                ):
                    raise
            finally:
                event["latency_ms"] = (monotonic() - started) * 1000
            sleep(delay)
        raise GatewayError("attempt_cap")
