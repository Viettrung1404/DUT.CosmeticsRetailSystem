"""Read-only common tool boundary. Receipts contain only allowlisted projections."""

import hashlib
import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from threading import Lock
from time import monotonic_ns
from uuid import uuid4

from pydantic import ValidationError

from app.backend_contracts import BackendAdapter, ContractError
from app.backend_test_transport import LoopbackTestTransport
from app.multi_business.state import Binding, Dialogue


def encoded(data):
    return json.dumps(
        data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    )


def digest(data):
    return hashlib.sha256(encoded(data).encode()).hexdigest()


def pricing_inputs(selection):
    items = sorted(selection.payload()["items"], key=lambda row: row["variantId"])
    return {"items": items, "coupon": selection.coupon, "usePoints": 0}


@dataclass(frozen=True)
class Observation:
    observation_id: str
    tool: str
    goal: str
    revision: int
    observed_at: str
    source_revision: str | None
    payload_hash: str | None
    status: str
    reason: str | None
    http_status: int | None
    requested_json: str
    projection_json: str
    # One entry per HTTP dispatch, including earlier steps of a failed composite read.
    receipts: tuple[tuple[str, str, int | None, str | None], ...]
    latency_ns: int
    retry_of: str | None

    @property
    def data(self):
        return json.loads(self.projection_json)


@dataclass
class RunLedger:
    max_calls: int = 100
    max_attempts: int = 200
    logical_calls: int = 0
    adapter_attempts: int = 0
    physical_http: int = 0
    model_calls: int = 0
    tokens_in_reserved: int = 0
    tokens_out_reserved: int = 0
    tokens_in_reported: int = 0
    tokens_out_reported: int = 0
    usage_reports: int = 0
    retries: int = 0
    latency_ns: int = 0
    _lock: Lock = field(default_factory=Lock, repr=False)

    def admit(self, retry):
        with self._lock:
            if self.logical_calls >= self.max_calls:
                raise ContractError("logical_budget_exhausted")
            self.logical_calls += 1
            self.retries += int(retry)

    def attempt(self):
        with self._lock:
            if self.adapter_attempts >= self.max_attempts:
                raise ContractError("adapter_budget_exhausted")
            self.adapter_attempts += 1

    def http_attempt(self):
        with self._lock:
            self.physical_http += 1

    def model_attempt(self, incoming, outgoing, retry):
        # Gateway takes its quota before this callback, including every retry.
        with self._lock:
            self.model_calls += 1
            self.retries += int(retry)
            self.tokens_in_reserved += incoming
            self.tokens_out_reserved += outgoing

    def model_usage(self, usage, *_):
        with self._lock:
            self.tokens_in_reported += usage.input_tokens
            self.tokens_out_reported += usage.output_tokens
            self.usage_reports += 1

    def elapsed(self, start):
        with self._lock:
            self.latency_ns += monotonic_ns() - start

    def call_model(self, gateway, request, schema):
        if gateway.mode == "live":
            raise ValueError("M02 has zero live model quota")
        start = monotonic_ns()
        try:
            return gateway.call(
                request, schema, before_attempt=self.model_attempt, usage_observer=self.model_usage
            )
        finally:
            self.elapsed(start)


