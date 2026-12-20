"""Public offline-ready agent boundary. Hosts supply authenticated context and bounded read ports."""

import re
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from time import perf_counter_ns, time_ns
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context
from pydantic import Field, ValidationError

from app.execution_contract import basket_hash, identity
from app.executor import BudgetExhausted, Ledger, ReadExecutor
from app.llm_gateway import Gateway, GatewayError, TurnRequest
from app.models import (
    AgentResult,
    Basket,
    Certificate,
    ExecutionBudget,
    HardConstraint,
    Id,
    Model,
    Parsed,
    SoftConstraint,
    Status,
)
from app.routing_planning import (
    QUESTIONS,
    CandidatePool,
    PlannerConfig,
    PublicCatalog,
    RouteDecision,
    RoutedTask,
    TaskContext,
    TaskExecution,
    canonical,
    confirm_slots,
    preflight_route,
    route_task,
)
from app.run_store import RunConflict, RunStore

RUNTIME_VERSION = "4e-runtime-v1"


class Session(Model):
    """Passed by the authenticated host, outside raw user/model input."""

    owner: Id
    conversation: Id
    context: TaskContext

    @property
    def binding(self):
        return (
            identity(self.owner),
            identity(self.conversation),
            identity(self.context.model_dump(mode="json")),
        )


@dataclass(frozen=True)
class TaskInput:
    text: str
    catalog: PublicCatalog
    pool: CandidatePool
    slots: Parsed | None = None
    public_sku: str | None = None

    def digest(self, config_hash):
        return identity(
            config_hash,
            self.text,
            self.catalog.model_dump(mode="json"),
            self.pool.model_dump(mode="json"),
            self.slots.model_dump(mode="json") if self.slots else None,
            self.public_sku,
        )


class EvidenceLink(Model):
    evidenceId: Id
    tool: Id
    scope: dict
    observedAt: int | str
    version: str | None = None
    sourceObservedAt: int | str | None = None


class RuntimeReply(Model):
    runId: str | None = None
    status: Status
    reasonCode: Id
    scope: dict = Field(default_factory=dict)
    unresolved: tuple[str, ...] = ()
    budgetUsed: dict = Field(default_factory=dict)
    evidence: tuple[EvidenceLink, ...] = ()
    basket: Basket | None = None
    amount: int | None = None
    answer: str = ""
    certificate: Certificate | None = None
    challenge: str | None = Field(default=None, repr=False)
    planHash: str | None = None


@dataclass
class Work:
    session: Session
    task: TaskInput
    run: str
    deadline: int
    revision: int
    ledger: Ledger
    reader: Callable[[Ledger], ReadExecutor]
    transitions: list[tuple[str, str]] = field(default_factory=list)
    repairs: int = 0
    confirmed_llm_usage: list[int] = field(default_factory=lambda: [0, 0])
    evidence_times: dict = field(default_factory=dict)
    routed: object = None
    execution: TaskExecution | None = None
    result: AgentResult | None = None

    def meters(self):
        ledger = self.ledger
        return {
            "logical": ledger.simulated,
            "estimatedAdapterAttempts": ledger.adapter_attempts,
            "physicalAttemptsByHop": dict(ledger.physical),
            "replayedHttpAttemptsByHop": dict(ledger.replayed),
            "llmAttempts": ledger.llm,
            "inputTokensCharged": ledger.tokens_in,
            "outputTokensCharged": ledger.tokens_out,
            "confirmedLlmUsage": list(self.confirmed_llm_usage),
            "retries": ledger.retries,
            "repairs": self.repairs,
            "finalAdmissions": len(ledger.admissions),
        }


class Flow(TypedDict):
    work: Work


