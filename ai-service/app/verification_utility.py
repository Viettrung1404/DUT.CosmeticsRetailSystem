"""Versioned observation features, probability models and optional-action priority."""

import math
from collections import Counter, defaultdict
from typing import Literal

from app.evidence_state import Check, ObservationState
from app.execution_contract import basket_hash
from app.models import Model

FEATURE_VERSION = "4a-features-v1"
LABEL_VERSION = "4a-label-v1"
MODEL_VERSION = "4a-probability-v1"
OPERATIONS = ("directory", "detail", "ingredients", "stock", "preview")
COMPLETENESS = ("missing", "full", "key", "conflict", "unknown")


class Features(Model):
    operation: Literal["directory", "detail", "ingredients", "stock", "preview"]
    completeness: Literal["missing", "full", "key", "conflict", "unknown"]
    reliability: Literal["missing", "scoped_label", "adapter", "unconfirmed"]
    age: int | None
    constraints: int
    shared_baskets: int
    unresolved_dependencies: int
    budget_margin: int | None
    stock_margin: int | None
    candidates: int
    missing_constraints: float
    prior_reads: int
    invalidated: bool
    remaining_attempts: int
    cost: int


def extract(state: ObservationState, check: Check) -> Features:
    readings = dict(state.readings)
    old = readings.get(check.id)
    sku = check.scope.sku
    depend = [readings.get(key) for key in check.requires]
    evidence = old or next((r for r in depend if r is not None), None)
    baskets = [c for c in state.candidates if c.available]
    affected = [c for c in baskets if basket_hash(c.basket) in check.candidates]
    predicates = {key for c in affected for key, _ in c.predicates if key in check.affected}
    states = [value for c in affected for _, value in c.predicates]
    margin = stock_margin = None
    if check.basket and state.budget and old and old.usable(state.tick):
        q = old.data
        if (
            type(q.get("amount")) is int
            and q.get("store") == state.store
            and q.get("coupon") == check.basket.coupon
            and q.get("currency") == "VND"
        ):
            delta = state.budget.amount - q["amount"]
            margin = (
                state.budget.tolerance - abs(delta)
                if state.budget.op == "APPROX" and state.budget.tolerance is not None
                else delta - int(state.budget.op == "LT")
            )
    if sku and (stock := readings.get(("stock", sku))) and stock.usable(state.tick):
        amounts = [
            row["available"]
            for row in stock.data.get("locations", [])
            if row.get("store") == state.store and type(row.get("available")) is int
        ]
        qty = [i.quantity for c in affected for i in c.basket.items if i.sku == sku]
        if len(amounts) == 1 and qty:
            stock_margin = amounts[0] - max(qty)
    return Features(
        operation=check.operation,
        completeness=evidence.completeness if evidence else "missing",
        reliability=evidence.reliability if evidence else "missing",
        age=state.tick - evidence.observed_at if evidence else None,
        constraints=len(predicates),
        shared_baskets=len(affected),
        unresolved_dependencies=sum(r is None or not r.usable(state.tick) for r in depend),
        budget_margin=margin,
        stock_margin=stock_margin,
        candidates=len(baskets),
        missing_constraints=states.count("UNKNOWN") / len(states) if states else 0.0,
        prior_reads=len(state.performed),
        invalidated=bool({check.id, *check.requires}.intersection(state.invalidations)),
        remaining_attempts=max(0, state.capacity.attempts - state.capacity.reserved_attempts),
        cost=check.attempts,
    )


def decision(state):
    available = [c for c in state.candidates if c.available]
    return tuple(
        basket_hash(c.basket) for c in sorted(available, key=lambda c: c.preference, reverse=True)
    )


def utility_label(before, after):
    left = {basket_hash(c.basket): c for c in before.candidates if c.available}
    right = {basket_hash(c.basket): c for c in after.candidates}
    removed = sum(k not in right or not right[k].available for k in left)
    ready = any(not c.ready and k in right and right[k].ready for k, c in left.items())
    resolved, violated = set(), set()
    for k, c in left.items():
        if k not in right:
            continue
        new = dict(right[k].predicates)
        for predicate, value in c.predicates:
            group = (k, predicate) if predicate in ("budget", "roles") else predicate
            if value == "UNKNOWN" and new.get(predicate) in ("SATISFIED", "VIOLATED"):
                resolved.add(group)
            if value != "VIOLATED" and new.get(predicate) == "VIOLATED":
                violated.add(group)
    reorder = decision(before) != decision(after)
    return {
        "meaningful": bool(removed or ready or reorder or violated),
        "pruned": removed,
        "violation": bool(violated),
        "resolved_groups": len(resolved),
        "newly_ready": ready,
        "order_changed": reorder,
    }


