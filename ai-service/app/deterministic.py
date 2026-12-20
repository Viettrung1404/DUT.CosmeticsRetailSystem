"""B0 runtime. Inputs are public slots, a closed candidate list and read-only transport."""

from collections import Counter
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass, replace
from fractions import Fraction
from typing import Literal

from app.evidence_state import (
    BAD,
    SAT,
    UNKNOWN,
    ActionSelector,
    Capacity,
    Check,
    ObservationState,
    action_registry,
    assess,
    key_for,
    reading_for,
)
from app.evidence_state import (
    CHECKS as ORDER,
)
from app.execution_contract import basket_hash
from app.models import (
    AgentResult,
    Basket,
    BudgetConstraint,
    Certificate,
    HardConstraint,
    SoftConstraint,
    ToolObservation,
    VerificationAction,
)


@dataclass(frozen=True)
class Slots:
    goal: str
    target: str
    store: str
    principal: str
    hard: HardConstraint
    soft: SoftConstraint
    budget: BudgetConstraint | None
    candidates: tuple[Basket, ...]
    complete: bool
    allowed: tuple[str, ...]


def within(amount, budget):
    if amount is None:
        return UNKNOWN
    if not budget or budget.op == "SOFT":
        return SAT
    if budget.op == "LT":
        ok = amount < budget.amount
    elif budget.op == "LE":
        ok = amount <= budget.amount
    elif budget.tolerance is not None:
        ok = abs(amount - budget.amount) <= budget.tolerance
    else:
        return UNKNOWN
    return SAT if ok else BAD


def label(data, sku, edition, avoid, tick):
    scope = data.get("scope", {})
    observed, expiry = data.get("observed_at"), data.get("valid_until")
    ingredients = data.get("ingredients")
    if (
        not isinstance(scope, dict)
        or scope.get("sku") != sku
        or scope.get("market") != "VN"
        or not edition
        or scope.get("edition") != edition
        or data.get("source") != f"synthetic:label:{sku}"
        or not isinstance(data.get("version"), str)
        or not data["version"]
        or data.get("completeness") not in ("full", "key")
        or type(observed) is not int
        or type(expiry) is not int
        or not 0 <= observed <= tick <= expiry
        or not isinstance(ingredients, (list, tuple))
        or not all(isinstance(value, str) for value in ingredients)
    ):
        return UNKNOWN
    if avoid in ingredients:
        return BAD
    return SAT if data.get("completeness") == "full" else UNKNOWN


def stock(data, store, qty):
    amounts = [r["available"] for r in data.get("locations", []) if r["store"] == store]
    if len(amounts) != 1:
        return UNKNOWN
    return SAT if amounts[0] >= qty else BAD


def ordered(policy, fit):
    if policy != "H":
        return ORDER

    def rank(tool):
        row = fit[tool]
        ratio = Fraction(row["rejects"], row["cost"]) if row["cost"] else 0
        return (-ratio, row["c"], ORDER.index(tool))

    return tuple(sorted(ORDER, key=rank))


