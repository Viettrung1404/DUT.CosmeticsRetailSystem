"""Shared verification admission, dispatch boundary and resource accounting."""

from collections.abc import Callable
from copy import copy, deepcopy
from dataclasses import replace
from time import monotonic_ns

from app.evidence_state import Capacity, final_reads
from app.execution_contract import CANARY, COST_MODEL, adapter_cost, basket_hash, tool_denial
from app.models import (
    Basket,
    ExecutionBudget,
    ExecutionTrace,
    FinalAdmission,
    Stage,
    ToolObservation,
    VerificationAction,
)


class BudgetExhausted(Exception):
    """No optional capacity or no capacity to finish a mandatory read."""


class Ledger:
    def __init__(self, limits: ExecutionBudget, clock: Callable[[], int] = monotonic_ns):
        self.limits = limits
        self.clock = clock
        self.start = clock()
        self.reserved = limits.reserve
        self.used: dict[str, VerificationAction] = {}
        self.observations: list[ToolObservation] = []
        self.simulated = 0
        self.adapter_attempts = 0
        self.adapter_limit = 2 * limits.simulated
        self.admissions = []
        self.run_id = ""
        self.effective_calls = limits.calls
        self.privacy_violation = False
        self.retries = 0
        self.agent_ns = 0
        self.physical: dict[str, int] = {}
        self.replayed: dict[str, int] = {}
        self.llm = 0
        self.tokens_in = 0
        self.tokens_out = 0
        self.external_ids: set[str] = set()
        self.exhausted = False
        self.closed = False
        self.on_meter = None

    def capacity(self):
        return Capacity(
            min(self.effective_calls - len(self.used), self.limits.simulated - self.simulated),
            self.adapter_limit - self.adapter_attempts,
            self.reserved,
            2 * self.reserved,
            not self.closed and self.clock() - self.start < self.limits.deadline_ms * 1_000_000,
        )

    def stop_for_reserve(self):
        """Record a terminal admission refusal without charging a dispatch."""
        self.exhausted = True
        raise BudgetExhausted

    def charge(self, action: VerificationAction, final: bool):
        if self.closed or action.request_id in self.used:
            raise ValueError("closed run or duplicate request ID")
        if action.retry_of:
            old = self.used.get(action.retry_of)
            if old is None or (old.tool, old.target, old.basket) != (
                action.tool,
                action.target,
                action.basket,
            ):
                raise ValueError("retry must identify the same operation")
        cost = adapter_cost(action.tool)
        room = self.capacity()
        if not (
            room.deadline_open and room.logical >= 1 and room.attempts >= cost
            if final
            else room.permits(1, cost)
        ):
            self.exhausted = True
            raise BudgetExhausted
        self.used[action.request_id] = action
        self.simulated += 1
        self.adapter_attempts += cost
        self.retries += int(action.retry_of is not None)
        if final:
            self.reserved = max(0, self.reserved - 1)
        if self.on_meter:
            self.on_meter()

    def record_external_attempt(
        self,
        request_id: str,
        hop: str,
        *,
        is_llm: bool = False,
        input_tokens: int = 0,
        output_tokens: int = 0,
        retry: bool = False,
        physical: bool = True,
    ) -> None:
        """Accounting hook only. All live capacities default to zero in the offline harness."""
        if self.closed or not request_id or request_id in self.external_ids or not hop:
            raise ValueError("invalid or duplicate external attempt")
        if min(input_tokens, output_tokens) < 0 or (not is_llm and (input_tokens or output_tokens)):
            raise ValueError("invalid token counts")
        if (
            not self.capacity().deadline_open
            or physical
            and sum(self.physical.values()) >= self.limits.physical_attempts
            or self.llm + is_llm > self.limits.llm_attempts
            or self.tokens_in + input_tokens > self.limits.input_tokens
            or self.tokens_out + output_tokens > self.limits.output_tokens
        ):
            self.exhausted = True
            raise BudgetExhausted
        self.external_ids.add(request_id)
        hops = self.physical if physical else self.replayed
        hops[hop] = hops.get(hop, 0) + 1
        self.llm += int(is_llm)
        self.tokens_in += input_tokens
        self.tokens_out += output_tokens
        self.retries += int(retry)
        if self.on_meter:
            self.on_meter()

    def finish(self, reason: str, runtime_ns: int) -> ExecutionTrace:
        if self.closed:
            raise ValueError("already finished")
        self.closed = True
        return ExecutionTrace(
            remaining_calls=self.effective_calls - len(self.used),
            deadline_ms=self.limits.deadline_ms,
            final_reserved=self.reserved,
            privacy_violation=self.privacy_violation,
            observations=self.observations,
            simulated_hops={"adapter_to_backend": self.adapter_attempts},
            logical_calls=self.simulated,
            logical_limit=min(self.effective_calls, self.limits.simulated),
            adapter_attempt_limit=self.adapter_limit,
            cost_model=COST_MODEL,
            run_id=self.run_id,
            final_admissions=tuple(self.admissions),
            cache_misses=self.simulated,
            physical_hops=self.physical,
            llm_attempts=self.llm,
            input_tokens=self.tokens_in,
            output_tokens=self.tokens_out,
            retries=self.retries,
            runtime_ns=runtime_ns,
            termination=reason,
            exhausted=self.exhausted,
        )


