"""Rescore admissible verification actions using the current public observation."""

from dataclasses import asdict
from time import perf_counter_ns

from app.evidence_state import Check, ObservationState, observation_hash
from app.static_verification import (
    METHOD,
    FrozenSelector,
    eligible_in_scope,
    estimate_rank,
    late_rank,
)
from app.verification_utility import FEATURE_VERSION, MODEL_VERSION

POLICY_VERSION = "4c-observation-rerank-v1"


def budget_view(capacity):
    return {
        "logical": capacity.logical,
        "attempts": capacity.attempts,
        "reserved_logical": capacity.reserved_logical,
        "reserved_attempts": capacity.reserved_attempts,
        "deadline_open": capacity.deadline_open,
    }


class AdaptiveSelector:
    def __init__(self, initial: ObservationState, model):
        reference = FrozenSelector(initial, model)
        self.initial_rank_ns = reference.initial_rank_ns
        self.ranks = reference.ranks
        self._scope = (initial.principal, initial.store)
        self._model = model
        self.log = []
        self.rank_times_ns = []

    def __call__(self, state: ObservationState, options: tuple[Check, ...]) -> Check | None:
        if (state.principal, state.store) != self._scope:
            raise ValueError("verification selector belongs to a different task scope")
        start = perf_counter_ns()
        ranked = []
        for check in options:
            if not eligible_in_scope(check, self._scope):
                continue
            details = {}
            rank = (
                estimate_rank(state, check, self._model, "current", details)
                if check.id in self.ranks
                else late_rank(check)
            )
            ranked.append((rank, check, details))
        ranked.sort(key=lambda entry: entry[0].sort_key)
        self.rank_times_ns.append(perf_counter_ns() - start)
        if not ranked:
            return None

        best, choice, _ = ranked[0]
        previous = self.log[-1]["order"] if self.log else ()
        order = [(rank.key, rank.score, rank.cost, rank.source) for rank, _, _ in ranked]
        old_scores = {key: score for key, score, _, _ in previous}
        scores = {key: score for key, score, _, _ in order}
        common = old_scores.keys() & scores.keys()
        surviving_order_changed = [key for key, *_ in previous if key in common] != [
            key for key, *_ in order if key in common
        ]
        self.log.append(
            {
                "stage": state.stage,
                "pre_state_hash": observation_hash(state),
                "feature_version": FEATURE_VERSION,
                "model_version": MODEL_VERSION,
                "estimator": METHOD,
                "selected": choice.id,
                "source": best.source,
                "reasonCode": "highest_priority" if best.source == "current" else best.source,
                "order": order,
                "scores": [
                    {
                        **asdict(rank),
                        **details,
                        "previous_score": old_scores.get(rank.key),
                        "S0_score": self.ranks[rank.key].score if rank.key in self.ranks else None,
                    }
                    for rank, _, details in ranked
                ],
                "shared_order_changed": surviving_order_changed,
                "changed_scores": sum(old_scores[k] != scores[k] for k in common),
                "budget_before": budget_view(state.capacity),
                "invalidated_keys": state.invalidations,
            }
        )
        return choice

    def record_step(self, check, capacity, reading):
        entry = self.log[-1]
        if entry["selected"] != check.id or "budget_after" in entry:
            raise ValueError("unexpected verification decision receipt")
        entry["budget_after"] = budget_view(capacity)
        entry["evidence"] = asdict(reading) if reading is not None else None
        entry["dispatch_reason"] = (
            "budget_rejected"
            if reading is None
            else "observed"
            if reading.code == 200
            else "source_error"
        )


POLICY_SELECTORS = {
    "A": None,
    "F": None,
    "H": None,
    "E-static": FrozenSelector,
    "E-adaptive": AdaptiveSelector,
}
