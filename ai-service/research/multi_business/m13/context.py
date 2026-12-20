"""Apply grounded slot changes to the active chain and leave other chains intact."""

import json
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from time import monotonic

from pydantic import ValidationError

from app.llm_gateway import SENSITIVE
from research.multi_business.baselines.g_model import ModelFailure
from research.multi_business.m12.intent import (
    GROUPS,
    QUANTITY,
    QUOTE_WORDS,
    STOCK_WORDS,
    Slots,
    build_request,
    explicit_volume,
    fold,
    product_name,
    reconcile,
)
from research.multi_business.m12.repair import (
    DELIVERY_QUESTION,
    preserve_requested_scope,
)
from research.multi_business.m12.transport import Stop

CHAINS = dict(zip(("discovery", "purchase", "orders"), GROUPS, strict=True))
ORDER_GOALS = CHAINS["orders"]
QUERY_REFERENCE = re.compile(
    r"\b(chai do|lo do|mon do|lo be|lo lon|loai .*roi|mon .*roi|mon con lai|"
    r"cung mon|giu nguyen|nhu tren|lo cu|chai cu|mon cu|san pham cu|mon vua hoi)\b"
)
PREVIOUS_ORDER = re.compile(r"\b(?:don|kien)\s+(?:(?:lien|ngay)\s+)?(?:truoc|cu)\b")
OTHER_ITEM = re.compile(r"\b(?:mon|chai|lo|san pham) con lai\b")
RETURN = re.compile(r"\b(gui tra|tra lai|duoc tra|du dieu kien tra|tra hang|hoan tra)\b")
DELIVERY_ONLY = re.compile(
    r"\b(chi (?:hoi|kiem tra|xem|can) .*?(?:giao hang|van chuyen|tracking))\b"
)
NO_COUPON = re.compile(r"\b(bo|khong dung|khong ap|huy)\s+(?:ma|coupon|uu dai)\b")
NO_BUDGET = re.compile(r"\b(bo|khong gioi han|khong can)\s+(?:muc chi|ngan sach)\b")
RELATIVE_SIZE = re.compile(r"\b(lon hon|to hon|nho hon|be hon)\b")
STORE = re.compile(r"\b(?:cua hang|chi nhanh|diem|ben|tai)\s+(\w+)\b")
CATALOG_FRAMING = re.compile(r"^(?:(?:dang\s+)?(?:ngam|xem|tim|can|muon|chon)\s+)+")
EXCLUDED = {
    "discovery": {"order", "quantity", "coupon", "budget"},
    "purchase": {"order"},
    "orders": {"store", "quantity", "coupon", "budget"},
}
CHAIN_SLOTS = ("query", "size", "store", "quantity", "coupon", "budget", "order")


def span(text, phrase):
    return bool(phrase and f" {fold(phrase)} " in f" {text} ")


def clean_query(query):
    name = product_name(
        re.split(
            r"\s+(?:trong đó|trong do|của đơn|cua don)\b", query, maxsplit=1, flags=re.IGNORECASE
        )[0]
    )
    if name and (prefix := CATALOG_FRAMING.match(fold(name))):
        return " ".join(name.split()[len(prefix[0].split()) :]) or None
    return name


def invalidate_variant(proposal, prior, text):
    if (
        proposal["query"]
        and prior.get("query")
        and fold(proposal["query"]) != fold(prior["query"])
        and explicit_volume(text) is None
        and proposal.get("size") is None
    ):
        # A new named product requires a size choice unless one was supplied.
        prior.pop("size", None)


