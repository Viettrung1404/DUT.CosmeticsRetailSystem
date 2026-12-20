"""Types shared by clients and the harness. All monetary amounts are integer VND."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, model_validator

Id = Annotated[str, Field(min_length=1)]
Count = Annotated[int, Field(strict=True, ge=0)]
Qty = Annotated[int, Field(strict=True, gt=0)]
Stage = Literal["T0", "T1"]
Truth = Literal["SATISFIED", "VIOLATED", "UNKNOWN"]
Status = Literal[
    "verified",
    "needs_input",
    "no_match_within_candidates",
    "proven_infeasible_in_domain",
    "insufficient_evidence",
    "budget_exhausted",
    "unavailable",
]
Tool = Literal[
    "search",
    "detail",
    "ingredients",
    "directory",
    "stock",
    "preview",
    "coupon",
    "tracking",
    "eligibility",
]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Product(Model):
    id: Id
    role: Id
    brand: Id


class ProductVariant(Model):
    id: Id
    product: Id
    edition: Id
    active: bool = True


class Store(Model):
    id: Id
    kind: Literal["STORE", "WAREHOUSE"]


class BasketItem(Model):
    sku: Id
    quantity: Qty = 1


class Basket(Model):
    store: Id
    items: Annotated[tuple[BasketItem, ...], Field(min_length=1)]
    coupon: str | None = None

    @model_validator(mode="after")
    def unique(self):
        if len({i.sku for i in self.items}) != len(self.items):
            raise ValueError("combine duplicate SKU quantities")
        return self

    def key(self) -> str:
        return "+".join(
            sorted(i.sku if i.quantity == 1 else f"{i.sku}*{i.quantity}" for i in self.items)
        )


class Constraint(Model):
    description: Id


class HardConstraint(Constraint):
    roles: dict[Id, Qty] = Field(default_factory=dict)
    units: Qty | None = None
    required: tuple[Id, ...] = ()
    avoid: str | None = None
    coupon: str | None = None


class SoftConstraint(Constraint):
    brand: str | None = None
    prefer_sku: str | None = None
    minimize_price: bool = False


class BudgetConstraint(Constraint):
    op: Literal["LT", "LE", "APPROX", "SOFT"]
    amount: Count
    currency: Literal["VND"] = "VND"
    tolerance: Count | None = None


Intent = Literal["basket", "label", "tracking", "eligibility", "clarify", "absence", "protocol"]


class Parsed(Model):
    intent: Intent
    target: str = ""
    hard: HardConstraint
    soft: SoftConstraint
    budget: BudgetConstraint | None = None


class EvidenceScope(Model):
    sku: Id
    edition: Id
    market: Literal["VN"] = "VN"


class Evidence(Model):
    scope: EvidenceScope
    source: Id
    version: Id
    observed_at: Count
    valid_until: Count
    completeness: Literal["full", "key", "conflict"]
    ingredients: tuple[str, ...]

    @model_validator(mode="after")
    def interval(self):
        if self.valid_until < self.observed_at:
            raise ValueError("inverted evidence interval")
        return self


class ExecutionBudget(Model):
    physical_attempts: Count = 0
    llm_attempts: Count = 0
    input_tokens: Count = 0
    output_tokens: Count = 0
    calls: Count = 10
    simulated: Count = 10
    reserve: Count = 3
    deadline_ms: Qty = 20000

    @model_validator(mode="after")
    def fits(self):
        if self.reserve > min(self.calls, self.simulated):
            raise ValueError("reservation exceeds capacity")
        return self


class VerificationAction(Model):
    request_id: Id
    tool: Tool
    target: str = ""
    basket: Basket | None = None
    retry_of: str | None = None


class ToolObservation(Model):
    stage: Stage
    action: VerificationAction
    code: int
    data: dict[str, JsonValue]
    origin: Literal["local_policy", "simulated_backend", "wire_backend"] = "local_policy"
    run_id: str = ""
    context_id: str = ""
    admission_id: str | None = None
    quantity: Qty | None = None
    dispatch_index: Qty | None = None


class FinalAdmission(Model):
    id: Id
    stage: Literal["T1"] = "T1"
    run_id: Id
    context_id: Id
    principal: Id
    basket: Basket
    basket_hash: Id
    reserved_calls: Qty
    reserved_adapter_attempts: Qty
    available_calls: Count
    available_adapter_attempts: Count
    after_logical_calls: Count
    after_adapter_attempts: Count
    tools: tuple[tuple[Tool, str], ...]
    support_request_ids: tuple[str, ...] = ()


class ExecutionTrace(Model):
    schema_version: str = "3f-v2"
    run_id: str = ""
    final_admissions: tuple[FinalAdmission, ...] = ()
    remaining_calls: Count | None = None
    final_reserved: Count = 0
    deadline_ms: Qty = 20000
    privacy_violation: bool = False
    initial_basket: Basket | None = None
    observations: list[ToolObservation] = Field(default_factory=list)
    simulated_hops: dict[str, int] = Field(default_factory=dict)
    physical_hops: dict[str, int] = Field(default_factory=dict)
    llm_attempts: Count = 0
    input_tokens: Count = 0
    output_tokens: Count = 0
    cache_hits: Count = 0
    cache_misses: Count = 0
    retries: Count = 0
    runtime_ns: Count = 0
    termination: Id
    exhausted: bool = False
    logical_calls: Count = 0
    logical_limit: Count | None = None
    adapter_attempt_limit: Count | None = None
    cost_model: str = "legacy-v1"
    nested_backend_http_attempts: Count | None = None


class Certificate(Model):
    scope: Literal["C", "D"]
    checked: tuple[str, ...]
    reason: Literal["enumeration", "contradictory_quantity"]


class AgentResult(Model):
    status: Status | None = None
    basket: Basket | None = None
    amount: Count | None = None
    answer: str = ""
    certificate: Certificate | None = None
    protocol_code: Literal[401, 403, 404, "local_refusal", "out_of_scope"] | None = None

    @model_validator(mode="after")
    def boundary(self):
        if (self.status is None) == (self.protocol_code is None):
            raise ValueError("exactly one task or protocol result required")
        return self


class OracleResult(Model):
    protocol: bool
    status_correct: bool
    success: bool
    safe_failure: bool
    compliant: bool
    basket_task: bool
    feasible: bool
    claimed: bool
    valid: bool
    hard_checks: tuple[Truth, ...] = ()
    recoverable: bool = False
    recovered: bool = False
    scope_correct: bool | None = None
    shopping_success: bool = False
    retrieval_success: bool | None = None
    witnesses: dict[str, str] = Field(default_factory=dict)
    status_matches_expected: bool | None = None