class BusinessTools:
    def __init__(
        self,
        adapter: BackendAdapter,
        dialogue: Dialogue,
        *,
        physical: bool,
        allowed=frozenset(
            {
                "search",
                "detail",
                "store",
                "availability",
                "preview",
                "coupon",
                "tracking",
                "eligibility",
            }
        ),
        ledger=None,
    ):
        self.adapter, self.dialogue = adapter, dialogue
        if physical != isinstance(adapter.transport, LoopbackTestTransport):
            raise ValueError("physical mode requires the metered loopback test transport")
        self.physical, self.allowed = physical, frozenset(allowed)
        self.ledger = ledger if ledger is not None else RunLedger()
        self.observations: dict[str, Observation] = {}

    def read(
        self,
        goal,
        op,
        *,
        binding=None,
        query=None,
        slug=None,
        limit=4,
        retry_of=None,
        expected_revision=None,
    ):
        g = self.dialogue.goal(goal)
        if expected_revision is not None and g.revision != expected_revision:
            raise ValueError("goal changed during execution")
        b = binding or g.selected
        requested = {
            "product_id": str(b.product) if b.product else None,
            "variant_id": str(b.variant) if b.variant else None,
            "store_id": str(b.store) if b.store else None,
            "order_id": str(b.order) if b.order else None,
            "line_id": str(b.line) if b.line else None,
            "selection": pricing_inputs(b.basket) if b.basket else None,
            "query": query,
            "slug": slug,
            "limit": limit if op == "search" else None,
        }
        fields = {
            "search": ("query", "limit"),
            "detail": ("product_id", "variant_id", "slug"),
            "store": ("store_id",),
            "availability": ("product_id", "variant_id", "store_id"),
            "tracking": ("order_id",),
            "eligibility": ("order_id", "line_id"),
            "preview": ("store_id", "selection"),
            "coupon": ("selection",),
        }
        requested = {k: requested[k] for k in fields.get(op, ()) if requested[k] is not None}
        if "selection" in requested:
            requested["selection_ref"] = digest(requested["selection"])
        requested = encoded(requested)
        if retry_of is not None:
            prior = self.observations.get(retry_of)
            if not prior or (prior.goal, prior.revision, prior.tool, prior.requested_json) != (
                goal,
                g.revision,
                op,
                requested,
            ):
                raise ValueError("retry scope mismatch")
        receipts = []
        # Raw response is transient. Persist its digest and the verified projection only.
        wires = []

        def measured(method, path, **kwargs):
            self.ledger.attempt()
            if self.physical:
                kwargs["on_http_attempt"] = self.ledger.http_attempt
            receipts.append((method, path, None, None))
            reply = self.adapter.transport(method, path, **kwargs)
            receipts[-1] = (method, path, reply.status, digest(reply.body))
            if reply.status == 200 and isinstance(reply.body, dict):
                wires.append(reply.body.get("data"))
            return reply

        start = monotonic_ns()
        status, reason, code, data, version = "ok", None, None, {}, None
        try:
            self.ledger.admit(retry_of is not None)
            if op not in self.allowed:
                raise ContractError("tool_not_enabled", 422)
            principal = self.adapter.principal
            if op in {"tracking", "eligibility"}:
                if (
                    principal.kind != "customer"
                    or not b.order
                    or b.order not in self.dialogue.orders
                ):
                    raise ContractError("order_scope_denied", 403)
                principal = principal.model_copy(update={"selected_order": b.order})
            api = BackendAdapter(measured, principal, timeout=self.adapter.timeout)
            data, version, reason = self._project(api, op, b, query, limit, slug, wires)
            status = "unknown" if reason else "ok"
            code = receipts[-1][2] if receipts else None
        except ContractError as exc:
            status, reason, code = "error", exc.code, exc.status
        except ValueError, TypeError, ValidationError:
            status, reason = "error", "invalid_tool_input_or_response"
        finally:
            self.ledger.elapsed(start)
        obs = Observation(
            str(uuid4()),
            op,
            goal,
            g.revision,
            datetime.now(UTC).isoformat(),
            version,
            digest(data) if data else None,
            status,
            reason,
            code,
            requested,
            encoded(data),
            tuple(receipts),
            monotonic_ns() - start,
            retry_of,
        )
        self.observations[obs.observation_id] = obs
        return obs

    @staticmethod
    def _project(api, op, b: Binding, query, limit, slug, wires):
        if op == "search":
            if not isinstance(query, str):
                raise ValueError("missing query")
            hits = api.search(query, limit)
            if len(hits) > limit or len({h.product_id for h in hits}) != len(hits):
                raise ContractError("invalid_candidate_set")
            return (
                {
                    "candidates": [h.model_dump(mode="json") for h in hits],
                    "scope": {"query": query, "limit": limit, "complete_catalog": False},
                },
                None,
                None,
            )
        if op == "detail":
            if not isinstance(slug, str):
                raise ValueError("missing slug")
            row = api.detail(b.product, slug)
            if b.variant and not any(
                v.variant_id == b.variant and (not b.sku or v.sku == b.sku) for v in row.variants
            ):
                raise ContractError("variant_mismatch")
            return row.model_dump(mode="json"), None, None
        if op == "store":
            row = api.store(b.store)
            return {"store_id": str(row.store_id), "name": row.name}, None, None
        if op == "availability":
            row = api.availability(b.product, b.variant, b.store)
            # The availability row echoes store ID only. Product and variant are URL/query scope.
            data = {"directory_store_id": str(wires[0]["id"])}
            for source in wires[-1]:
                if str(source["id"]).lower() == str(b.store):
                    data.update(store_id=str(row.store_id), available=row.available)
            return data, None, None if row.evidence == "reported" else row.evidence
        if op in {"preview", "coupon"}:
            if not b.basket:
                raise ValueError("missing selection")
            if op == "preview":
                row = api.preview(b.basket)
                wire = wires[-1]
                return (
                    {
                        "store_id": str(row.store_id),
                        "items": [
                            {"variant_id": str(i["variantId"]), "quantity": i["quantity"]}
                            for i in wire["items"]
                        ],
                        "coupon_id": wire["couponId"],
                        "amount": row.amount,
                        "calculated_at": row.calculated_at,
                    },
                    row.version,
                    None,
                )
            row = api.coupon(b.basket)
            data = {"valid": row.valid, "reason": row.reason}
            if row.valid:
                wire = wires[-1]
                data.update(
                    coupon_id=wire["couponId"],
                    items=[
                        {"variant_id": i["variantId"], "quantity": i["quantity"]}
                        for i in wire["items"]
                    ],
                )
            return data, None, None if row.valid else row.reason
        if op == "tracking":
            return api.tracking().model_dump(mode="json"), None, None
        if op == "eligibility":
            row = api.return_eligibility()
            if len({i.order_item_id for i in row.items}) != len(row.items):
                raise ContractError("duplicate_order_line")
            data = row.model_dump(mode="json")
            if b.line and not any(i.order_item_id == b.line for i in row.items):
                return data, None, "line_not_returned"
            return data, None, None
        raise ContractError("unsupported_tool", 422)
