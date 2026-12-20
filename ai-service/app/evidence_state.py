"""Observation-only state and verification action registry shared by B0 and Phase 4."""

from collections import Counter
from copy import deepcopy
from dataclasses import dataclass, replace
from typing import Literal, Protocol

from pydantic import TypeAdapter

from app.execution_contract import adapter_cost, basket_hash, identity, tool_denial
from app.models import (
    Basket,
    BudgetConstraint,
    HardConstraint,
    JsonValue,
    SoftConstraint,
    Stage,
    Tool,
    ToolObservation,
    Truth,
    VerificationAction,
)

Key = tuple[Tool, str]
SAT, BAD, UNKNOWN = "SATISFIED", "VIOLATED", "UNKNOWN"
CHECKS = ("preview", "detail", "ingredients")
STATE_VERSION = "4a-state-v1"


@dataclass(frozen=True)
class Scope:
    principal: str
    store: str
    sku: str | None = None
    quantity: int | None = None
    basket_hash: str | None = None
    market: str | None = None
    edition: str | None = None


@dataclass(frozen=True)
class Reading:
    scope: Scope
    data: dict[str, JsonValue]
    stage: Stage
    code: int
    reliability: Literal["scoped_label", "adapter", "unconfirmed"]
    completeness: str
    observed_at: int
    expires_at: int | None
    version: str | None
    recorded_at: int
    invalidated: bool = False

    def usable(self, tick):
        return (
            not self.invalidated
            and self.code == 200
            and self.reliability != "unconfirmed"
            and self.observed_at <= tick
            and (self.expires_at is None or tick <= self.expires_at)
            and self.completeness != "conflict"
        )


@dataclass(frozen=True)
class Capacity:
    logical: int
    attempts: int
    reserved_logical: int
    reserved_attempts: int
    deadline_open: bool = True
    reserved_for: str | None = None
    final_pending: frozenset[Key] = frozenset()

    def permits(self, logical, attempts):
        return (
            self.deadline_open
            and logical + self.reserved_logical <= self.logical
            and attempts + self.reserved_attempts <= self.attempts
        )


@dataclass(frozen=True)
class Candidate:
    basket: Basket
    predicates: tuple[tuple[str, Truth], ...]
    preference: tuple[int, int, int]

    @property
    def available(self):
        return all(value != BAD for _, value in self.predicates)

    @property
    def ready(self):
        # Stock and quote are refreshed in the final gate regardless of optional reads.
        return self.available and all(
            value == SAT
            for key, value in self.predicates
            if not key.startswith("stock:") and key != "budget"
        )


@dataclass(frozen=True)
class ObservationState:
    hard: HardConstraint
    soft: SoftConstraint
    budget: BudgetConstraint | None
    candidates: tuple[Candidate, ...]
    readings: tuple[tuple[Key, Reading], ...]
    performed: tuple[Key, ...]
    unperformed: tuple[Key, ...]
    invalidations: tuple[Key, ...]
    capacity: Capacity
    repairs_left: int
    tick: int
    allowed: tuple[Tool, ...]
    stage: Stage
    principal: str
    store: str


_STATE_ADAPTER = TypeAdapter(ObservationState)


def observation_hash(state: ObservationState) -> str:
    payload = _STATE_ADAPTER.dump_python(state, mode="json")
    payload["capacity"]["final_pending"].sort()
    return identity(payload)


@dataclass(frozen=True)
class Check:
    id: Key
    operation: Tool
    scope: Scope
    basket: Basket | None
    requires: tuple[Key, ...]
    affected: tuple[str, ...]
    candidates: tuple[str, ...]
    attempts: int
    mandatory: bool
    eligible: bool
    reason: str | None


class ActionSelector(Protocol):
    def __call__(self, state: ObservationState, options: tuple[Check, ...]) -> Check | None: ...


def final_reads(basket, include_ingredients=False):
    required = {("stock", i.sku) for i in basket.items} | {("preview", "")}
    if include_ingredients:
        required.update(("ingredients", i.sku) for i in basket.items)
    return required


