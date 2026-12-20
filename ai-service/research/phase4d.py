"""Paired routing ablation and finite planner controls on development fixtures."""

import argparse
import gzip
from collections import Counter
from pathlib import Path
from time import perf_counter_ns

from app.execution_contract import COST_MODEL, ORDERS
from app.models import AgentResult
from app.routing_planning import (
    PLANNER_VERSION,
    ROUTER_VERSION,
    CandidatePool,
    DomainDeclaration,
    PlannerConfig,
    PublicCatalog,
    TaskContext,
    TaskExecution,
    preflight_route,
    route_task,
)
from research.dataset import load_manifest
from research.environment import BudgetExhausted, Ledger, Simulator
from research.evaluation import METRIC_VERSION, metrics
from research.llm_baselines import Parsed
from research.oracle import ORACLE_VERSION, enumerate_domain, evaluate, quote
from research.phase3b import calibrate, digest, encoded
from research.phase4b import ARTIFACT_4A, DOCS, read_json, sha, write_json
from research.rule_catalog import parse_catalog
from research.runner import DEFAULT, validate_gold, version_hash

OUT = DOCS / "4d-routing-and-planning/artifacts"
CAPS = (14, 100)
K = 4
MODES = ("router", "always-planning")
EXPECTED_ROUTE = {
    "basket": "plan",
    "clarify": "clarify",
    "label": "lookup",
    "absence": "lookup",
    "tracking": "after_sales",
    "eligibility": "after_sales",
}


def task_projection(m, t, source, use_gold_pool):
    context = TaskContext(
        store=t.store,
        principal=t.principal,
        allowed=t.allowed,
        selected_order=t.target if ORDERS.intersection(t.allowed) else None,
    )
    catalog = PublicCatalog(
        stores=tuple(m.stores),
        skus=tuple(m.variants),
        roles=tuple(sorted({p.role for p in m.products.values()})),
    )
    routed = preflight_route(t.utterance, context)
    if routed is None:
        if source == "gold-replay":
            value = Parsed(
                intent=t.goal, target=t.target, hard=t.hard, soft=t.soft, budget=t.budget
            )
            provenance = "offline_gold"
        else:
            public_rows = [(s, m.products[v.product].role) for s, v in m.variants.items()]
            local = parse_catalog(t.utterance, t.store, t.principal, t.allowed, public_rows)
            value = (
                Parsed(intent=local.goal, hard=local.hard, soft=local.soft, budget=local.budget)
                if local
                else None
            )
            provenance = "local_rule"
        routed = route_task(t.utterance, context, catalog, confirmed=value, source=provenance)
    keys = (t.domain if use_gold_pool else t.candidates)[:K]
    declaration = (
        DomainDeclaration(
            version=f"{m.version}/finite-domain-v1",
            store=t.store,
            principal=t.principal,
            keys=t.domain,
        )
        if t.domain
        else None
    )
    pool = CandidatePool(k=K, candidates=tuple(m.baskets[key] for key in keys), domain=declaration)
    return context, catalog, routed, pool