def apply_answer(task, answers, questions):
    """Only exact fields corresponding to the outstanding clarification may be updated."""
    if not answers or not answers.keys() <= set(questions):
        raise RunConflict("answer_outside_question")
    slots = task.slots
    if set(answers) in ({"intent"}, {"confirmation"}):
        replacement = Parsed.model_validate(answers[next(iter(answers))])
        if slots is not None and replacement.model_dump(exclude={"intent"}) != slots.model_dump(
            exclude={"intent"}
        ):
            raise RunConflict("answer_outside_question")
        return replace(task, slots=replacement)
    if slots is None:
        if answers == {"order_intent": "tracking"} or answers == {"order_intent": "eligibility"}:
            return replace(
                task,
                slots=Parsed(
                    intent=answers["order_intent"],
                    hard=HardConstraint(description="confirmed order read"),
                    soft=SoftConstraint(description="none"),
                ),
            )
        raise RunConflict("confirmed_slots_required")
    updates = {}
    for key, value in answers.items():
        if key == "role":
            updates.setdefault("hard", {})["roles"] = value
        elif key == "quantity":
            updates.setdefault("hard", {})["units"] = value
        elif (
            key == "role_or_sku"
            and isinstance(value, dict)
            and set(value) in ({"roles"}, {"required"})
        ):
            updates.setdefault("hard", {}).update(value)
        elif key == "sku" and slots.intent in ("label", "absence"):
            updates["target"] = value
        elif key == "sku":
            updates.setdefault("hard", {})["required"] = (value,)
        elif key == "ingredient":
            updates.setdefault("hard", {})["avoid"] = value
        elif key == "budget":
            updates["budget"] = value
        elif key == "budget_tolerance":
            updates["budget"] = {"tolerance": value}
        elif key == "order_intent" and value in ("tracking", "eligibility"):
            updates["intent"] = value
        else:
            # Store/order selection changes server scope and is an explicit new run.
            raise RunConflict("new_scope_requires_new_run")
    if slots.intent == "clarify" and "hard" in updates:
        updates["intent"] = "basket"
    return replace(task, slots=confirm_slots(slots, updates))