def scope_for(tool, target, basket, principal, store, data):
    label_scope = data.get("scope", {}) if tool == "ingredients" else {}
    variant = data.get("variant", {}) if tool == "detail" else {}
    return Scope(
        principal,
        store,
        target if tool in ("detail", "ingredients", "stock") else None,
        None,
        basket_hash(basket) if basket else None,
        label_scope.get("market"),
        label_scope.get("edition", variant.get("edition")),
    )


def reading_for(obs: ToolObservation, principal, store, tick):
    action, data = obs.action, obs.data
    scope = scope_for(action.tool, action.target, action.basket, principal, store, data)
    if obs.quantity is not None:
        scope = Scope(
            principal,
            store,
            scope.sku,
            obs.quantity,
            scope.basket_hash,
            scope.market,
            scope.edition,
        )
    trusted = obs.origin in ("simulated_backend", "wire_backend")
    label_source = action.tool == "ingredients"
    if label_source:
        trusted &= bool(
            data.get("scope", {}).get("sku") == action.target
            and scope.market == "VN"
            and scope.edition
            and data.get("source") == f"synthetic:label:{action.target}"
            and data.get("version")
            and type(data.get("observed_at")) is int
            and type(data.get("valid_until")) is int
            and data.get("completeness") in ("full", "key", "conflict")
        )
    completeness = data.get("completeness")
    if completeness not in ("full", "key", "conflict"):
        completeness = "full" if obs.code == 200 and not label_source else "unknown"
    return Reading(
        scope,
        deepcopy(data),
        obs.stage,
        obs.code,
        ("scoped_label" if label_source else "adapter") if trusted else "unconfirmed",
        completeness,
        data["observed_at"] if label_source and trusted else tick,
        (data.get("valid_until") if trusted else tick)
        if label_source
        else None
        if action.tool == "detail"
        else tick,
        data.get("version") if label_source and trusted else None,
        tick,
    )


def key_for(tool, target="", basket=None):
    return tool, basket_hash(basket) if basket else target


def action_registry(state, *, final_basket=None, include_pruned=False):
    """Deduplicate at observation scope. Final stock and preview are separate mandatory reads."""
    readings = dict(state.readings)
    grouped = {}
    for candidate in state.candidates:
        b = candidate.basket
        if (final_basket is None and not include_pruned and not candidate.available) or (
            final_basket is not None and b != final_basket
        ):
            continue
        keys = [("preview", "", b, (), ("budget",))]
        for item in b.items:
            sku = item.sku
            keys.append(("stock", sku, None, (), (f"stock:{sku}",)))
            if final_basket is None:
                keys.append(("detail", sku, None, (), (f"active:{sku}", "roles")))
                if state.hard.avoid:
                    keys.append(("ingredients", sku, None, (("detail", sku),), (f"avoid:{sku}",)))
        if final_basket is not None:
            keys = [row for row in keys if (row[0], row[1]) in final_reads(b)]
        if final_basket is None:
            keys.append(("directory", state.store, None, (), ("store",)))
        for tool, target, basket, deps, affected in keys:
            key = key_for(tool, target, basket)
            grouped.setdefault(key, (target, basket, deps, affected, []))[-1].append(basket_hash(b))

    final_eligible = state.stage == "T1" and all(tool in state.allowed for tool, _ in grouped)
    minimum_final = min(
        (len(final_reads(c.basket)) for c in state.candidates if c.available),
        default=0,
    )
    optional_room = replace(
        state.capacity,
        reserved_logical=max(state.capacity.reserved_logical, minimum_final),
        reserved_attempts=max(state.capacity.reserved_attempts, 2 * minimum_final),
    )
    for (tool, key), (target, basket, deps, affected, impact) in grouped.items():
        rid = (tool, key)
        old = readings.get(rid)
        reason = None
        action = VerificationAction(
            request_id="availability", tool=tool, target=target, basket=basket
        )
        if (
            tool_denial(action, state.allowed, "")
            or final_basket is not None
            and not final_eligible
        ):
            reason = "scope"
        elif final_basket is None:
            if any(
                dep not in readings
                or not readings[dep].usable(state.tick)
                or readings[dep].data.get("variant", {}).get("id") != dep[1]
                or not readings[dep].scope.edition
                for dep in deps
            ):
                reason = "dependency"
            elif old and (
                old.usable(state.tick) or (old.recorded_at == state.tick and not old.invalidated)
            ):
                reason = "duplicate"
            elif not optional_room.permits(1, adapter_cost(tool)):
                reason = "reserve"
        elif not state.capacity.deadline_open or (
            not state.capacity.reserved_for
            and (
                len(grouped) > state.capacity.logical
                or sum(adapter_cost(k[0]) for k in grouped) > state.capacity.attempts
            )
        ):
            reason = "reserve"
        elif state.capacity.reserved_for and state.capacity.reserved_for != basket_hash(
            final_basket
        ):
            reason = "selection"
        elif state.capacity.reserved_for and (tool, target) not in state.capacity.final_pending:
            reason = "duplicate"
        scope = scope_for(tool, target, basket, state.principal, state.store, {})
        if tool == "ingredients" and deps[0] in readings:
            scope = Scope(
                state.principal,
                state.store,
                target,
                market="VN",
                edition=readings[deps[0]].scope.edition,
            )
        if final_basket is not None:
            qty = next((item.quantity for item in final_basket.items if item.sku == target), None)
            scope = Scope(state.principal, state.store, scope.sku, qty, basket_hash(final_basket))
        yield Check(
            rid,
            tool,
            scope,
            basket,
            deps,
            affected,
            tuple(impact),
            adapter_cost(tool),
            final_basket is not None,
            reason is None,
            reason,
        )