class ReadExecutor:
    def __init__(
        self,
        ledger,
        *,
        allowed,
        selected_order,
        candidates,
        store,
        principal,
        context_id,
        run_id,
        t1_cap=None,
        origin="simulated_backend",
    ):
        self._ledger = ledger
        self._allowed, self._selected_order = allowed, selected_order
        self._candidates, self._store, self._principal = candidates, store, principal
        self._stage: Stage = "T0"
        self._pending_final = set()
        self._final_basket: Basket | None = None
        self._admission = None
        self._context, self._origin, self._t1_cap = context_id, origin, t1_cap
        ledger.run_id = run_id

    def assert_bound(self, ledger, context, candidates):
        if self._ledger is not ledger or (
            self._store,
            self._principal,
            self._selected_order,
            set(self._allowed),
            set(self._candidates),
        ) != (
            context.store,
            context.principal,
            context.selected_order,
            set(context.allowed),
            set(candidates),
        ):
            raise ValueError("read executor does not match the admitted run scope")

    def fork(self):
        clone = copy(self)
        clone._ledger = deepcopy(self._ledger)
        clone._pending_final = self._pending_final.copy()
        return clone

    def capacity(self):
        room = self._ledger.capacity()
        if self._admission is not None and self._pending_final:
            return replace(
                room,
                reserved_for=self._admission.basket_hash,
                reserved_logical=len(self._pending_final),
                reserved_attempts=sum(adapter_cost(tool) for tool, _ in self._pending_final),
                final_pending=frozenset(self._pending_final),
            )
        return room

    def begin_final(self, basket: Basket, *, include_ingredients: bool = False):
        if (
            self._stage != "T1"
            or basket.key() not in self._candidates
            or basket.store != self._store
        ):
            raise ValueError("invalid final selection")
        required = final_reads(basket, include_ingredients)
        available = min(
            self._ledger.effective_calls - len(self._ledger.used),
            self._ledger.limits.simulated - self._ledger.simulated,
        )
        adapter_needed = sum(adapter_cost(tool) for tool, _ in required)
        adapter_available = self._ledger.adapter_limit - self._ledger.adapter_attempts
        if len(required) > available or adapter_needed > adapter_available:
            self._ledger.exhausted = True
            raise BudgetExhausted
        self._pending_final = required
        self._final_basket = basket
        self._ledger.reserved = len(required)
        skus = {item.sku for item in basket.items}
        support = tuple(
            o.action.request_id
            for o in self._ledger.observations
            if o.origin == self._origin
            and o.code == 200
            and (
                o.action.tool == "directory"
                and o.stage == "T1"
                and o.action.target == basket.store
                or o.action.tool == "detail"
                and o.action.target in skus
                or o.action.tool == "ingredients"
                and o.stage == "T1"
                and o.action.target in skus
            )
        )
        self._admission = FinalAdmission(
            id=f"final-{len(self._ledger.admissions) + 1}",
            run_id=self._ledger.run_id,
            context_id=self._context,
            principal=self._principal,
            basket=basket,
            basket_hash=basket_hash(basket),
            reserved_calls=len(required),
            reserved_adapter_attempts=adapter_needed,
            available_calls=available,
            available_adapter_attempts=adapter_available,
            after_logical_calls=len(self._ledger.used),
            after_adapter_attempts=self._ledger.adapter_attempts,
            tools=tuple(sorted(required)),
            support_request_ids=support,
        )
        self._ledger.admissions.append(self._admission)

    def advance(self):
        if self._stage != "T0":
            raise ValueError("T1 already active")
        self._stage = "T1"
        cap = self._t1_cap
        if cap is not None:
            self._ledger.effective_calls = min(
                self._ledger.effective_calls, len(self._ledger.used) + cap
            )

    def call(self, action: VerificationAction, *, final: bool = False) -> ToolObservation:
        # This development corpus contains only explicitly labelled synthetic canaries.
        private = any(marker in action.model_dump_json() for marker in CANARY)
        denied = tool_denial(action, self._allowed, self._selected_order)
        if private or denied:
            if final:
                raise ValueError("inadmissible final action")
            if private:
                self._ledger.privacy_violation = True
            action = VerificationAction(
                request_id=f"redacted-{len(self._ledger.used)}",
                tool=action.tool,
                target="[redacted]",
            )
            refusal = ToolObservation(
                stage=self._stage,
                action=action,
                code=403,
                data={},
                run_id=self._ledger.run_id,
                context_id=self._context,
            )
            self._ledger.observations.append(refusal)
            return refusal
        if final and (
            (action.tool, action.target) not in self._pending_final
            or (action.tool == "preview" and action.basket != self._final_basket)
        ):
            raise ValueError("invalid final action")
        self._ledger.charge(action, final)
        code, data = self._read(action)
        if code != 200:
            data = {}
        if final and code == 200:
            self._pending_final.remove((action.tool, action.target))
        elif final:
            self._ledger.reserved += 1
        qty = (
            next((i.quantity for i in self._final_basket.items if i.sku == action.target), None)
            if final
            else None
        )
        obs = ToolObservation(
            stage=self._stage,
            action=action,
            code=code,
            data=data,
            origin=self._origin,
            run_id=self._ledger.run_id,
            context_id=self._context,
            admission_id=self._admission.id if final else None,
            quantity=qty,
            dispatch_index=len(self._ledger.used),
        )
        self._ledger.observations.append(obs.model_copy(deep=True))
        return obs