class AgentRuntime:
    def __init__(
        self,
        store: RunStore,
        *,
        config: PlannerConfig,
        limits: ExecutionBudget,
        fit: dict,
        model=None,
        gateway: Gateway | None = None,
        clock=time_ns,
        challenge_ttl_s=300,
    ):
        if challenge_ttl_s <= 0:
            raise ValueError("invalid challenge TTL")
        self.store, self.config, self.limits, self.fit = store, config, limits, fit
        self.model, self.gateway, self.clock = model, gateway, clock
        self.challenge_ns = challenge_ttl_s * 1_000_000_000
        gateway_scope = (
            (
                gateway.mode,
                gateway.capability.model_dump(mode="json"),
                gateway.quota.limits.model_dump(mode="json"),
            )
            if gateway
            else None
        )
        self.config_hash = identity(
            RUNTIME_VERSION,
            config.model_dump(),
            limits.model_dump(),
            fit,
            model,
            gateway_scope,
        )
        self.graph = (
            StateGraph(Flow)
            .add_node("authority_privacy", self._authority)
            .add_node("routing", self._route)
            .add_node("planning", self._prepare)
            .add_node("execution", self._execute)
            .add_edge(START, "authority_privacy")
            .add_edge("authority_privacy", "routing")
            .add_edge("routing", "planning")
            .add_edge("planning", "execution")
            .add_edge("execution", END)
            .compile()
        )

    @staticmethod
    def _refusal(error):
        return RuntimeReply(status="unavailable", reasonCode=str(error))

    def start(self, session: Session, request_id: str, task: TaskInput, reader, *, audit=None):
        if not request_id:
            return self._refusal("request_id_required")
        now = self.clock()
        deadline = now + self.limits.deadline_ms * 1_000_000
        try:
            run = self.store.start(
                session.binding, identity(request_id), task.digest(self.config_hash), deadline
            )
        except RunConflict as error:
            return self._refusal(error)
        return self._invoke(session, task, run, deadline, 0, {}, reader, audit)

    def resume(
        self,
        session: Session,
        request_id: str,
        run: str,
        previous: TaskInput,
        challenge: str,
        plan_hash: str,
        answers: dict,
        reader,
        *,
        audit=None,
    ):
        if not request_id:
            return self._refusal("request_id_required")
        current = previous.digest(self.config_hash)
        if current != plan_hash:
            return self._refusal("run_context_changed")

        def validate(questions):
            updated = apply_answer(previous, answers, questions)
            if updated == previous:
                raise RunConflict("answer_no_progress")
            return updated, updated.digest(self.config_hash)

        try:
            updated, deadline, revision, state = self.store.resume(
                session.binding,
                identity(request_id),
                run,
                current,
                challenge,
                self.clock(),
                validate,
            )
        except ValidationError:
            return self._refusal("invalid_answer")
        except RunConflict as error:
            return self._refusal(error)
        return self._invoke(session, updated, run, deadline, revision, state, reader, audit)

    def _invoke(self, session, task, run, deadline, revision, state, reader, audit):
        # Only the pre-tool boundary can be resumed. An in-flight/repaired run is quarantined.
        if state.get("logical", 0) or state.get("repairs", 0):
            self.store.close(run)
            return self._refusal("unsafe_resume_boundary")
        ledger = Ledger(self.limits, clock=self.clock)
        ledger.start = deadline - self.limits.deadline_ms * 1_000_000
        ledger.run_id = run
        ledger.llm = state.get("llmAttempts", 0)
        ledger.tokens_in = state.get("inputTokensCharged", 0)
        ledger.tokens_out = state.get("outputTokensCharged", 0)
        ledger.physical.update(state.get("physicalAttemptsByHop", {}))
        ledger.replayed.update(state.get("replayedHttpAttemptsByHop", {}))
        ledger.retries = state.get("retries", 0)
        work = Work(session, task, run, deadline, revision, ledger, reader)
        work.confirmed_llm_usage[:] = state.get("confirmedLlmUsage", [0, 0])
        ledger.on_meter = lambda: self.store.meters(run, work.meters())
        if revision:
            work.transitions.append(("resume", "challenge_consumed_fresh_evidence"))
        started = perf_counter_ns()
        try:
            with tracing_context(enabled=False):
                self.graph.invoke({"work": work}, config={"recursion_limit": 12})
        except BudgetExhausted:
            work.result = AgentResult(status="budget_exhausted")
            work.transitions.append(("stop", "deadline_or_cap"))
        except TimeoutError, OSError:
            work.result = AgentResult(status="unavailable")
            work.transitions.append(("stop", "dependency_unavailable"))
        reply = self._respond(work)
        if audit is not None:
            trace = ledger.finish(
                work.result.status or str(work.result.protocol_code), perf_counter_ns() - started
            )
            if work.execution and work.execution.agent:
                a = work.execution.agent
                trace = trace.model_copy(update={"cache_hits": a.hits, "initial_basket": a.initial})
            audited_result = work.result
            if any(
                o.origin == "wire_backend" and o.action.tool in ("tracking", "eligibility")
                for o in trace.observations
            ):
                audited_result = work.result.model_copy(update={"answer": ""})
                trace = trace.model_copy(
                    update={
                        "observations": [
                            o.model_copy(
                                update={
                                    "action": o.action.model_copy(update={"target": "[redacted]"}),
                                    "data": {},
                                }
                            )
                            if o.action.tool in ("tracking", "eligibility")
                            else o
                            for o in trace.observations
                        ],
                    }
                )
            audit(audited_result, trace, tuple(work.transitions))
        return reply

    def _authority(self, state):
        work = state["work"]
        work.transitions.append(("authority", "host_session_bound"))
        work.transitions.append(("privacy", "catalog_ids_only"))
        if not work.ledger.capacity().deadline_open:
            work.ledger.stop_for_reserve()
        return state

    def _proposal(self, work):
        key = canonical(work.task.public_sku or "", work.task.catalog.skus)
        if not self.gateway or not key or not re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", key):
            return None
        request = TurnRequest(
            task="public_slots",
            system="Propose typed public catalog slots only.",
            input=f"Public SKU {key}",
            max_output=min(self.gateway.capability.output_limit, 256),
            data_class="synthetic_public",
        )
        ledger = work.ledger

        def admit(incoming, output, is_retry):
            ledger.record_external_attempt(
                f"llm-{ledger.llm + 1}",
                "gateway_to_provider",
                is_llm=True,
                input_tokens=incoming,
                output_tokens=output,
                retry=is_retry,
                physical=self.gateway.mode == "live",
            )

        def settle(usage, incoming, output):
            work.confirmed_llm_usage[0] += usage.input_tokens
            work.confirmed_llm_usage[1] += usage.output_tokens
            ledger.tokens_in += usage.input_tokens - incoming
            ledger.tokens_out += usage.output_tokens - output
            ledger.on_meter()
            if (
                ledger.tokens_in > self.limits.input_tokens
                or ledger.tokens_out > self.limits.output_tokens
            ):
                ledger.stop_for_reserve()

        try:
            from app.slot_wire import call_slots

            return call_slots(
                self.gateway,
                request,
                expected_store=work.session.context.store,
                before_attempt=admit,
                usage_observer=settle,
                remaining_seconds=lambda: (work.deadline - self.clock()) / 1e9,
            )
        except GatewayError as exc:
            reason = str(exc)
            code = reason if re.fullmatch(r"[a-z0-9_]{1,60}", reason) else "gateway_error"
            work.transitions.append(("provider", f"{code}_local_clarification"))
            return None

    def _route(self, state):
        work = state["work"]
        task, context = work.task, work.session.context
        routed = preflight_route(task.text, context)
        if routed is None:
            proposal = (
                self._proposal(work) if task.slots is None and not context.selected_order else None
            )
            if context.selected_order and task.slots is None:
                routed = RoutedTask(
                    RouteDecision(
                        route="clarify",
                        reasonCode="confirm_order_intent",
                        questions=("order_intent",),
                    )
                )
            else:
                routed = route_task(
                    task.text, context, task.catalog, confirmed=task.slots, proposal=proposal
                )
        work.routed = routed
        work.transitions.append(("routing", routed.decision.reasonCode))
        return state

    def _prepare(self, state):
        work = state["work"]
        if work.routed.decision.route == "clarify" and self.config.mode == "router":
            work.result = AgentResult(
                status="needs_input", answer=",".join(work.routed.decision.questions)
            )
            return state
        if work.routed.decision.route == "refuse":
            reason = work.routed.decision.reasonCode
            work.result = AgentResult(
                protocol_code="out_of_scope"
                if reason in ("mutation_out_of_scope", "out_of_scope")
                else "local_refusal"
            )
            return state
        task, ledger = work.task, work.ledger
        if work.routed.decision.route != "plan":
            ledger.reserved = 0
        port = work.reader(ledger)
        context = work.session.context
        bound_store = canonical(context.store, task.catalog.stores) or context.store
        port.assert_bound(
            ledger,
            context.model_copy(update={"store": bound_store}),
            (b.key() for b in task.pool.candidates[: task.pool.k]),
        )

        def read(action, *, final=False):
            observed = port.call(action, final=final)
            work.evidence_times[observed.action.request_id] = self.clock()
            work.transitions.append(("tool", f"{action.tool}:{observed.code}"))
            return observed

        def final(basket):
            port.begin_final(basket)
            work.transitions.append(("verification", "final_admitted"))

        def repair():
            work.repairs += 1
            ledger.on_meter()
            work.transitions.append(("repair", "replacement_screened"))

        work.execution = TaskExecution(
            task.text,
            work.session.context,
            task.catalog,
            work.routed,
            task.pool,
            self.config,
            self.fit,
            read,
            final,
            capacity=port.capacity,
            reserve_repair=lambda: setattr(ledger, "reserved", self.limits.reserve),
            budget_stop=ledger.stop_for_reserve,
            model=self.model,
            on_repair=repair,
            strict_repair=True,
        )
        work.transitions.append(
            ("planning", "finite_plan" if work.execution.plan_admitted else "direct_read")
        )
        work.execution.start(0)
        port.advance()
        return state

    def _execute(self, state):
        work = state["work"]
        if work.result is None:
            work.result = work.execution.finish(1)
        return state

    def _respond(self, work):
        result = work.result
        decision = work.routed.decision if work.routed else None
        status = result.status or "insufficient_evidence"
        reason = (
            f"authorization_{result.protocol_code}"
            if isinstance(result.protocol_code, int)
            else decision.reasonCode
            if status == "needs_input" or result.protocol_code
            else result.certificate.reason
            if result.certificate
            else result.answer
            if status == "insufficient_evidence" and result.answer
            else status
        )
        if self.clock() >= work.deadline and status in ("verified", "needs_input"):
            work.result = result = AgentResult(status="budget_exhausted")
            work.ledger.exhausted = True
            reason = status = "budget_exhausted"
        plan = work.execution.trace(result) if work.execution else {}
        links = evidence_links(work) if status == "verified" or result.certificate else ()
        token = None
        pending = decision.questions if status == "needs_input" else ()
        if pending and work.revision < 2 and self.clock() < work.deadline:
            token = self.store.pause(
                work.run, pending, min(work.deadline, self.clock() + self.challenge_ns)
            )
            work.transitions.append(("clarification", "checkpoint_waiting"))
        else:
            if pending and work.revision >= 2:
                reason = "clarification_limit"
            self.store.close(work.run)
        work.transitions.append(("terminal", reason))
        unresolved = pending or (
            tuple(
                sorted(
                    {
                        name
                        for states in plan.get("observed_predicates", {}).values()
                        for name, value in states.items()
                        if value == "UNKNOWN"
                    }
                )
            )
            if status in ("insufficient_evidence", "unavailable", "budget_exhausted")
            else ()
        )
        if not unresolved and status == "insufficient_evidence" and decision:
            unresolved = {
                "lookup": ("scoped_ingredient_evidence",),
                "plan": ("basket_feasibility",),
                "after_sales": ("authorized_order_evidence",),
            }.get(decision.route, ())
        return RuntimeReply(
            runId=work.run,
            status=status,
            reasonCode=reason,
            unresolved=unresolved,
            scope={
                "C": plan.get("C", []),
                "D": plan.get("D"),
                "K": plan.get("K"),
                "proof": plan.get("certificate_binding"),
                "revision": work.revision,
                "runtimeVersion": RUNTIME_VERSION,
                "configHash": self.config_hash,
                "policy": self.config.policy,
                "route": decision.route if decision else None,
            },
            budgetUsed=work.meters(),
            evidence=links,
            basket=result.basket,
            amount=result.amount,
            answer=" ".join(QUESTIONS[key] for key in pending) if pending else result.answer,
            certificate=result.certificate,
            challenge=token,
            planHash=work.task.digest(self.config_hash) if token else None,
        )