NUMERIC = {
    "age": 10,
    "constraints": 8,
    "shared_baskets": 8,
    "unresolved_dependencies": 4,
    "budget_margin": 100_000,
    "stock_margin": 5,
    "candidates": 12,
    "missing_constraints": 1,
    "prior_reads": 15,
    "invalidated": 1,
    "remaining_attempts": 30,
    "cost": 4,
}
CATEGORICAL = {
    "operation": OPERATIONS,
    "completeness": COMPLETENESS,
    "reliability": ("missing", "scoped_label", "adapter", "unconfirmed"),
}
NULLABLE = ("age", "budget_margin", "stock_margin")
ENCODED = (
    "intercept",
    *(f"{key}={value}" for key, values in CATEGORICAL.items() for value in values),
    *NUMERIC,
    *(f"{key}_missing" for key in NULLABLE),
)


def vector(f):
    return (
        1.0,
        *(
            float(getattr(f, key) == value)
            for key, values in CATEGORICAL.items()
            for value in values
        ),
        *(max(-3.0, min(3.0, (getattr(f, key) or 0) / scale)) for key, scale in NUMERIC.items()),
        *(float(getattr(f, key) is None) for key in NULLABLE),
    )


def sigmoid(x):
    return 1 / (1 + math.exp(-max(-40, min(40, x))))


def bucket(f):
    return f"{f.operation}|{f.completeness}"


def support_key(f):
    return bucket(f) + "|" + "".join("1" if getattr(f, key) is None else "0" for key in NULLABLE)


def fit(rows):
    if not rows:
        raise ValueError("training requires labelled observations")
    encoded, conditional, operations = [], defaultdict(Counter), defaultdict(Counter)
    for f, y in rows:
        encoded.append((vector(f), y))
        conditional[bucket(f)][y] += 1
        operations[f.operation][y] += 1
    support = Counter(support_key(f) for f, _ in rows)
    global_rate = sum(y for _, y in rows) / len(rows)
    weights = [0.0] * len(ENCODED)
    enabled = len({y for _, y in rows}) == 2
    if enabled:
        for _ in range(450):
            gradients = [0.0] * len(weights)
            for x, y in encoded:
                residual = sigmoid(sum(w * v for w, v in zip(weights, x))) - y
                for i, v in enumerate(x):
                    gradients[i] += v * residual
            for i, g in enumerate(gradients):
                weights[i] -= 0.4 * (g / len(rows) + (0.02 * weights[i] if i else 0))
    pack = lambda groups: {k: [v[True], sum(v.values())] for k, v in sorted(groups.items())}
    return {
        "version": MODEL_VERSION,
        "feature_version": FEATURE_VERSION,
        "M0": global_rate,
        "global_smoothed": (sum(y for _, y in rows) + 1) / (len(rows) + 2),
        "conditional": pack(conditional),
        "operation": pack(operations),
        "encoder": list(ENCODED),
        "support": dict(support),
        "M2": weights if enabled else None,
    }


def predict(model, method, f):
    if model["version"] != MODEL_VERSION or model["feature_version"] != FEATURE_VERSION:
        raise ValueError("incompatible estimator artifact")
    if method == "M0":
        return model["M0"]
    if method not in ("M1", "M2"):
        raise ValueError("unknown estimator")
    base = model["global_smoothed"]
    positive, count = model["operation"].get(f.operation, (0, 0))
    operation_rate = (positive + 8 * base) / (count + 8)
    pos, n = model["conditional"].get(bucket(f), (0, 0))
    smoothed = (pos + 8 * operation_rate) / (n + 8)
    if (
        method == "M1"
        or not model["M2"]
        or model["support"].get(support_key(f), 0) < 8
        or f.unresolved_dependencies
    ):
        return smoothed
    if tuple(model["encoder"]) != ENCODED:
        raise ValueError("incompatible encoder")
    return sigmoid(sum(w * v for w, v in zip(model["M2"], vector(f), strict=True)))


def impact_weight(check: Check):
    # The event already includes all affected baskets. Apply one bounded impact weight.
    return 1 + 0.25 * min(3, max(0, len(set(check.candidates)) - 1))


def priority(check: Check, probability: float):
    if check.mandatory or not check.eligible or check.attempts <= 0:
        return None
    if not math.isfinite(probability) or not 0 <= probability <= 1:
        raise ValueError("probability outside [0,1]")
    return probability * impact_weight(check) / check.attempts


def priority_key(check, probability):
    score = priority(check, probability)
    return None if score is None else (-score, check.attempts, check.id)
