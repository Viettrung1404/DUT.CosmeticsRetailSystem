"""Evaluator-only exploratory conditional preference score over recorded outcomes."""

from collections import defaultdict
from statistics import mean

from app.models import AgentResult, ExecutionTrace
from research.oracle import dispatched, enumerate_domain, evaluate

METRIC_VERSION = "phase5b-conditional-preference-exploratory-v1"


def mandatory_reads(basket):
    return {("directory", basket.store), ("preview", "")} | {
        ("stock", item.sku) for item in basket.items
    }


def blocking_reads(task, basket, world):
    """Only exogenous terminal faults on allowed mandatory verification reads qualify."""
    return {
        (tool, target, fault.code)
        for tool, target in mandatory_reads(basket)
        if tool in task.allowed
        for fault in world.faults
        if fault.tool == tool and (not fault.target or fault.target == target)
    }


def score_row(data, task, row, *, conditional_intent):
    """None denotes ineligibility; missing/failed runs count as failures when eligible."""
    strict = bool(row["score"]["success"])
    outcome = {
        "strict_task_success": strict,
        "shopping_success": bool(row["score"]["shopping_success"]),
        "world_optimality": False if task.goal == "basket" else None,
        "conditional_preference_success": False if conditional_intent else None,
    }
    if task.goal != "basket" or row["result"] is None or row["trace"] is None:
        return outcome
    result = AgentResult.model_validate(row["result"])
    trace = ExecutionTrace.model_validate(row["trace"])
    if result.basket is None or not evaluate(data, task, result, trace).shopping_success:
        return outcome
    states, world_best = enumerate_domain(data, task)
    key = result.basket.key()
    outcome["world_optimality"] = key in world_best
    if not conditional_intent:
        return outcome
    if strict:
        outcome["conditional_preference_success"] = True
        return outcome
    # The v1 amendment covers an explicit verification-conditional SKU/brand preference.
    # It does not waive the oracle's all-quotes evidence rule for price minimization.
    if (
        task.soft.minimize_price
        or key in world_best
        or not (task.soft.prefer_sku or task.soft.brand)
    ):
        return outcome
    feasible = {k for k in task.candidates if states[k] == "SATISFIED"}
    world = data.worlds[task.snapshots[1]]
    blocked = {k: blocking_reads(task, data.baskets[k], world) for k in feasible}
    available = tuple(k for k in task.candidates if k in feasible and not blocked[k])
    _, observable_best = enumerate_domain(data, task.model_copy(update={"candidates": available}))
    if key not in observable_best:
        return outcome

    # Advance from the top tier only after a matching dispatch receipt for each blocked
    # better basket. Missing attempts, wrong scope/tool and budget stops confer no waiver.
    remaining = set(feasible)
    admission = next(a for a in reversed(trace.final_admissions) if a.basket == result.basket)
    observations = [
        o
        for o in dispatched(task, trace)
        if o.stage == "T1"
        and o.origin == "simulated_backend"
        and o.dispatch_index <= admission.after_logical_calls
    ]
    while remaining:
        _, best = enumerate_domain(
            data, task.model_copy(update={"candidates": tuple(sorted(remaining))})
        )
        if not best:
            break
        if key in best:
            outcome["conditional_preference_success"] = True
            break
        for better in best:
            basket = data.baskets[better].model_copy(update={"coupon": task.hard.coupon})
            if not any(
                (o.action.tool, o.action.target, o.code) in blocked[better]
                and (
                    o.action.basket == basket
                    if o.action.tool == "preview"
                    else o.action.basket is None
                )
                and not o.data
                for o in observations
            ):
                return outcome
        remaining.difference_update(best)
    return outcome


def summarize(data, rows, intent_tasks):
    """Future use after formal execution. No dispatch and no pooled cross-cap denominators."""
    tasks = {t.taskId: t for t in data.tasks}
    groups = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    identities = set()
    for row in rows:
        task = tasks[row["task"]]
        identity = (task.taskId, row["policy"], row["cap"])
        if identity in identities or row["family"] != task.familyId:
            raise ValueError("Repeated row or inconsistent family binding")
        identities.add(identity)
        if task.protocol:
            continue
        scores = score_row(data, task, row, conditional_intent=task.taskId in intent_tasks)
        for name, value in scores.items():
            if value is not None:
                groups[(row["policy"], row["cap"])][name][task.familyId].append(value)
    return {
        f"{arm}/{cap}": {
            name: {
                "families": len(values),
                "tasks": sum(map(len, values.values())),
                "mean": mean(map(mean, values.values())),
            }
            for name, values in metrics.items()
        }
        for (arm, cap), metrics in groups.items()
    }