@dataclass
class Context:
    """Intent slots per active chain. Backend identity remains in the common executor."""

    plans: dict = field(default_factory=dict)
    last_chain: str | None = None
    order_history: list = field(default_factory=list)
    questions: dict = field(default_factory=dict)

    def active(self, question):
        if question:
            owners = [name for name, slot in self.questions.items() if slot == question]
            if len(owners) == 1:
                return owners[0]
        return self.last_chain

    def view(self, question):
        active = self.active(question)
        return self.plans.get(active, {})

    def apply(self, slots, message, labels, question=None, observations=()):
        text = fold(message)
        active = self.active(question)
        supplied = set(slots.goals)
        if DELIVERY_QUESTION.search(text):
            supplied.add("tracking")
        if RETURN.search(text):
            supplied.add("line")
        if QUOTE_WORDS.search(text):
            supplied.add("total")
            if not STOCK_WORDS.search(text):
                supplied.difference_update(CHAINS["discovery"])
        selected = {name for name, goals in CHAINS.items() if supplied & goals}
        if active and question or not selected and active:
            selected = {active}
        if not selected:
            raise Stop("no_supported_goal")
        if len(selected) > 1 and question is None and active in selected:
            explicit = {
                name
                for name in selected
                if supplied & CHAINS[name]
                and (
                    (name == "orders" and (DELIVERY_QUESTION.search(text) or RETURN.search(text)))
                    or (name == "purchase" and QUOTE_WORDS.search(text))
                    or (name == "discovery" and re.search(r"\b(con|ton kho|co hang)\b", text))
                )
            }
            selected = explicit or {active}
        result = []
        for name, chain_goals in CHAINS.items():
            if name not in selected:
                continue
            prior = dict(self.plans.get(name, {}))
            goals = supplied & chain_goals
            goals |= set(prior.get("goals", ()))
            if name == "orders" and DELIVERY_ONLY.search(text):
                goals = {"tracking"}
            proposal = preserve_requested_scope(
                slots.model_dump(), {"turn": message, "active": prior, "labels": labels}
            )
            proposal["goals"] = sorted(goals)
            for key in EXCLUDED[name]:
                proposal[key] = None
            if proposal["query"]:
                proposal["query"] = clean_query(proposal["query"])
            if prior and question:
                chosen = {"line_size": "size", "candidate": "query"}.get(question, question)
                for key in CHAIN_SLOTS:
                    if key != chosen:
                        proposal[key] = None
            if prior and not question:
                query = proposal["query"]
                if query and (QUERY_REFERENCE.search(fold(query)) or not span(text, query)):
                    proposal["query"] = None
                if explicit_volume(message) is None:
                    proposal["size"] = relative_size(text, prior, observations)
                if not QUANTITY.search(text):
                    proposal["quantity"] = None
                if not span(text, proposal["coupon"]):
                    proposal["coupon"] = None
                if not QUOTE_WORDS.search(text) and not re.search(r"\bchi (?:toi|den)\b", text):
                    proposal["budget"] = None
                if not (
                    proposal["store"]
                    and (
                        len(fold(proposal["store"])) > 1
                        and span(text, proposal["store"])
                        or any(m[1] == fold(proposal["store"]) for m in STORE.finditer(text))
                    )
                ):
                    proposal["store"] = None
                invalidate_variant(proposal, prior, message)
            if name == "orders":
                indicated = [label for label in labels["orders"] if span(text, label)]
                if len(indicated) == 1:
                    proposal["order"] = indicated[0]
                elif len(indicated) > 1:
                    proposal["order"] = prior["order"] = None
                elif PREVIOUS_ORDER.search(text):
                    earlier = next(
                        (
                            order
                            for order in reversed(self.order_history)
                            if order != prior.get("order")
                        ),
                        None,
                    )
                    proposal["order"] = earlier
                    prior.pop("order", None)
                elif prior and not question and not span(text, proposal["order"]):
                    proposal["order"] = None
            proposal["clear_coupon"] = name == "purchase" and bool(NO_COUPON.search(text))
            if proposal["clear_coupon"]:
                proposal["goals"] = [goal for goal in proposal["goals"] if goal != "coupon"]
                prior["goals"] = tuple(goal for goal in prior.get("goals", ()) if goal != "coupon")
            if name == "purchase" and NO_BUDGET.search(text):
                proposal["budget"] = None
                prior.pop("budget", None)
            plans = reconcile(Slots.model_validate(proposal), prior, labels, message=message)
            plan = next((plan for plan in plans if set(plan.goals) <= chain_goals), None)
            if plan is None:
                raise Stop("no_supported_goal")
            if name != "orders" and OTHER_ITEM.search(text) and not proposal["query"]:
                plan = plan.model_copy(update={"ask": "candidate"})
            if (
                name == "orders"
                and plan.order
                and (not self.order_history or self.order_history[-1] != plan.order)
            ):
                self.order_history.append(plan.order)
            self.plans[name] = plan.model_dump(exclude={"ask", "refresh"}, exclude_none=True)
            self.questions[name] = plan.ask
            result.append(plan)
        self.last_chain = (
            active if active in selected else next(iter(selected)) if len(selected) == 1 else None
        )
        return result


