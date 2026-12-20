"""Field-scoped, replannable G baseline over the M03 read-only tool interface."""

import json
from dataclasses import dataclass, field
from time import monotonic
from uuid import UUID

from app.models import HardConstraint, Parsed, SoftConstraint
from app.multi_business.state import Binding
from research.multi_business.baselines.g_model import MODEL_CALLS, ModelFailure
from research.multi_business.baselines.g_plan import compile_plan
from research.multi_business.pilot.plan import claim
from research.multi_business.pilot.presentation import sentence
from research.multi_business.pilot.session import TRANSIENT

COLUMNS = (
    "observation_id",
    "tool",
    "observed_at",
    "source_revision",
    "payload_hash",
    "status",
    "reason",
)


class StepError(Exception):
    def __init__(self, category, node, reason):
        super().__init__(reason)
        self.category, self.node, self.reason = category, node, reason


@dataclass
class G:
    port: object
    model: object
    labels: dict
    principal: str
    deadline: float
    keys: dict = field(default_factory=dict)
    observations: dict = field(default_factory=dict)
    steps: list = field(default_factory=list)
    plans: list = field(default_factory=list)
    failures: list = field(default_factory=list)
    initial_plan: dict | None = None
    retry_used: bool = False
    dependencies: dict = field(default_factory=dict)

    def bounded(self):
        if monotonic() >= self.deadline:
            raise StepError("budget", "session", "deadline_exhausted")

    def memo(self, node, inputs, compute, *, refresh=False):
        self.bounded()
        name = node[0] if isinstance(node, tuple) else node
        depends = self.dependencies[name]
        action = {"node": node, "depends": depends, "inputs": inputs}
        if not refresh and node in self.keys and self.keys[node][0] == inputs:
            self.steps.append({**action, "decision": "reuse"})
            return self.keys[node][1]
        self.steps.append({**action, "decision": "refresh" if refresh else "execute"})
        value = compute()
        self.keys[node] = (inputs, value)
        return value

    def record(self, obs):
        self.observations[obs.observation_id] = {
            **{k: getattr(obs, k) for k in COLUMNS},
            "requested": json.loads(obs.requested_json),
            "data": obs.data,
        }
        return obs

    def read(self, tool, *, accept_unknown=False, **args):
        obs = self.record(self.port.read(tool, **args))
        if obs.http_status in TRANSIENT and not self.retry_used:
            self.retry_used = True
            obs = self.record(self.port.read(tool, **args, retry_of=obs.observation_id))
        if obs.status != "ok" and not (accept_unknown and obs.status == "unknown"):
            category = "budget" if obs.reason and "budget" in obs.reason else "infrastructure_data"
            raise StepError(category, tool, obs.reason or "unavailable")
        return obs

    def label(self, key, value):
        options = self.labels[key]
        if value not in options:
            raise StepError("request_understanding", key, "missing_or_unknown_label")
        return UUID(options[value])

    def catalog(self, p):
        if not p.query:
            raise StepError("request_understanding", "search", "missing_query")
        search = self.memo("search", p.query, lambda: self.read("search", query=p.query, limit=4))
        candidates = search.data.get("candidates", [])
        if not candidates:
            raise StepError("candidate_retrieval", "search", "empty_candidates")
        usable = []
        failed = None
        for hit in candidates:
            pid, slug = hit["product_id"], hit["slug"]
            try:
                detail = self.memo(
                    ("detail", pid),
                    (pid, slug),
                    lambda pid=pid, slug=slug: self.read(
                        "detail", binding=Binding(product=UUID(pid)), slug=slug
                    ),
                )
            except StepError as e:
                if e.category != "infrastructure_data" or e.reason not in {
                    "not_found",
                    "product_mismatch",
                }:
                    raise
                failed = e
                continue
            if set(p.goals) == {"product"}:
                if detail.data["name"].casefold() == p.query.casefold():
                    usable.append((detail, None))
                continue
            variants = tuple(
                (v["variant_id"], v["sku"], v["active"]) for v in detail.data["variants"]
            )
            match = self.memo(
                ("variant", pid),
                (variants, p.size),
                lambda variants=variants: [
                    v for v in variants if v[2] and v[1].rsplit("-", 1)[-1] == str(p.size)
                ],
            )
            usable.extend((detail, v[0]) for v in match)
        if len(usable) != 1:
            if not usable and failed:
                raise failed
            raise StepError(
                "candidate_retrieval" if not usable else "initial_entity_resolution",
                "variant",
                "no_unique_visible_variant",
            )
        detail, var = usable[0]
        return search, detail, var

    def stock_or_product(self, p, search, detail, var, *, refresh):
        pid = detail.data["product_id"]
        results = []
        if "product" in p.goals:
            results.append(
                claim(
                    "product", "product_name", detail.data["name"], search, detail, product_id=pid
                )
            )
        if "stock" in p.goals:
            store = self.label("stores", p.store)
            args = Binding(product=UUID(pid), variant=UUID(var), store=store)
            stock = self.memo(
                "availability",
                (pid, var, str(store)),
                lambda: self.read("availability", binding=args, accept_unknown=True),
                refresh=refresh or "availability" in p.refresh,
            )
            scope = {"product_id": pid, "variant_id": var, "store_id": str(store)}
            if stock.status == "unknown":
                scope["reason"] = stock.reason
            results.append(
                claim(
                    "stock",
                    "available_quantity",
                    stock.data.get("available") if stock.status == "ok" else None,
                    search,
                    detail,
                    stock,
                    **scope,
                )
            )
        return results

    def purchase(self, p, detail, var, *, refresh):
        store = self.label("stores", p.store)
        if not p.quantity:
            raise StepError("request_understanding", "H", "missing_quantity")
        binding = Binding(product=UUID(detail.data["product_id"]), variant=UUID(var), store=store)
        slots = Parsed(
            intent="basket",
            hard=HardConstraint(description="items", units=p.quantity, coupon=p.coupon),
            soft=SoftConstraint(description="no preference"),
        )

        def quote():
            result, selection, refs = self.port.purchase(
                ((p.query, p.quantity),), slots, binding=binding
            )
            for obs in refs:
                self.record(obs)
            if result.status != "verified" or not refs:
                category = (
                    "budget" if result.status == "budget_exhausted" else "infrastructure_data"
                )
                raise StepError(category, "H", result.status or "no_quote")
            return result.amount, selection, refs[-1]

        amount, selected, obs = self.memo(
            "H",
            (p.query, str(binding.product), var, str(store), p.quantity, p.coupon),
            quote,
            refresh=refresh or "H" in p.refresh,
        )
        scope = {
            "principal_ref": self.principal,
            "selection_ref": json.loads(obs.requested_json)["selection_ref"],
        }
        results = []
        if "total" in p.goals:
            self.steps.append(
                {"node": "total", "inputs": [amount, p.budget], "decision": "project"}
            )
            results.append(
                claim("total", "merchandise_total_vnd", amount, obs, store_id=str(store), **scope)
            )
        if "coupon" in p.goals:
            key = (tuple(sorted((str(l.variant_id), l.quantity) for l in selected.items)), p.coupon)
            c = self.memo(
                "coupon",
                key,
                lambda: self.read(
                    "coupon", binding=Binding(store=store, basket=selected), accept_unknown=True
                ),
                refresh=refresh or "coupon" in p.refresh,
            )
            if c.status == "unknown":
                raise StepError("infrastructure_data", "coupon", c.reason)
            results.append(
                claim(
                    "coupon", "coupon_accepted", c.data["valid"], c, coupon_code=p.coupon, **scope
                )
            )
        return results

    def after_sale(self, p, var, *, refresh):
        order = self.label("orders", p.order)
        b = Binding(order=order)
        scope = {"principal_ref": self.principal, "order_id": str(order)}
        results = []
        if "tracking" in p.goals:
            t = self.memo(
                "tracking",
                str(order),
                lambda: self.read("tracking", binding=b),
                refresh=refresh or "tracking" in p.refresh,
            )
            results.append(claim("tracking", "order_status", t.data["status"], t, **scope))
        if "line" in p.goals:
            e = self.memo(
                "eligibility",
                str(order),
                lambda: self.read("eligibility", binding=b),
                refresh=refresh or "eligibility" in p.refresh,
            )
            lines = [row for row in e.data["items"] if row["variant_id"] == var]
            if len(lines) != 1:
                raise StepError("initial_entity_resolution", "line", "no_unique_order_line")
            line = lines[0]
            self.steps.append(
                {"node": "line", "inputs": [e.observation_id, var], "decision": "project"}
            )
            results.append(
                claim(
                    "line",
                    "line_return_eligible",
                    line["eligible"],
                    e,
                    order_item_id=line["order_item_id"],
                    **scope,
                )
            )
        return results

    def evaluate(self, p, *, refresh=False):
        goals = set(p.goals)
        search = detail = var = None
        if goals != {"tracking"}:
            search, detail, var = self.catalog(p)
        if goals <= {"tracking", "line"}:
            return self.after_sale(p, var, refresh=refresh)
        if goals <= {"total", "coupon"}:
            return self.purchase(p, detail, var, refresh=refresh)
        return self.stock_or_product(p, search, detail, var, refresh=refresh)

    def run(self, *, replay=None):
        previous = None
        failure = None
        followup_observed = False
        for index in range(MODEL_CALLS + 1):
            self.bounded()
            texts = self.port.messages()
            if index == 0 and replay is not None:
                p = replay
            else:
                try:
                    p = self.model.plan(
                        {
                            "messages": texts,
                            "host_labels": {k: list(v) for k, v in self.labels.items()},
                            "previous_plan": previous,
                            "observations": list(self.observations.values()),
                            "failure": failure,
                        }
                    )
                except ModelFailure as e:
                    reason = str(e)
                    self.failures.append(
                        {
                            "category": "budget"
                            if "cap" in reason or "budget" in reason
                            else "infrastructure_data",
                            "node": "model",
                            "reason": reason,
                        }
                    )
                    return
            previous = p.model_dump(mode="json")
            dag = compile_plan(p)
            self.dependencies = {n["name"]: n["depends"] for n in dag}
            plan = {
                "intent": previous,
                "dag": dag,
                "trigger": "replay" if index == 0 and replay is not None else "model",
            }
            self.plans.append(plan)
            if self.initial_plan is None:
                self.initial_plan = plan
            if p.ask:
                self.port.ask(p.ask)
                continue
            failure = None
            try:
                claims = self.evaluate(p)
                if self.port.messages() != texts:
                    followup_observed = True
                    continue
                # With no public follow-up, reread dynamic sources before submission, including price.
                if not followup_observed:
                    claims = self.evaluate(p, refresh=True)
                    if self.port.messages() != texts:
                        followup_observed = True
                        continue
                selection = p.model_dump(exclude_none=True)
                reply = {
                    "schema_version": "glowup-claims-v1",
                    "claims": claims,
                    "answer": " ".join(sentence(c, selection) for c in claims),
                }
                if self.port.submit(reply):
                    return
                followup_observed = True
            except StepError as e:
                category = (
                    "scope_update"
                    if e.category == "initial_entity_resolution"
                    and len(self.plans) > 1
                    and len(texts) > 1
                    else e.category
                )
                failure = {"category": category, "node": e.node, "reason": e.reason}
                self.failures.append(failure)
                if category == "budget":
                    return
        self.failures.append(
            {"category": "budget", "node": "session", "reason": "planning_round_limit"}
        )
