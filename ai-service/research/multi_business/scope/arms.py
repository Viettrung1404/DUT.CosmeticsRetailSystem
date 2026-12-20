"""One M05 source cache for G/S/F, with claim state enabled in S only."""

from dataclasses import dataclass, field
from time import perf_counter_ns

from app.multi_business.tools import Observation
from research.multi_business.baselines.g import G, StepError
from research.multi_business.scope.support import SupportBook


def references(value):
    if isinstance(value, Observation):
        return {value.observation_id}
    if isinstance(value, tuple):
        return {ref for item in value for ref in references(item)}
    return set()


@dataclass
class ScopedG(G):
    """Allow all arms to retain unaffected, correctly scoped source facts."""

    retained: dict = field(default_factory=dict)
    latest: dict = field(default_factory=dict)
    stale: set = field(default_factory=set)
    final_quotes: set = field(default_factory=set)

    def record(self, obs):
        key = (obs.tool, obs.requested_json)
        prior = self.latest.get(key)
        if prior is not None and prior != obs.observation_id:
            self.stale.add(prior)
        self.latest[key] = obs.observation_id
        return super().record(obs)

    def memo(self, node, inputs, compute, *, refresh=False):
        key = node, inputs
        # H consumes current stock indirectly through the mandatory final gate. A public
        # signal for the active product/variant/store invalidates its other quantities too.
        if node == "H" and refresh:
            for saved in tuple(self.retained):
                if saved[0] == "H" and saved[1][1:4] == inputs[1:4]:
                    self.stale.update(references(self.retained.pop(saved)))
        retained = self.retained.get(key)
        if (
            retained is not None
            and not refresh
            and not references(retained).intersection(self.stale)
        ):
            self.keys[node] = (inputs, retained)
        elif node in self.keys and self.keys[node][0] == inputs:
            self.keys.pop(node)
        value = super().memo(node, inputs, compute, refresh=refresh)
        if node == "H":
            self.final_quotes.add(value[-1].observation_id)
        self.retained[key] = value
        return value

    @staticmethod
    def source_policy(p):
        if (
            "availability" in p.refresh
            and set(p.goals) & {"total", "coupon"}
            and "H" not in p.refresh
        ):
            return p.model_copy(update={"refresh": (*p.refresh, "H")})
        return p

    def evaluate(self, p, *, refresh=False):
        return super().evaluate(self.source_policy(p), refresh=refresh)


@dataclass
class FullRefresh(ScopedG):
    previous: dict | None = None
    refresh_rounds: int = 0

    def evaluate(self, p, *, refresh=False):
        current = p.model_dump(exclude={"ask", "refresh"})
        if refresh or p.refresh or (self.previous is not None and self.previous != current):
            self.keys.clear()
            self.retained.clear()
            self.refresh_rounds += 1
            self.steps.append({"decision": "full_refresh", "reason": "binding_or_public_refresh"})
        self.previous = current
        return super().evaluate(p, refresh=refresh)


@dataclass
class ScopedClaims(ScopedG):
    branch: str = "main"
    book: SupportBook = field(default_factory=SupportBook)
    support_ns: int = 0

    def evaluate(self, p, *, refresh=False):
        try:
            candidate = super().evaluate(p, refresh=refresh)
        except StepError as exc:
            self.book.retire(self.branch, exc.reason)
            raise
        started = perf_counter_ns()
        try:
            params = {"product": (p.query,), "stock": (p.query,)}
            if p.budget is not None:
                params["budget"] = (p.budget,)
            claims = self.book.update(
                self.branch,
                candidate,
                self.observations,
                self.stale,
                params,
                self.principal,
                self.final_quotes,
            )
            if p.budget is not None and any(c["goal_id"] == "total" for c in claims):
                self.book.project_budget(self.branch, p.budget)
            if any(
                c.get("reason") == "unsupported_claim" and c["goal_id"] != "stock" for c in claims
            ):
                # This renderer has no non-stock unknown template. Retain the status and replan.
                raise StepError("infrastructure_data", "claim", "unsupported_claim")
            return claims
        finally:
            self.support_ns += perf_counter_ns() - started


ARMS = {"G": ScopedG, "S": ScopedClaims, "F": FullRefresh}
