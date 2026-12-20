"""Entry points for discovery, basket verification and after-sales in one dialogue."""

from dataclasses import dataclass
from itertools import islice, product
from uuid import UUID, uuid4

from app.backend_contracts import Line, Selection
from app.executor import BudgetExhausted, Ledger, ReadExecutor
from app.models import AgentResult, Basket, BasketItem, ExecutionBudget, Parsed
from app.multi_business.state import Binding
from app.routing_planning import (
    CandidatePool,
    PlannerConfig,
    PublicCatalog,
    RouteDecision,
    RoutedTask,
    TaskContext,
    TaskExecution,
)


@dataclass(frozen=True)
class Choice:
    binding: Binding
    slug: str


@dataclass(frozen=True)
class Candidates:
    choices: tuple[Choice, ...]
    observations: tuple
    partial: bool


class Workflow:
    def __init__(self, tools, fit):
        self.tools, self.fit = tools, fit
        self.basket_runs = {}

    def _retrieve(self, goal, query, limit, revision):
        search = self.tools.read(
            goal, "search", binding=Binding(), query=query, limit=limit, expected_revision=revision
        )
        reads = [search]
        choices = []
        partial = search.status != "ok"
        for hit in search.data.get("candidates", []):
            b = Binding(product=UUID(hit["product_id"]))
            detail = self.tools.read(
                goal, "detail", binding=b, slug=hit["slug"], expected_revision=revision
            )
            reads.append(detail)
            if detail.status != "ok":
                partial = True
                continue
            for v in detail.data["variants"]:
                if v["active"]:
                    choices.append(
                        Choice(
                            Binding(product=b.product, variant=UUID(v["variant_id"]), sku=v["sku"]),
                            hit["slug"],
                        )
                    )
        return Candidates(tuple(choices), tuple(reads), partial)

    def discover(self, goal, query, *, limit=4):
        g = self.tools.dialogue.goal(goal)
        found = self._retrieve(goal, query, limit, g.revision)
        reads = list(found.observations)
        for c in found.choices:
            if g.selected.variant and c.binding.variant != g.selected.variant:
                continue
            if g.selected.product and c.binding.product != g.selected.product:
                continue
            if g.selected.store:
                b = Binding(
                    product=c.binding.product,
                    variant=c.binding.variant,
                    sku=c.binding.sku,
                    store=g.selected.store,
                )
                reads.append(
                    self.tools.read(goal, "availability", binding=b, expected_revision=g.revision)
                )
        matched = any(
            (not g.selected.variant or c.binding.variant == g.selected.variant)
            and (not g.selected.product or c.binding.product == g.selected.product)
            for c in found.choices
        )
        complete = (
            not found.partial
            and all(r.status == "ok" for r in reads)
            and (matched or not (g.selected.product or g.selected.variant))
        )
        self.tools.dialogue.finish(
            goal,
            g.revision,
            "complete" if complete else "unknown",
            [r.observation_id for r in reads if r.status == "ok"],
            seen=[c.binding for c in found.choices],
        )
        return Candidates(found.choices, tuple(reads), not complete)

    def after_sale(self, goal):
        g = self.tools.dialogue.goal(goal)
        if not g.selected.order:
            self.tools.dialogue.finish(
                goal, g.revision, "needs_input", question="Bạn muốn hỏi đơn nào?"
            )
            return ()
        # Pin the same selection for both observations, even if another turn arrives.
        reads = tuple(
            self.tools.read(goal, op, binding=g.selected, expected_revision=g.revision)
            for op in ("tracking", "eligibility")
        )
        status = "complete" if all(r.status == "ok" for r in reads) else "unknown"
        question = None
        if status == "complete" and not g.selected.line:
            status, question = "needs_input", "Bạn muốn kiểm tra điều kiện trả của dòng hàng nào?"
        self.tools.dialogue.finish(
            goal,
            g.revision,
            status,
            [r.observation_id for r in reads if r.status == "ok"],
            question=question,
        )
        return reads

    def purchase(self, goal, requests, slots: Parsed, *, limit=4, basket_limit=8, limits=None):
        """Each (search phrase, quantity) describes one requested item, not an injected basket."""
        g = self.tools.dialogue.goal(goal)
        bounded = 1 <= basket_limit <= 32 and 1 <= len(requests) <= 8
        if not bounded or slots.intent != "basket":
            raise ValueError("invalid basket search")
        if not g.selected.store:
            self.tools.dialogue.finish(
                goal, g.revision, "needs_input", question="Bạn muốn lấy hàng ở cửa hàng nào?"
            )
            return AgentResult(status="needs_input", answer="store")
        if slots.hard.roles or slots.soft.brand or slots.hard.avoid:
            self.tools.dialogue.finish(goal, g.revision, "unknown")
            return AgentResult(
                status="insufficient_evidence", answer="unsupported_product_attribute"
            )
        store = g.selected.store
        options, lookup, refs = [], {}, []
        partial = False
        for query, qty in requests:
            if type(qty) is not int or not 1 <= qty <= 99:
                raise ValueError("invalid quantity")
            found = self._retrieve(goal, query, limit, g.revision)
            partial |= found.partial
            refs.extend(r.observation_id for r in found.observations if r.status == "ok")
            line = []
            for c in found.choices:
                if len(requests) == 1 and (
                    (g.selected.variant and g.selected.variant != c.binding.variant)
                    or (g.selected.product and g.selected.product != c.binding.product)
                ):
                    continue
                sku = c.binding.sku
                if sku in lookup and c.binding != lookup[sku].binding:
                    self.tools.dialogue.finish(goal, g.revision, "unknown", refs)
                    return AgentResult(status="insufficient_evidence", answer="ambiguous_sku")
                lookup[sku] = c
                line.append(BasketItem(sku=sku, quantity=qty))
            options.append(line)
        baskets = {}
        for lines in islice(product(*options), basket_limit):
            counts = {}
            for item in lines:
                counts[item.sku] = counts.get(item.sku, 0) + item.quantity
            if max(counts.values()) > 99:
                continue
            b = Basket(
                store=str(store),
                items=tuple(BasketItem(sku=k, quantity=v) for k, v in counts.items()),
                coupon=slots.hard.coupon,
            )
            baskets[b.key()] = b
        if not baskets:
            result = AgentResult(
                status="insufficient_evidence" if partial else "no_match_within_candidates"
            )
        else:
            context = TaskContext(
                store=str(store),
                principal=self.tools.adapter.principal.kind,
                allowed=("directory", "stock", "detail", "preview"),
            )
            pool = CandidatePool(k=basket_limit, candidates=tuple(baskets.values()))
            solver_ledger = Ledger(limits or ExecutionBudget(calls=32, simulated=32))
            port = BasketReads(
                self.tools,
                goal,
                g.revision,
                lookup,
                refs,
                solver_ledger,
                allowed=context.allowed,
                selected_order=None,
                candidates=tuple(baskets),
                store=str(store),
                principal=context.principal,
                context_id=goal,
                run_id=str(uuid4()),
                origin="wire_backend" if self.tools.physical else "simulated_backend",
            )
            routed = RoutedTask(RouteDecision(route="plan", reasonCode="basket_search"), slots)
            run = TaskExecution(
                " ".join(q for q, _ in requests),
                context,
                PublicCatalog(skus=tuple(lookup), stores=(str(store),)),
                routed,
                pool,
                PlannerConfig(policy="H"),
                self.fit,
                port.call,
                port.begin_final,
                capacity=port.capacity,
                budget_stop=solver_ledger.stop_for_reserve,
                reserve_repair=lambda: setattr(
                    solver_ledger, "reserved", solver_ledger.limits.reserve
                ),
                strict_repair=True,
            )
            try:
                run.start(0)
                port.advance()
                result = run.finish(1)
            except BudgetExhausted:
                result = AgentResult(status="budget_exhausted")
            self.basket_runs[solver_ledger.run_id] = {
                "goal": goal,
                "input_revision": g.revision,
                "policy": "H",
                "domain": "retrieved_candidates",
                "candidates": tuple(baskets),
                "search_limit": limit,
                "combination_limit": basket_limit,
                "status": result.status,
                "basket": result.basket,
                "sources": tuple(refs),
                "dispatches": [
                    (
                        r.action.tool,
                        r.stage,
                        r.admission_id,
                        port.source_by_request.get(r.action.request_id),
                    )
                    for r in solver_ledger.observations
                ],
            }
        if partial and result.status == "no_match_within_candidates":
            result = AgentResult(status="insufficient_evidence")
        selected = None
        if result.status == "verified":
            verified = Selection(
                store_id=store,
                coupon=result.basket.coupon,
                items=tuple(
                    Line(variant_id=lookup[i.sku].binding.variant, quantity=i.quantity)
                    for i in result.basket.items
                ),
            )
            selected = Binding(store=store, basket=verified)
        self.tools.dialogue.finish(
            goal,
            g.revision,
            "complete" if result.status == "verified" else "unknown",
            refs,
            selected=selected,
        )
        return result


