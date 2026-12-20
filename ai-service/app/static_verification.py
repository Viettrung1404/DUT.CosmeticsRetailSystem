"""Task-wide frozen priority for the observation-only verification selector."""

from dataclasses import dataclass, replace
from time import perf_counter_ns
from types import MappingProxyType

from app.evidence_state import Check, Key, ObservationState, action_registry
from app.execution_contract import adapter_cost
from app.verification_utility import (
    FEATURE_VERSION,
    MODEL_VERSION,
    bucket,
    extract,
    impact_weight,
    predict,
    priority_key,
)

POLICY_VERSION = "4b-task-frozen-v1"
METHOD = "M1"


@dataclass(frozen=True)
class Rank:
    key: Key
    score: float
    cost: int
    source: str

    @property
    def sort_key(self):
        return -self.score, self.cost, self.key


def eligible_in_scope(check, scope):
    return (
        check.eligible
        and not check.mandatory
        and type(check.attempts) is int
        and check.attempts > 0
        and (check.scope.principal, check.scope.store) == scope
    )


def late_rank(check):
    return Rank(check.id, 0.0, adapter_cost(check.operation), "late_action")


def estimate_rank(state, check, model, source, details=None):
    if check.mandatory or type(check.attempts) is not int or check.attempts <= 0:
        return None
    try:
        features = extract(state, check)
        probability = predict(model, METHOD, features)
        key = priority_key(replace(check, eligible=True), probability)
    except ArithmeticError, KeyError, TypeError, ValueError:
        return Rank(check.id, 0.0, check.attempts, "missing_estimate")
    if details is not None:
        _, conditional_n = model["conditional"].get(bucket(features), (0, 0))
        _, operation_n = model["operation"].get(features.operation, (0, 0))
        details.update(
            features=features.model_dump(),
            probability=probability,
            weight=impact_weight(check),
            conditional_n=conditional_n,
            operation_n=operation_n,
            support="conditional"
            if conditional_n
            else "operation_prior"
            if operation_n
            else "global_prior",
        )
    return Rank(check.id, -key[0], key[1], source)


class FrozenSelector:
    """Freeze all potential keys, including currently blocked prerequisites."""

    def __init__(self, initial: ObservationState, model):
        if model.get("version") != MODEL_VERSION or model.get("feature_version") != FEATURE_VERSION:
            raise ValueError("incompatible verification estimator")
        self._scope = (initial.principal, initial.store)
        # Universe is declared by the pool, including keys suppressed by initial evidence.
        start = perf_counter_ns()
        universe = action_registry(initial, include_pruned=True)
        ranks = {}
        self.log = []
        for check in universe:
            rank = estimate_rank(initial, check, model, "S0")
            if rank is not None:
                ranks[check.id] = rank
        self.ranks = MappingProxyType(ranks)
        self.initial_rank_ns = perf_counter_ns() - start
        self.rank_times_ns = []

    def __call__(self, state: ObservationState, options: tuple[Check, ...]) -> Check | None:
        if (state.principal, state.store) != self._scope:
            raise ValueError("verification selector belongs to a different task scope")
        start = perf_counter_ns()
        ranked = []
        for check in options:
            if not eligible_in_scope(check, self._scope):
                continue
            rank = self.ranks.get(check.id) or late_rank(check)
            ranked.append((rank.sort_key, check, rank.source))
        ranked.sort(key=lambda row: row[0])
        self.rank_times_ns.append(perf_counter_ns() - start)
        if not ranked:
            return None
        self.log.append(
            {
                "stage": state.stage,
                "selected": ranked[0][1].id,
                "source": ranked[0][2],
                "order": [(key[2], -key[0], key[1], source) for key, _, source in ranked],
            }
        )
        return ranked[0][1]