class Baseline:
    def __init__(
        self,
        slots: Slots,
        policy: Literal["A", "F", "H"],
        fit,
        read,
        begin_final,
        reserve_repair=None,
        *,
        capacity=None,
        selector_factory: Callable[[ObservationState], ActionSelector] | None = None,
        budget_stop=None,
        observe_step=None,
        repair_enabled=True,
        strict_repair=False,
        on_repair=None,
    ):
        if policy not in ("A", "F", "H"):
            raise ValueError(policy)
        self.s, self.policy, self.fit = slots, policy, fit
        self.transport, self.begin_final = read, begin_final
        self.reserve_repair = reserve_repair
        self.cache = {}
        self.capacity = capacity
        self.selector_factory = selector_factory
        self.selector = None
        self.budget_stop = budget_stop
        self.observe_step = observe_step
        self.repair_enabled, self.on_repair = repair_enabled, on_repair
        self.strict_repair = strict_repair
        self.observed = {}
        self.performed = []
        self.invalidations = set()
        self.rejected = set()
        self._failed_selection = None
        self.log = []
        self.calls = 0
        self.tick = 0
        self.stage = "T0"
        self.initial = None
        self.enum = self.replans = self.hits = 0
        self.last_denial = None
        self.failure = "insufficient_evidence"

    def read(self, tool, target="", basket=None, final=False, *, refresh=False):
        s = self.s
        key = (
            tool,
            s.principal,
            s.store,
            target,
            basket.key() if basket else "",
            basket.coupon if basket else None,
        )
        old = self.cache.get(key)
        if old and not final and not refresh and self.policy != "A":
            age = self.tick - old[0]
            # Never let an old quote or stock eliminate a candidate after resume.
            fresh_label = tool != "ingredients" or old[1].get("valid_until", -1) >= self.tick
            if fresh_label and self._within_ttl(tool, old[0]):
                self.hits += 1
                self.log.append(("reuse", tool, target or key[4], age))
                return old[1]
        if tool not in s.allowed:
            return {}
        self.calls += 1
        obs: ToolObservation = self.transport(
            VerificationAction(request_id=str(self.calls), tool=tool, target=target, basket=basket),
            final=final,
        )
        observed_key = key_for(tool, target, basket)
        prior = self.observed.get(observed_key)
        row = reading_for(obs, s.principal, s.store, self.tick)
        self.performed.append(observed_key)
        if prior and prior.scope != row.scope:
            self.invalidations.add(observed_key)
            if tool == "detail":
                ingredient_key = ("ingredients", target)
                if ingredient_key in self.observed:
                    self.observed[ingredient_key] = replace(
                        self.observed[ingredient_key], invalidated=True
                    )
                self.invalidations.add(("ingredients", target))
        self.observed[observed_key] = row
        self.last_denial = (
            ("local_refusal" if obs.origin == "local_policy" else obs.code)
            if obs.code in (401, 403, 404)
            else None
        )
        if obs.code in (429, 500, 502, 503, 504):
            self.failure = "unavailable"
        if obs.code != 200:
            self.cache.pop(key, None)
            return {}
        self.cache[key] = (self.tick, obs.data)
        return obs.data

    def _expired(self, key, row):
        if row.stage == self.stage:
            return False
        return key[0] != "detail" or bool(
            self.fit and not self._within_ttl("detail", row.recorded_at)
        )

    def _within_ttl(self, tool, recorded_at):
        age = self.tick - recorded_at
        return age <= self.fit.get(tool, {}).get("ttl", 0) and (age == 0 or tool == "detail")

    def observation_state(self):
        active = {
            k: replace(row, invalidated=True) if self._expired(k, row) else row
            for k, row in self.observed.items()
        }
        invalid = self.invalidations | {
            k
            for k, row in active.items()
            if row.invalidated or row.expires_at is not None and row.expires_at < self.tick
        }
        candidates = tuple(
            assess(self.s, b, active, self.tick, label, within, stock)
            for b in self.pool()
            if b.key() not in self.rejected
        )
        state = ObservationState(
            self.s.hard,
            self.s.soft,
            self.s.budget,
            candidates,
            tuple(sorted(active.items())),
            tuple(self.performed),
            (),
            tuple(sorted(invalid)),
            self.capacity() if self.capacity else Capacity(0, 0, 0, 0, False),
            max(0, 1 - self.replans),
            self.tick,
            self.s.allowed,
            self.stage,
            self.s.principal,
            self.s.store,
        )
        return replace(
            deepcopy(state),
            unperformed=tuple(a.id for a in action_registry(state) if a.id not in self.performed),
        )

    def execute_check(self, check):
        current = next(
            (a for a in action_registry(self.observation_state()) if a.id == check.id), None
        )
        if current is None or current != check or not current.eligible:
            raise ValueError("check is no longer eligible")
        self.read(
            check.operation,
            check.scope.sku or (check.scope.store if check.operation == "directory" else ""),
            check.basket,
            refresh=True,
        )

    def execute_next(self, selector: ActionSelector, *, relevant=None) -> bool:
        """One policy decision, followed by the same scoped dispatch as the legacy checks."""
        state = self.observation_state()
        options = tuple(
            check
            for check in action_registry(state)
            if check.eligible and (relevant is None or relevant(check))
        )
        if not options:
            return False
        choice = selector(state, options)
        if choice is None:
            return False
        if choice not in options:
            raise ValueError("selector returned an unknown check")
        if self.observe_step is None:
            self.execute_check(choice)
        else:
            performed = len(self.performed)
            try:
                self.execute_check(choice)
            finally:
                reading = self.observed.get(choice.id) if len(self.performed) > performed else None
                self.observe_step(choice, self.capacity(), reading)
        return True

    def certificate(self, reason):
        s = self.s
        return AgentResult(
            status="proven_infeasible_in_domain" if s.complete else "no_match_within_candidates",
            certificate=Certificate(
                scope="D" if s.complete else "C",
                reason=reason,
                checked=tuple(b.key() for b in s.candidates),
            ),
        )

    def start(self, tick=0):
        self.tick = tick
        s = self.s
        if s.goal != "basket" or not s.candidates or self.contradiction():
            return
        self.read("directory", s.store)
        self.initial = self.pool()[0]
        if s.hard.avoid:
            for i in self.initial.items:
                self.read("detail", i.sku)
                self.read("ingredients", i.sku)
        if len(s.candidates) == 1 and s.budget and "preview" in s.allowed:
            self.read("preview", basket=self.initial)
        if s.soft.prefer_sku:
            for b in self.pool():
                if within(self.read("preview", basket=b).get("amount"), s.budget) == SAT:
                    self.initial = b
                    break

        if self.selector_factory is not None:
            self.selector = self.selector_factory(self.observation_state())

    def pool(self):
        return sorted(
            self.s.candidates,
            key=lambda b: (not any(i.sku == self.s.soft.prefer_sku for i in b.items), b.key()),
        )

    def contradiction(self):
        h = self.s.hard
        return h.units is not None and h.roles and h.units != sum(h.roles.values())

    def lookup(self):
        s = self.s
        if s.goal == "clarify":
            return AgentResult(status="needs_input", answer="role,budget")
        if s.goal == "protocol" and not s.target:
            return AgentResult(protocol_code="out_of_scope")
        if s.goal in ("tracking", "eligibility", "protocol"):
            data = self.read("tracking" if s.goal == "protocol" else s.goal, s.target)
            if "value" in data:
                return AgentResult(status="verified", answer=data["value"])
            if self.last_denial:
                return AgentResult(protocol_code=self.last_denial)
            return AgentResult(status=self.failure)
        detail = self.read("detail", s.target)
        evidence = self.read("ingredients", s.target)
        state = label(
            evidence, s.target, detail.get("variant", {}).get("edition"), s.hard.avoid, self.tick
        )
        if s.goal == "label" and state != UNKNOWN and evidence.get("ingredients"):
            return AgentResult(status="verified", answer=", ".join(evidence["ingredients"]))
        return AgentResult(status=self.failure, answer="incomplete_label")

    def inspect(self, b, tools, *, read=None):
        read = self.read if read is None else read
        s, h = self.s, self.s.hard
        counts = {i.sku: i.quantity for i in b.items}
        if (
            b.store != s.store
            or b.coupon != h.coupon
            or not set(h.required) <= counts.keys()
            or (h.units is not None and sum(counts.values()) != h.units)
        ):
            return BAD, None
        roles, pref, amount = Counter(), 0, None
        details = {}
        unknown = False
        for tool in tools:
            if tool == "preview":
                d = read(tool, basket=b)
                amount = (
                    d.get("amount")
                    if (
                        d.get("store") == b.store
                        and d.get("currency") == "VND"
                        and d.get("coupon") == b.coupon
                    )
                    else None
                )
                state = within(amount, s.budget)
            elif tool == "detail":
                state = SAT
                for sku, qty in counts.items():
                    d = read(tool, sku)
                    v, product = d.get("variant", {}), d.get("product", {})
                    if v.get("id") != sku or not product or product.get("id") != v.get("product"):
                        state = UNKNOWN
                        continue
                    if not v["active"]:
                        return BAD, None
                    details[sku] = v["edition"]
                    roles[product["role"]] += qty
                    if product["brand"] == s.soft.brand or sku == s.soft.prefer_sku:
                        pref += qty
                if state == SAT and h.roles and roles != h.roles:
                    return BAD, None
            elif h.avoid:
                state = SAT
                for sku in counts:
                    if sku not in details:
                        # Dependency for scope verification even when H ranks ingredients first.
                        v = read("detail", sku).get("variant", {})
                        details[sku] = v.get("edition") if v.get("id") == sku else None
                    st = label(read("ingredients", sku), sku, details[sku], h.avoid, self.tick)
                    if st == BAD:
                        return BAD, None
                    if st == UNKNOWN:
                        state = UNKNOWN
            else:
                continue
            if state == BAD:
                return BAD, None
            unknown |= state == UNKNOWN
        distance = (
            abs(amount - s.budget.amount)
            if amount is not None and s.budget and s.budget.op == "SOFT"
            else 0
        )
        return (UNKNOWN if unknown else SAT), (
            pref,
            -distance,
            -(amount or 0) if s.soft.minimize_price else 0,
        )

    def finish(self, tick=1):
        self.tick = tick
        self.stage = "T1"
        s = self.s
        if s.goal != "basket":
            return self.lookup()
        if self.contradiction():
            return self.certificate("contradictory_quantity")
        directory = self.read("directory", s.store)
        if directory.get("kind") != "STORE" or directory.get("store") != s.store:
            return AgentResult(status=self.failure, answer="store_type")
        pool = self.pool()
        if self.initial:
            pool.sort(key=lambda b: b != self.initial)
        rejected = self.rejected
        optimize = (
            s.soft.brand
            or s.soft.prefer_sku
            or s.soft.minimize_price
            or (s.budget and s.budget.op == "SOFT")
        )

        tools = ordered(self.policy, self.fit)
        checks = tuple(
            t for t in tools if t != "preview" or len(pool) > 1 or "detail" not in s.allowed
        )
        choices = self.candidates(pool, checks, optimize)
        if optimize:
            choices = sorted(choices, key=lambda row: row[0], reverse=True)
        attempted = False
        for _, b in choices:
            if attempted:
                repair = self.screen_repair(b)
                if repair == BAD:
                    rejected.add(b.key())
                if repair != SAT:
                    continue
            result, state = self.gate(b)
            if result:
                return result
            if state == BAD:
                rejected.add(b.key())
            if self.replans or not self.repair_enabled or (self.strict_repair and state != BAD):
                break
            attempted = True
            if self.reserve_repair:
                self.reserve_repair()
        if pool and len(rejected) == len(pool):
            return self.certificate("enumeration")
        return AgentResult(
            status=self.failure,
            answer="unresolved_constraint" if self.failure == "insufficient_evidence" else "",
        )

    def screen_repair(self, basket):
        """Validate a replacement against current stock after a failed final admission."""
        if (
            not self.repair_enabled
            or self.stage != "T1"
            or self._failed_selection is None
            or self.replans
            or basket == self._failed_selection
            or basket not in self.s.candidates
        ):
            raise ValueError("repair is not available for this selection")
        if self.strict_repair:
            # Reserve room for an uncached stock screen and the common final gate.
            room = self.capacity()
            calls = 2 * len(basket.items) + 1
            if not room.deadline_open or room.logical < calls or room.attempts < 2 * calls:
                self.budget_stop()
        checks = [
            stock(self.read("stock", item.sku), basket.store, item.quantity)
            for item in basket.items
        ]
        if BAD in checks:
            return BAD
        if UNKNOWN in checks:
            return UNKNOWN
        self.replans = 1
        if self.on_repair:
            self.on_repair()
        return SAT

    def candidates(self, pool, checks, optimize):
        if self.selector is None:
            for b in pool:
                self.enum += 1
                state, score = self.inspect(b, checks)
                self.log.append(("inspect", b.key(), state))
                if state == BAD:
                    self.rejected.add(b.key())
                elif state == SAT:
                    yield score, b
            return

        # The same solver reads from completed observations while the selector
        # schedules acquisition. Only finished/pruned baskets leave the frontier.
        from_key = {c.key(): c for c in pool}
        visited = set()
        while from_key:
            snapshot = self.observation_state()
            readings = dict(snapshot.readings)
            by_key = {c.basket.key(): c for c in snapshot.candidates}

            def observed(tool, target="", basket=None, readings=readings):
                row = readings.get(key_for(tool, target, basket))
                return row.data if row and row.usable(self.tick) else {}

            ready = []
            for key, basket in tuple(from_key.items()):
                candidate = by_key[key]
                if key not in visited:
                    self.enum += 1
                    visited.add(key)
                status, score = self.inspect(basket, checks, read=observed)
                if status == BAD or not candidate.available:
                    self.log.append(("inspect", key, BAD))
                    self.rejected.add(key)
                    del from_key[key]
                elif status == SAT:
                    ready.append((score, basket))

            if ready and (not optimize or len(ready) == len(from_key)):
                for score, basket in ready:
                    del from_key[basket.key()]
                    self.log.append(("inspect", basket.key(), SAT))
                    yield score, basket
                    if not optimize:
                        break
                continue

            unresolved = {basket_hash(b) for b in from_key.values()} - {
                basket_hash(b) for _, b in ready
            }

            def relevant(check: Check, unresolved=unresolved):
                return check.operation in (*checks, "stock") and any(
                    key in unresolved for key in check.candidates
                )

            if self.execute_next(self.selector, relevant=relevant):
                continue
            blocked = tuple(
                a.id
                for a in action_registry(snapshot)
                if relevant(a) and a.reason == "reserve" and a.operation != "stock"
            )
            if blocked and self.budget_stop is not None:
                self.log.append(("optional_reserve_stop", blocked))
                self.budget_stop()
            for score, basket in ready:
                self.log.append(("inspect", basket.key(), SAT))
                yield score, basket
            break

    def gate(self, b):
        self.begin_final(b)
        states = [
            stock(self.read("stock", i.sku, final=True), b.store, i.quantity) for i in b.items
        ]
        d = self.read("preview", basket=b, final=True)
        amount = (
            d.get("amount")
            if (
                d.get("store") == b.store
                and d.get("currency") == "VND"
                and d.get("coupon") == b.coupon
            )
            else None
        )
        states.append(within(amount, self.s.budget))
        state = BAD if BAD in states else UNKNOWN if UNKNOWN in states else SAT
        self.log.append(("final", b.key(), state))
        if state == SAT:
            self._failed_selection = None
            return AgentResult(status="verified", basket=b, amount=amount), state
        self._failed_selection = b if state == BAD or not self.strict_repair else None
        return None, state