def run_case(m, t, config, cap, fitted, block, *, source, use_gold_pool=False, model=None):
    started = perf_counter_ns()
    context, catalog, routed, pool = task_projection(m, t, source, use_gold_pool)
    limits = t.resources.model_copy(update={"calls": cap, "simulated": cap})
    t = t.model_copy(
        update={"resources": limits, "candidates": tuple(b.key() for b in pool.candidates)}
    )
    ledger = Ledger(limits)
    sim = Simulator(m, t, ledger, run_key=f"{block}:{config.mode}:{source}:{use_gold_pool}")
    duration = 0

    def read(*args, **kwargs):
        nonlocal duration
        then = perf_counter_ns()
        try:
            return sim.call(*args, **kwargs)
        finally:
            duration -= perf_counter_ns() - then

    def reserve_repair():
        ledger.reserved = limits.reserve

    runtime = TaskExecution(
        t.utterance,
        context,
        catalog,
        routed,
        pool,
        config,
        fitted[t.familyId],
        read,
        sim.begin_final,
        capacity=sim.capacity,
        reserve_repair=reserve_repair,
        budget_stop=ledger.stop_for_reserve,
        model=model,
    )
    try:
        runtime.start(m.worlds[t.snapshots[0]].tick)
        sim.advance()
        result = runtime.finish(m.worlds[t.snapshots[1]].tick)
    except BudgetExhausted:
        result = AgentResult(status="budget_exhausted")
    duration += perf_counter_ns() - started
    plan = runtime.trace(result)
    oracle_trace = ledger.finish(plan["stop"], duration)
    if runtime.agent is not None:
        oracle_trace = oracle_trace.model_copy(
            update={
                "cache_hits": runtime.agent.hits,
                "initial_basket": runtime.agent.initial,
            }
        )
    reference, best = enumerate_domain(m, t)
    evaluated = (
        t.model_copy(update={"expected": "verified", "acceptable": tuple(sorted(best))})
        if use_gold_pool and t.expected == "no_match_within_candidates" and best
        else t
    )
    score = evaluate(m, evaluated, result, oracle_trace)
    expected_route = EXPECTED_ROUTE.get(t.goal, "after_sales" if t.target else "refuse")
    diagnostics = {}
    if t.goal == "basket":
        feasible_d = sorted(k for k, v in reference.items() if v == "SATISFIED")
        feasible_c = sorted(set(feasible_d).intersection(t.candidates))
        miss = bool(feasible_c and not score.valid)
        cause = None
        if miss:
            required = {"directory", "detail", "stock", "preview"}
            if t.hard.avoid:
                required.add("ingredients")
            world = m.worlds[t.snapshots[1]]
            quotes_ready = any(
                quote(world, m.baskets[key].model_copy(update={"coupon": t.hard.coupon}))
                is not None
                for key in feasible_c
            )
            if source != "gold-replay" and routed.decision.route != "plan":
                cause = "parser_did_not_supply_basket"
            elif result.status == "budget_exhausted":
                cause = "budget"
            elif (
                result.status == "unavailable"
                or not required <= set(t.allowed)
                or not quotes_ready
                or any(o.code in (429, 504) for o in oracle_trace.observations)
            ):
                cause = "source_or_permission"
            elif source != "gold-replay":
                cause = "parsed_slot_mismatch_or_solver"
            else:
                cause = "solver"
        diagnostics = {
            "D_feasible": feasible_d,
            "C_feasible": feasible_c,
            "oracle_best_in_C": sorted(best),
            "retrieval_miss": bool(feasible_d and not feasible_c),
            "feasible_in_C_no_valid_result": miss,
            "in_C_miss_cause": cause,
            "solver_miss_at_adequate_budget_and_evidence": cause == "solver" and cap == CAPS[-1],
            "objective_miss": bool(score.valid and not score.success),
        }
    return {
        "task": t.taskId,
        "family": t.familyId,
        "parser": source,
        "branch": config.mode,
        "cap": cap,
        "pool_mode": "gold-D" if use_gold_pool else "declared-C",
        "expected_route": expected_route,
        "route_correct": plan["route"]["route"] == expected_route,
        "plan": plan,
        "diagnostics": diagnostics,
        "result": result.model_dump(mode="json"),
        "execution": oracle_trace.model_dump(mode="json"),
        "score": score.model_dump(mode="json"),
    }, (score, oracle_trace)


def summarize(rows, outcomes):
    return {
        **metrics(outcomes),
        "route": {
            "correct": sum(r["route_correct"] for r in rows),
            "total": len(rows),
            "routes": dict(Counter(r["plan"]["route"]["route"] for r in rows)),
            "errors": [
                {"task": r["task"], "expected": r["expected_route"], "actual": r["plan"]["route"]}
                for r in rows
                if not r["route_correct"]
            ],
        },
        "planning_admissions": sum(r["plan"]["planning_entered"] for r in rows),
        "miss_causes": dict(
            Counter(
                cause
                for r in rows
                if (cause := r["diagnostics"].get("in_C_miss_cause")) is not None
            )
        ),
        "combinations_examined": sum(r["plan"]["examined"] for r in rows),
        "termination_counts": dict(Counter(r["plan"]["stop"] for r in rows)),
        "planner_diagnostics": {
            k: sum(bool(r["diagnostics"].get(k)) for r in rows)
            for k in (
                "retrieval_miss",
                "feasible_in_C_no_valid_result",
                "solver_miss_at_adequate_budget_and_evidence",
                "objective_miss",
            )
        },
    }