def assess(slots, basket, readings, tick, label, within, stock):
    def data(tool, target="", b=None):
        row = readings.get(key_for(tool, target, b))
        return row.data if row and row.usable(tick) else {}

    h, s = slots.hard, slots.soft
    rows = []
    directory = data("directory", basket.store)
    rows.append(
        (
            "store",
            BAD
            if basket.store != slots.store
            else SAT
            if directory.get("kind") == "STORE" and directory.get("store") == basket.store
            else UNKNOWN,
        )
    )
    counts = {i.sku: i.quantity for i in basket.items}
    rows.append(
        (
            "selection",
            SAT
            if set(h.required) <= counts.keys()
            and basket.coupon == h.coupon
            and (h.units is None or sum(counts.values()) == h.units)
            else BAD,
        )
    )
    roles, known, pref = Counter(), 0, 0
    for sku, qty in counts.items():
        detail = data("detail", sku)
        v, product = detail.get("variant", {}), detail.get("product", {})
        valid = v.get("id") == sku and product and product.get("id") == v.get("product")
        rows.append((f"active:{sku}", (SAT if v.get("active") else BAD) if valid else UNKNOWN))
        rows.append((f"stock:{sku}", stock(data("stock", sku), basket.store, qty)))
        if valid:
            roles[product["role"]] += qty
            known += 1
            if (s.brand and product.get("brand") == s.brand) or sku == s.prefer_sku:
                pref += qty
        if h.avoid:
            rows.append(
                (
                    f"avoid:{sku}",
                    label(
                        data("ingredients", sku),
                        sku,
                        v.get("edition") if valid else None,
                        h.avoid,
                        tick,
                    ),
                )
            )
    if h.roles:
        rows.append(
            ("roles", (SAT if roles == h.roles else BAD) if known == len(counts) else UNKNOWN)
        )
    quote = data("preview", b=basket)
    amount = (
        quote.get("amount")
        if (
            quote.get("currency") == "VND"
            and quote.get("store") == basket.store
            and quote.get("coupon") == basket.coupon
        )
        else None
    )
    if slots.budget and slots.budget.op != "SOFT":
        rows.append(("budget", within(amount, slots.budget)))
    distance = (
        abs(amount - slots.budget.amount)
        if (amount is not None and slots.budget and slots.budget.op == "SOFT")
        else 0
    )
    return Candidate(
        basket,
        tuple(rows),
        (pref, -distance, -amount if amount is not None and s.minimize_price else 0),
    )