def relative_size(text, prior, observations):
    match = RELATIVE_SIZE.search(text)
    current = prior.get("size")
    if not match or not (current and prior.get("query")):
        return None
    sizes = {
        v["volume_ml"]
        for observation in observations
        if observation["tool"] == "detail"
        and observation["status"] == "ok"
        and span(fold(observation["data"]["name"]), prior["query"])
        for v in observation["data"]["variants"]
        if v["active"]
        and v["volume_ml"] is not None
        and (
            v["volume_ml"] > current
            if match[1] in {"lon hon", "to hon"}
            else v["volume_ml"] < current
        )
    }
    if len(sizes) == 1:
        return sizes.pop()
    prior.pop("size", None)
    return None


class ContextPlanner:
    def __init__(self, transport, case, stage, permitted, deadline, *, max_calls=5, context=None):
        self.transport, self.case, self.stage = transport, case, stage
        self.allowed, self.deadline, self.max_calls = frozenset(permitted), deadline, max_calls
        self.state = Context() if context is None else context
        self.contexts, self.sent = [], set()
        self.spend = 0

    def infer(self, messages, labels, question=None, failure=None, observations=()):
        if not messages or any(message not in self.allowed for message in messages):
            raise ModelFailure("unapproved_synthetic_dialogue")
        previous = self.state.view(question)
        turn = messages[-1] if previous or len(messages) == 1 else f"{messages[0]}\n{messages[-1]}"
        for repair in (False, True):
            if self.spend >= self.max_calls or monotonic() >= self.deadline:
                raise ModelFailure("planner_call_budget")
            request = build_request(turn, previous, labels, question, failure, repair)
            wire = json.dumps(request, ensure_ascii=False, sort_keys=True)
            if wire in self.sent:
                raise ModelFailure("repeated_plan_request")
            self.sent.add(wire)
            context = {"at": datetime.now(UTC).isoformat(), "request": request, "repair": repair}
            self.contexts.append(context)
            self.spend += 1
            try:
                raw = self.transport.call(
                    request, case=self.case, stage=self.stage, deadline=self.deadline
                )
                slots = Slots.model_validate_json(raw)
                if any(
                    isinstance(v, str) and SENSITIVE.search(v) for v in slots.model_dump().values()
                ):
                    raise Stop("private_output")
                context["decoded"] = slots.model_dump()
                plans = self.state.apply(slots, messages[-1], labels, question, observations)
                context["applied_plans"] = [p.model_dump(mode="json") for p in plans]
                return plans
            except ValidationError:
                error = Stop("invalid_structure", recoverable=True)
            except Stop as exc:
                error = exc
            context["error"] = str(error)
            if repair or not error.recoverable:
                raise ModelFailure(str(error)) from None
        raise AssertionError("unreachable repair loop")

    def plan(self, context):
        prior = context["previous_plan"]
        plans = self.infer(
            context["messages"],
            context["host_labels"],
            prior.get("ask") if prior else None,
            context["failure"],
            context["observations"],
        )
        if len(plans) != 1:
            raise ModelFailure("scored_episode_requires_one_chain")
        return plans[0]
