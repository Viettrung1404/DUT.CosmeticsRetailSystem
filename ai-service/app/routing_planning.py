"""Read-only task routing and finite B0 plan preparation for the application boundary."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from unicodedata import normalize

from pydantic import Field, ValidationError, model_validator

from app.adaptive_verification import POLICY_SELECTORS, budget_view
from app.deterministic import Baseline, Slots
from app.execution_contract import ORDERS, guarded_route, identity, reject_mutation
from app.llm_gateway import Gateway, GatewayError, TurnRequest
from app.models import AgentResult, Basket, Id, Model, Parsed, Qty, Tool

ROUTER_VERSION = "4d-task-router-v1"
PLANNER_VERSION = "4d-finite-b0-v1"
Policy = Literal["A", "F", "H", "E-static", "E-adaptive"]
Mode = Literal["router", "always-planning"]
Source = Literal["confirmed_user", "local_rule", "offline_gold"]
Route = Literal["clarify", "lookup", "plan", "after_sales", "refuse"]


class TaskContext(Model):
    principal: Id = "guest"
    store: str = ""
    selected_order: str | None = Field(default=None, repr=False)
    allowed: tuple[Tool, ...] = ()


class PublicCatalog(Model):
    skus: tuple[Id, ...] = ()
    roles: tuple[Id, ...] = ()
    stores: tuple[Id, ...] = ()


class RouteDecision(Model):
    route: Route
    reasonCode: Id
    provenance: Source | None = None
    questions: tuple[str, ...] = ()
    operation: Literal["tracking", "eligibility"] | None = None


@dataclass(frozen=True)
class RoutedTask:
    decision: RouteDecision
    parsed: Parsed | None = None


class DomainDeclaration(Model):
    """Trusted description of a closed finite domain for the current session selection."""

    version: Id
    store: Id
    principal: Id
    keys: tuple[Id, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def unique(self):
        if len(set(self.keys)) != len(self.keys):
            raise ValueError("duplicate domain basket")
        return self


class CandidatePool(Model):
    k: Qty = 4
    candidates: tuple[Basket, ...] = ()
    domain: DomainDeclaration | None = None

    @model_validator(mode="after")
    def unique(self):
        if len({b.key() for b in self.candidates}) != len(self.candidates):
            raise ValueError("duplicate candidate basket")
        return self


class PlannerConfig(Model):
    policy: Policy = "H"
    mode: Mode = "router"
    solver_enabled: bool = True
    repair_enabled: bool = True


def parse_model(gateway: Gateway, request: TurnRequest, *, expected_store=None) -> Parsed:
    """Caller supplies a permitted public request; gateway owns privacy, limits and provider."""
    from app.slot_wire import call_slots

    return call_slots(gateway, request, expected_store=expected_store)


def confirm_slots(current: Parsed, explicit_updates: dict) -> Parsed:
    """Merge fields from the trusted user-confirmation boundary."""
    values = current.model_dump()
    for field, value in explicit_updates.items():
        if (
            field in ("hard", "soft", "budget")
            and isinstance(value, dict)
            and values[field] is not None
        ):
            values[field] = {**values[field], **value}
        else:
            values[field] = value
    return Parsed.model_validate(values)


def canonical(raw: str, values: tuple[str, ...]) -> str | None:
    key = normalize("NFC", raw.strip()).casefold()
    matches = {value for value in values if normalize("NFC", value).casefold() == key}
    return next(iter(matches)) if len(matches) == 1 else None


def preflight_route(text, context: TaskContext) -> RoutedTask | None:
    """May run at ingress before any parser, including a provider parser."""
    if reject_mutation(text):
        return RoutedTask(RouteDecision(route="refuse", reasonCode="mutation_out_of_scope"))
    if context.selected_order:
        bound = ORDERS.intersection(context.allowed)
        if context.principal == "guest" or not bound:
            return RoutedTask(RouteDecision(route="refuse", reasonCode="order_scope_required"))
        if len(bound) == 1:
            return RoutedTask(
                RouteDecision(
                    route="after_sales",
                    reasonCode="trusted_order_fresh_read",
                    operation=next(iter(bound)),
                )
            )
    return None


def route_task(
    text: str,
    context: TaskContext,
    catalog: PublicCatalog,
    *,
    confirmed: Parsed | None = None,
    source: Source = "confirmed_user",
    proposal: Parsed | dict | None = None,
) -> RoutedTask:
    if decision := preflight_route(text, context):
        return decision
    if confirmed is None:
        try:
            suggested = Parsed.model_validate(proposal) if proposal is not None else None
        except ValidationError:
            return RoutedTask(
                RouteDecision(route="clarify", reasonCode="invalid_proposal", questions=("intent",))
            )
        if suggested and suggested.intent in ORDERS:
            if context.principal == "guest" or suggested.intent not in context.allowed:
                return RoutedTask(RouteDecision(route="refuse", reasonCode="order_scope_required"))
            return RoutedTask(
                RouteDecision(
                    route="clarify",
                    reasonCode="confirm_order_intent" if context.selected_order else "select_order",
                    questions=("confirmation",) if context.selected_order else ("order_selection",),
                )
            )
        return RoutedTask(
            RouteDecision(
                route="clarify",
                reasonCode="confirm_proposed_slots" if suggested else "intent_missing",
                questions=("confirmation",) if suggested else ("intent",),
            )
        )

    parsed = Parsed.model_validate(confirmed.model_dump())
    intent = parsed.intent

    def decision(route, reason, questions=(), operation=None, slots=None):
        return RoutedTask(
            RouteDecision(
                route=route,
                reasonCode=reason,
                provenance=source,
                questions=questions,
                operation=operation,
            ),
            slots,
        )

    if intent == "protocol":
        return decision("refuse", "out_of_scope")
    if intent in ORDERS:
        if context.principal == "guest" or intent not in context.allowed:
            return decision("refuse", "order_scope_required")
        if not context.selected_order:
            return decision("clarify", "select_order", ("order_selection",))
        return decision("after_sales", "trusted_order_fresh_read", operation=intent)
    if intent in ("label", "absence"):
        target = canonical(parsed.target, catalog.skus)
        if not target:
            return decision("clarify", "sku_required_or_ambiguous", ("sku",))
        if not {"detail", "ingredients"} <= set(context.allowed):
            return decision("refuse", "lookup_scope_required")
        if intent == "absence" and not parsed.hard.avoid:
            return decision("clarify", "ingredient_required", ("ingredient",))
        return decision(
            "lookup", "scoped_label_fresh_read", slots=parsed.model_copy(update={"target": target})
        )
    if intent == "clarify":
        missing = ()
        if not parsed.hard.roles and not parsed.hard.required:
            missing += ("role",)
        if (
            parsed.budget is None
            or parsed.budget.op == "APPROX"
            and parsed.budget.tolerance is None
        ):
            missing += ("budget",)
        return decision("clarify", "basket_decisions_missing", missing or ("intent",), slots=parsed)
    if not canonical(context.store, catalog.stores):
        return decision("clarify", "store_required_or_ambiguous", ("store",), slots=parsed)
    hard, soft = parsed.hard, parsed.soft
    roles = [canonical(role, catalog.roles) for role in hard.roles]
    if None in roles or len(set(roles)) != len(roles):
        return decision("clarify", "role_required_or_ambiguous", ("role",), slots=parsed)
    required = tuple(canonical(sku, catalog.skus) for sku in hard.required)
    preferred = canonical(soft.prefer_sku, catalog.skus) if soft.prefer_sku else None
    if None in required or (soft.prefer_sku and preferred is None):
        return decision("clarify", "sku_required_or_ambiguous", ("sku",), slots=parsed)
    if not roles and not required:
        return decision("clarify", "basket_items_missing", ("role_or_sku",), slots=parsed)
    if required and not roles and hard.units is None:
        return decision("clarify", "basket_quantity_missing", ("quantity",), slots=parsed)
    if parsed.budget and parsed.budget.op == "APPROX" and parsed.budget.tolerance is None:
        return decision("clarify", "budget_tolerance_missing", ("budget_tolerance",), slots=parsed)
    normalized = parsed.model_copy(
        update={
            "hard": hard.model_copy(
                update={
                    "roles": dict(zip(roles, hard.roles.values(), strict=True)),
                    "required": tuple(dict.fromkeys(required)),
                }
            ),
            "soft": soft.model_copy(update={"prefer_sku": preferred}),
        }
    )
    reason = (
        "basket_requires_ingredient_evidence"
        if hard.avoid
        else "basket_requires_fresh_verification"
    )
    return decision("plan", reason, slots=normalized)


def route_with_gateway(
    text: str,
    context: TaskContext,
    catalog: PublicCatalog,
    gateway: Gateway,
    request: TurnRequest,
) -> RoutedTask:
    if routed := preflight_route(text, context):
        return routed
    if context.selected_order:
        return RoutedTask(
            RouteDecision(
                route="clarify", reasonCode="confirm_order_intent", questions=("order_intent",)
            )
        )
    # Classification is supplied by the trusted ingress, never inferred by the proposal.
    if request.data_class != "synthetic_public":
        return RoutedTask(
            RouteDecision(
                route="clarify", reasonCode="provider_input_unreviewed", questions=("intent",)
            )
        )
    try:
        proposal = parse_model(gateway, request, expected_store=context.store)
    except GatewayError:
        return RoutedTask(
            RouteDecision(
                route="clarify", reasonCode="provider_proposal_unavailable", questions=("intent",)
            )
        )
    return route_task(text, context, catalog, proposal=proposal)


QUESTIONS = {
    "intent": "Bạn muốn xem thông tin sản phẩm, lập giỏ hay tra cứu đơn hàng?",
    "confirmation": "Bạn xác nhận các lựa chọn được đề xuất chứ?",
    "order_selection": "Bạn muốn tra cứu đơn nào trong tài khoản?",
    "order_intent": "Bạn muốn xem trạng thái giao hàng hay điều kiện đổi trả?",
    "sku": "Bạn muốn kiểm tra biến thể nào?",
    "ingredient": "Bạn cần kiểm tra thành phần nào?",
    "role": "Bạn cần loại sản phẩm nào?",
    "budget": "Bạn muốn dùng mức ngân sách nào và có chấp nhận sai số không?",
    "store": "Bạn muốn mua tại cửa hàng nào?",
    "role_or_sku": "Bạn muốn mua loại sản phẩm hay biến thể nào?",
    "quantity": "Bạn cần bao nhiêu sản phẩm?",
    "budget_tolerance": "Bạn chấp nhận chênh lệch tối đa bao nhiêu đồng?",
}


@dataclass(frozen=True)
class FinitePlan:
    candidates: tuple[Basket, ...]
    domain: DomainDeclaration | None
    k: int

    @property
    def exhaustive(self):
        return bool(self.domain and {b.key() for b in self.candidates} == set(self.domain.keys))


def prepare_plan(
    pool: CandidatePool,
    catalog: PublicCatalog,
    context: TaskContext,
    store: str,
    slots: Parsed | None,
) -> FinitePlan:
    submitted = pool.candidates[: pool.k]
    if any(b.store != store for b in submitted):
        raise ValueError("candidate store differs from the selected STORE")
    if any(i.sku not in catalog.skus for b in submitted for i in b.items):
        raise ValueError("candidate SKU is outside the configured catalog")
    candidates = (
        tuple(b.model_copy(update={"coupon": slots.hard.coupon}) for b in submitted)
        if slots is not None and slots.intent == "basket"
        else ()
    )
    domain = pool.domain
    if domain:
        if (domain.store, domain.principal) != (store, context.principal):
            raise ValueError("domain differs from the selected scope")
        if not {b.key() for b in candidates} <= set(domain.keys):
            raise ValueError("candidate is outside the declared finite domain")
    return FinitePlan(candidates, domain, pool.k)


def candidate_selection(
    configured: CandidatePool,
    alternate: Callable[[], CandidatePool | None] | None,
    *,
    beautybert_enabled: bool = False,
    capability_verified: bool = False,
) -> CandidatePool:
    """Choose an externally supplied, capability-checked retriever or keep the configured pool."""
    if not (beautybert_enabled and capability_verified and alternate):
        return configured
    try:
        return alternate() or configured
    except FileNotFoundError:
        return configured


class TaskExecution:
    """Two stage component interface with injected read-only transport and ledger callbacks."""

    def __init__(
        self,
        text: str,
        context: TaskContext,
        catalog: PublicCatalog,
        routed: RoutedTask,
        pool: CandidatePool,
        config: PlannerConfig,
        fit,
        read,
        begin_final,
        *,
        capacity,
        reserve_repair=None,
        budget_stop=None,
        model=None,
        on_repair=None,
        strict_repair=False,
    ):
        self.text, self.context = text, context
        self.routed = routed = preflight_route(text, context) or routed
        self.read = read
        self.agent = None
        self.capacity = capacity
        self.initial_budget = budget_view(capacity())
        self.plan = None
        self.plan_admitted = routed.decision.route == "plan" or (
            config.mode == "always-planning" and routed.decision.route != "refuse"
        )
        self.policy = config.policy
        self.solver_enabled = config.solver_enabled
        route, slots = routed.decision.route, routed.parsed
        store = canonical(context.store, catalog.stores) or context.store
        if self.plan_admitted:
            self.plan = prepare_plan(
                pool, catalog, context, store, slots if route == "plan" else None
            )
        if route in ("plan", "lookup"):
            if (
                slots is None
                or (route == "plan" and slots.intent != "basket")
                or (route == "lookup" and slots.intent not in ("label", "absence"))
            ):
                raise ValueError("route is inconsistent with task slots")
            selector_type = POLICY_SELECTORS[config.policy]
            if route == "plan" and selector_type is not None and model is None:
                raise ValueError("verification estimator is required")
            self.agent = Baseline(
                Slots(
                    slots.intent,
                    slots.target,
                    store,
                    context.principal,
                    slots.hard,
                    slots.soft,
                    slots.budget,
                    self.plan.candidates[: None if config.solver_enabled else 1]
                    if self.plan
                    else (),
                    bool(config.solver_enabled and self.plan and self.plan.exhaustive),
                    context.allowed,
                ),
                "F" if selector_type is not None else config.policy,
                fit,
                read,
                begin_final,
                reserve_repair,
                capacity=capacity,
                selector_factory=(lambda state: selector_type(state, model))
                if selector_type
                else None,
                budget_stop=budget_stop,
                repair_enabled=config.repair_enabled,
                on_repair=on_repair,
                strict_repair=strict_repair,
            )

    def start(self, tick):
        if self.agent:
            self.agent.start(tick)

    def finish(self, tick):
        decision = self.routed.decision
        if decision.route == "refuse":
            result = reject_mutation(self.text)
            return result or AgentResult(
                protocol_code="out_of_scope"
                if decision.reasonCode == "out_of_scope"
                else "local_refusal"
            )
        if decision.route == "clarify":
            return AgentResult(status="needs_input", answer=",".join(decision.questions))
        if decision.route == "after_sales":
            if (
                decision.operation not in self.context.allowed
                or decision.operation not in ORDERS
                or self.context.principal == "guest"
            ):
                return AgentResult(protocol_code="local_refusal")
            result = guarded_route(
                self.text, (decision.operation,), self.context.selected_order, self.read
            )
            return result or AgentResult(protocol_code="local_refusal")
        if decision.route == "plan" and not self.plan.candidates:
            return AgentResult(status="insufficient_evidence", answer="candidate_pool_empty")
        result = self.agent.finish(tick)
        if not self.solver_enabled and result.certificate:
            return AgentResult(
                status="insufficient_evidence", answer="solver_ablation_partial_scope"
            )
        return result

    def trace(self, result):
        domain = self.plan.domain if self.plan else None
        scoped = None
        if result.certificate and result.certificate.scope == "D":
            if domain is None or set(result.certificate.checked) != set(domain.keys):
                raise ValueError("complete certificate requires the declared domain")
            slots = self.agent.s
            scoped = {
                "domain_version": domain.version,
                "scope_hash": identity(
                    domain.model_dump(mode="json", exclude={"keys"}),
                    sorted(domain.keys),
                    slots.hard.model_dump(mode="json"),
                    slots.budget.model_dump(mode="json") if slots.budget else None,
                ),
            }
        return {
            "router": ROUTER_VERSION,
            "planner": PLANNER_VERSION,
            "route": self.routed.decision.model_dump(mode="json"),
            "policy": self.policy,
            "planning_entered": self.plan_admitted,
            "K": self.plan.k if self.plan else None,
            "C": [b.key() for b in self.plan.candidates] if self.plan else [],
            "constraints": self.routed.parsed.model_dump(mode="json")
            if self.routed.parsed
            else None,
            "constraint_scope": {
                "store": self.agent.s.store if self.agent else self.context.store,
                "principal": self.context.principal,
                "quote": "VND net merchandise, same basket/store/coupon, zero points",
            },
            "clarification": " ".join(QUESTIONS[key] for key in self.routed.decision.questions),
            "freshness": {
                "plan": "final_stock_and_basket_quote",
                "lookup": "current_scoped_label",
                "after_sales": "current_authorized_read",
            }.get(self.routed.decision.route),
            "budget_before": self.initial_budget,
            "budget_after": budget_view(self.capacity()),
            "rejected_candidates": sorted(self.agent.rejected) if self.agent else [],
            "observed_predicates": {
                c.basket.key(): dict(c.predicates)
                for c in self.agent.observation_state().candidates
            }
            if self.agent
            else {},
            "D": {"version": domain.version, "keys": sorted(domain.keys)} if domain else None,
            "certificate_binding": scoped,
            "examined": self.agent.enum if self.agent else 0,
            "repair_count": self.agent.replans if self.agent else 0,
            "verification": self.agent.log if self.agent else [],
            "stop": result.status or str(result.protocol_code),
            "stop_reason": (
                result.certificate.reason
                if result.certificate
                else self.routed.decision.reasonCode
                if result.protocol_code or result.status == "needs_input"
                else result.answer
                if result.status == "insufficient_evidence" and result.answer
                else result.status
            ),
            "objective_order": (
                "confirmed brand/SKU units, distance to soft budget, net quote when minimizing; "
                "initial selection then lexical basket key for ties"
            )
            if self.plan and self.plan.candidates
            else None,
        }