def evidence_links(work):
    result, observations = work.result, work.ledger.observations
    if result.basket:
        latest = work.ledger.admissions[-1]
        supported = set(latest.support_request_ids)
        selected = [
            o
            for o in observations
            if o.code == 200
            and (
                o.admission_id == latest.id
                or o.action.request_id in supported
                and o.action.tool in ("directory", "detail", "ingredients")
            )
        ]
    elif result.certificate:
        selected = [
            o
            for o in observations
            if o.code == 200
            and o.stage == "T1"
            and o.action.tool in ("detail", "ingredients", "preview", "stock")
        ]
    else:
        selected = [
            o
            for o in observations
            if o.code == 200 and o.action.tool in ("ingredients", "tracking", "eligibility")
        ]
    # Last admissible evidence per scope/tool is what the current decision can cite.
    latest_by_key = {
        (o.action.tool, basket_hash(o.action.basket) if o.action.basket else o.action.target): o
        for o in selected
    }
    return tuple(
        EvidenceLink(
            evidenceId=identity(work.ledger.run_id, o.action.request_id),
            tool=o.action.tool,
            scope={
                "store": work.session.context.store,
                "principalScope": work.session.binding[2],
                "basketHash": latest.basket_hash
                if result.basket
                else (basket_hash(o.action.basket) if o.action.basket else None),
                "sku": o.action.target
                if o.action.tool in ("stock", "detail", "ingredients")
                else None,
                "quantity": o.quantity,
                "market": o.data.get("scope", {}).get("market"),
                "edition": o.data.get("scope", {}).get("edition"),
            },
            observedAt=work.evidence_times[o.action.request_id],
            sourceObservedAt=o.data.get("observed_at")
            if o.action.tool in ("ingredients", "preview")
            else None,
            version=o.data.get("version"),
        )
        for o in latest_by_key.values()
    )