class BasketReads(ReadExecutor):
    """Project verified, metered observations into the existing H subroutine."""

    def __init__(self, tools, goal, revision, lookup, refs, ledger, **scope):
        super().__init__(ledger, **scope)
        self.tools, self.goal, self.lookup, self.refs = tools, goal, lookup, refs
        self.revision = revision
        self.source_by_request = {}

    def _read(self, a):
        store = UUID(self._store)
        if a.tool == "directory":
            obs = self.tools.read(
                self.goal, "store", binding=Binding(store=store), expected_revision=self.revision
            )
        elif a.tool == "preview":
            selection = Selection(
                store_id=store,
                coupon=a.basket.coupon,
                items=tuple(
                    Line(variant_id=self.lookup[i.sku].binding.variant, quantity=i.quantity)
                    for i in a.basket.items
                ),
            )
            obs = self.tools.read(
                self.goal,
                "preview",
                binding=Binding(store=store, basket=selection),
                expected_revision=self.revision,
            )
        elif a.tool in {"detail", "stock"}:
            c = self.lookup[a.target]
            b = Binding(
                product=c.binding.product, variant=c.binding.variant, sku=c.binding.sku, store=store
            )
            obs = self.tools.read(
                self.goal,
                "detail" if a.tool == "detail" else "availability",
                binding=b,
                slug=c.slug if a.tool == "detail" else None,
                expected_revision=self.revision,
            )
        else:
            return 422, {}
        self.source_by_request[a.request_id] = obs.observation_id
        if obs.status != "ok":
            return (obs.http_status if obs.http_status and obs.http_status != 200 else 422), {}
        self.refs.append(obs.observation_id)
        data = obs.data
        if a.tool == "directory":
            return 200, {"store": data["store_id"], "kind": "STORE"}
        if a.tool == "preview":
            return 200, {
                "store": data["store_id"],
                "amount": data["amount"],
                "currency": "VND",
                "coupon": a.basket.coupon,
                "version": obs.source_revision,
                "observed_at": data["calculated_at"],
            }
        if a.tool == "stock":
            return 200, {"locations": [{"store": data["store_id"], "available": data["available"]}]}
        v = next(v for v in data["variants"] if v["variant_id"] == str(b.variant))
        # H only inspects role/brand/edition for attribute constraints. Those are unavailable here.
        return 200, {
            "variant": {
                "id": v["sku"],
                "active": v["active"],
                "product": data["product_id"],
                "edition": None,
            },
            "product": {"id": data["product_id"], "role": None, "brand": None},
        }