def run(output, policy="H"):
    m = load_manifest(DEFAULT)
    validate_gold(m)
    fitted = calibrate(m)
    model = None
    model_path = ARTIFACT_4A / "model.json"
    model_digest = None
    if policy in ("E-static", "E-adaptive"):
        model_digest = sha(model_path)
        if model_digest != read_json(ARTIFACT_4A / "manifest.json")["sha256"]["model.json"]:
            raise ValueError("Phase 4A estimator hash mismatch")
        model = read_json(model_path)
    config = {
        "data": "synthetic-development-only",
        "dataset_sha256": sha(DEFAULT),
        "source_sha256": version_hash(),
        "fit_sha256": digest(fitted),
        "router": ROUTER_VERSION,
        "planner": PLANNER_VERSION,
        "oracle": ORACLE_VERSION,
        "metric": METRIC_VERSION,
        "cost_model": COST_MODEL,
        "planner_policy": policy,
        "model_sha256": model_digest,
        "K": K,
        "caps": CAPS,
        "branches": MODES,
        "parsers": ("gold-replay", "local-rule"),
        "privacy_boundary": "mutation refusal and trusted order scope before parser",
        "network": "offline simulator; zero providers",
        "beautybert": "disabled; no verified capability",
    }
    block = digest(config)
    rows, summaries = [], {}
    grid = [
        (source, mode, cap, False) for source in config["parsers"] for mode in MODES for cap in CAPS
    ]
    grid += [("gold-replay", "router", CAPS[-1], True)]
    for source, mode, cap, gold_pool in grid:
        items, outcomes = [], []
        for t in m.tasks:
            if gold_pool and t.goal != "basket":
                continue
            row, outcome = run_case(
                m,
                t,
                PlannerConfig(mode=mode, policy=policy),
                cap,
                fitted,
                block,
                source=source,
                use_gold_pool=gold_pool,
                model=model,
            )
            items.append(row)
            outcomes.append(outcome)
        group = f"{source}/{mode}/{cap}/{'gold-D' if gold_pool else 'declared-C'}"
        summaries[group] = summarize(items, outcomes)
        rows.extend(items)
    paired = []
    for source in config["parsers"]:
        for cap in CAPS:
            left = {
                r["task"]: r
                for r in rows
                if r["parser"] == source
                and r["cap"] == cap
                and r["branch"] == "router"
                and r["pool_mode"] == "declared-C"
            }
            for row in rows:
                if (
                    row["parser"] == source
                    and row["cap"] == cap
                    and row["branch"] == "always-planning"
                ):
                    other = left[row["task"]]
                    paired.append(
                        {
                            "task": row["task"],
                            "family": row["family"],
                            "parser": source,
                            "cap": cap,
                            "protocol": row["score"]["protocol"],
                            "route_error": not other["route_correct"],
                            "same_outcome": row["result"] == other["result"],
                            "success_delta_router": int(other["score"]["success"])
                            - int(row["score"]["success"]),
                            "simulated_attempts_saved": sum(
                                row["execution"]["simulated_hops"].values()
                            )
                            - sum(other["execution"]["simulated_hops"].values()),
                            "logical_calls_saved": (
                                row["execution"]["logical_calls"]
                                - other["execution"]["logical_calls"]
                            ),
                            "llm_attempts_saved": (
                                row["execution"]["llm_attempts"]
                                - other["execution"]["llm_attempts"]
                            ),
                            "combinations_saved": row["plan"]["examined"]
                            - other["plan"]["examined"],
                            "router_planner_admissions_saved": int(row["plan"]["planning_entered"])
                            - int(other["plan"]["planning_entered"]),
                        }
                    )
    output.mkdir(parents=True, exist_ok=True)
    (output / "runs.jsonl.gz").write_bytes(
        gzip.compress(b"".join(encoded(row) + b"\n" for row in rows), mtime=0)
    )
    write_json(output / "scorecard.json", summaries)
    write_json(output / "paired-router.json", paired)
    write_json(
        output / "manifest.json",
        {
            **config,
            "block": block,
            "runs": len(rows),
            "families": len(m.families),
            "sha256": {
                name: sha(output / name)
                for name in (
                    "runs.jsonl.gz",
                    "scorecard.json",
                    "paired-router.json",
                )
            },
        },
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--policy", choices=("A", "F", "H", "E-static", "E-adaptive"), default="H")
    args = parser.parse_args()
    run(args.output, args.policy)


if __name__ == "__main__":
    main()
