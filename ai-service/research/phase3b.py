"""Development-only paired experiments. Run from ai-service: python -m research.phase3b."""

import csv
import gzip
import hashlib
import json
from collections import defaultdict
from itertools import product
from time import perf_counter_ns

from app.deterministic import BAD, Baseline, Slots
from app.execution_contract import guarded_route, reject_mutation
from app.models import AgentResult, Basket, BasketItem, Product, ProductVariant
from research.dataset import load_manifest
from research.environment import BudgetExhausted, Ledger, Simulator
from research.evaluation import metrics
from research.oracle import enumerate_domain, evaluate
from research.rule_catalog import parse_catalog
from research.runner import DEFAULT, validate_gold, version_hash

OUT = DEFAULT.parents[3] / "docs/ai-agent/03-baseline/3b-deterministic-baselines/results"
TOOLS = ("directory", "detail", "ingredients", "preview", "stock")
CONFIG = {
    "policies": ["A", "F", "H"],
    "caps": [7, 10, 14],
    "diagnostic_cap": 100,
    "ttl_grid": [0, 1],
    "max_changed": 0,
    "min_pairs": 2,
    "sizes": [1, 2, 4, 8, 16],
    "tie_order": ["preview", "detail", "ingredients"],
    "split": "leave-one-development-family-out",
}


def encoded(x):
    return json.dumps(x, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()


def digest(x):
    return hashlib.sha256(encoded(x)).hexdigest()


def project(m, t):
    return Slots(
        t.goal,
        t.target,
        t.store,
        t.principal,
        t.hard,
        t.soft,
        t.budget,
        tuple(m.baskets[k].model_copy(update={"coupon": t.hard.coupon}) for k in t.candidates),
        set(t.candidates) == set(t.domain),
        t.allowed,
    )


def rec(stat, tool, state, cost, first, second):
    r = stat[tool]
    r["n"] += 1
    r["rejects"] += int(state == BAD)
    r["cost"] += cost
    if first and second:
        r["pairs"] += 1
        r["changed"] += int(first != second)


def calibrate(m):
    """Paired observable probes. Do not sample triggers from the oracle or expected labels."""
    if any(t.split != "development" for t in m.tasks):
        raise ValueError("heuristic calibration requires development data")
    per_family = defaultdict(
        lambda: defaultdict(lambda: {"n": 0, "rejects": 0, "cost": 0, "pairs": 0, "changed": 0})
    )
    for t in m.tasks:
        slots = project(m, t)
        if not slots.candidates:
            continue
        for b in slots.candidates:
            for tool in TOOLS:
                if tool not in slots.allowed or (tool == "ingredients" and not slots.hard.avoid):
                    continue
                ledger = Ledger(
                    t.resources.model_copy(update={"calls": 100, "simulated": 100, "reserve": 0})
                )
                sim = Simulator(m, t.model_copy(update={"t1_remaining_cap": None}), ledger)
                agent = Baseline(slots, "A", {}, sim.call, sim.begin_final)
                pairs = []
                for tick in (0, 1):
                    if tick:
                        sim.advance()
                    agent.tick = tick
                    before = len(ledger.observations)
                    cost_before = ledger.adapter_attempts
                    if tool == "directory":
                        agent.read(tool, slots.store)
                        state = None
                    elif tool == "stock":
                        from app.deterministic import stock

                        checks = [
                            stock(agent.read(tool, i.sku), b.store, i.quantity) for i in b.items
                        ]
                        state = BAD if BAD in checks else None
                    else:
                        state, _ = agent.inspect(b, [tool])
                    obs = ledger.observations[before:]
                    values = [
                        (o.action.target, o.code, o.data) for o in obs if o.action.tool == tool
                    ]
                    pairs.append(
                        values if values and all(code == 200 for _, code, _ in values) else []
                    )
                if obs and values:
                    rec(
                        per_family[t.familyId],
                        tool,
                        state,
                        ledger.adapter_attempts - cost_before,
                        *pairs,
                    )
    fits = {}
    for exclude in [*sorted({t.familyId for t in m.tasks}), "all-development"]:
        fit = {}
        for tool in TOOLS:
            r = {
                k: sum(
                    f.get(tool, {}).get(k, 0)
                    for family, f in per_family.items()
                    if family != exclude
                )
                for k in ("n", "rejects", "cost", "pairs", "changed")
            }
            fit[tool] = dict(
                **r,
                q=r["rejects"] / r["n"] if r["n"] else None,
                c=r["cost"] / r["n"] if r["n"] else 1,
                ttl=int(
                    r["pairs"] >= CONFIG["min_pairs"] and r["changed"] <= CONFIG["max_changed"]
                ),
            )
        fits[exclude] = fit
    return fits


def run_one(
    m,
    t,
    policy,
    cap,
    fit,
    block,
    slots=None,
    mode="gold-slots-declared-C",
    *,
    selector_factory=None,
    observe_step=None,
    annotate_limits=False,
):
    limits = t.resources.model_copy(update={"calls": cap, "simulated": cap})
    t = t.model_copy(update={"resources": limits})
    ledger = Ledger(limits)
    sim = Simulator(m, t, ledger, run_key=f"{block}:{mode}:{policy}")
    runtime = 0

    def read(*args, **kwargs):
        nonlocal runtime
        start = perf_counter_ns()
        try:
            return sim.call(*args, **kwargs)
        finally:
            runtime -= perf_counter_ns() - start

    def reserve_repair():
        ledger.reserved = limits.reserve

    a = Baseline(
        slots or project(m, t),
        "F" if selector_factory is not None else policy,
        fit,
        read,
        sim.begin_final,
        reserve_repair,
        capacity=sim.capacity,
        selector_factory=selector_factory,
        budget_stop=ledger.stop_for_reserve,
        observe_step=observe_step,
    )
    start = perf_counter_ns()
    budget_stop = None
    try:
        result = reject_mutation(t.utterance)
        if result is None:
            a.start(m.worlds[t.snapshots[0]].tick)
            sim.advance()
            result = guarded_route(t.utterance, a.s.allowed, a.s.target, read)
            if result is None:
                result = a.finish(m.worlds[t.snapshots[1]].tick)
    except BudgetExhausted:
        result = AgentResult(status="budget_exhausted")
        if annotate_limits:
            budget_stop = (
                "budget_exhausted" if ledger.capacity().deadline_open else "deadline_exhausted"
            )
    runtime += perf_counter_ns() - start
    trace = ledger.finish(result.status or str(result.protocol_code), runtime).model_copy(
        update={"cache_hits": a.hits, "initial_basket": a.initial}
    )
    if mode == "gold-slots-gold-pool" and t.expected == "no_match_within_candidates":
        # Only the evaluator sees the counterfactual optimum AFTER terminal execution.
        _, best = enumerate_domain(m, t)
        t = t.model_copy(
            update={
                "expected": "verified" if best else "proven_infeasible_in_domain",
                "acceptable": tuple(sorted(best)),
            }
        )
    oracle = evaluate(m, t, result, trace)
    row = {
        "block": block,
        "config_hash": digest([block, mode, policy, cap, fit]),
        "mode": mode,
        "task": t.taskId,
        "family": t.familyId,
        "policy": policy,
        "cap": cap,
        "opportunity": t.adaptive_opportunity,
        "domain_size": len(a.s.candidates),
        "visited": a.enum,
        "replans": a.replans,
        "decisions": a.log,
        "result": result.model_dump(),
        "trace": trace.model_dump(),
        "score": oracle.model_dump(),
    }
    if annotate_limits:
        row["budget_stop"] = budget_stop
    return row, (oracle, trace)


def scale_fixture(m, k):
    t = next(t for t in m.tasks if t.soft.minimize_price)
    products, variants, baskets = {}, {}, {}
    for role in t.hard.roles:
        for i in range(k):
            sku = f"{role}-{i:02}"
            products[sku] = Product(id=sku, role=role, brand="demo")
            variants[sku] = ProductVariant(id=sku, product=sku, edition="v1")
    for pair in product(
        *[[sku for sku, p in products.items() if p.role == role] for role in t.hard.roles]
    ):
        b = Basket(store=t.store, items=tuple(BasketItem(sku=sku) for sku in pair))
        baskets[b.key()] = b
    quotes = {key: 100000 + len(baskets) - i for i, key in enumerate(baskets)}
    worlds = {
        key: m.worlds[key].model_copy(
            update={"stock": {t.store: dict.fromkeys(variants, 2)}, "quotes": quotes, "labels": {}}
        )
        for key in t.snapshots
    }
    task = t.model_copy(
        update={
            "taskId": f"scale-{k}",
            "candidates": tuple(baskets),
            "domain": tuple(baskets),
            "acceptable": (min(quotes, key=quotes.get),),
        }
    )
    return m.model_copy(
        update={
            "products": products,
            "variants": variants,
            "baskets": baskets,
            "worlds": worlds,
            "tasks": (task,),
        }
    ), task


def evidence_fixture(m, cause):
    """One admissible basket, unchanged snapshots; passage of time alone expires the label."""
    base = next(t for t in m.tasks if t.goal == "basket" and t.hard.avoid)
    key = "D2+R1"
    task = base.model_copy(
        update={
            "taskId": "probe-" + cause,
            "candidates": (key,),
            "domain": (key,),
            "acceptable": (),
            "expected": "insufficient_evidence",
            "answer_gold": "unresolved_constraint",
        }
    )
    worlds = {}
    for snapshot in task.snapshots:
        w = m.worlds[snapshot].model_copy(deep=True)
        if cause == "expired":
            w.labels["D2"] = w.labels["D2"].model_copy(update={"valid_until": 0})
        elif cause == "missing":
            del w.stock[task.store]["D2"]
        else:
            raise ValueError(cause)
        worlds[snapshot] = w
    return m.model_copy(update={"worlds": worlds, "tasks": (task,)}), task


def table(path, rows):
    with path.open("w", newline="", encoding="utf8") as out:
        writer = csv.DictWriter(out, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main():
    m = load_manifest(DEFAULT)
    validate_gold(m)
    OUT.mkdir(parents=True, exist_ok=True)
    fits = calibrate(m)
    meta = {
        "config": CONFIG,
        "code_hash": version_hash(),
        "development_hash": hashlib.sha256(DEFAULT.read_bytes()).hexdigest(),
        "calibration": fits,
    }
    block = digest(meta)
    (OUT / "config.json").write_bytes(encoded(dict(**meta, block=block)))
    rows, tables, scales = [], [], []
    for cap, pol in product([*CONFIG["caps"], CONFIG["diagnostic_cap"]], CONFIG["policies"]):
        group = []
        for t in m.tasks:
            row, metric = run_one(m, t, pol, cap, fits[t.familyId], block)
            rows.append(row)
            group.append((t, metric))
        for name, subset in [
            ("all", group),
            ("no-opportunity", [g for g in group if not g[0].adaptive_opportunity]),
            ("opportunity", [g for g in group if g[0].adaptive_opportunity]),
        ]:
            for metric, v in metrics([x for _, x in subset]).items():
                item = (
                    v
                    if isinstance(v, dict)
                    else {"numerator": None, "denominator": None, "value": v}
                )
                tables.append(dict(policy=pol, cap=cap, group=name, metric=metric, **item))
    for k, pol in product(CONFIG["sizes"], CONFIG["policies"]):
        fixture, t = scale_fixture(m, k)
        cap = 10 * k * k + 20
        row, (score, tr) = run_one(fixture, t, pol, cap, fits["all-development"], block)
        rows.append(row)
        scales.append(
            {
                "k_per_role": k,
                "policy": pol,
                "sku_count": 2 * k,
                "combinations": k * k,
                "visited": row["visited"],
                "simulated": sum(tr.simulated_hops.values()),
                "cache_hits": tr.cache_hits,
                "solver_ns": tr.runtime_ns,
                "success": score.success,
            }
        )
    for cause, pol in product(("expired", "missing"), CONFIG["policies"]):
        fixture, task = evidence_fixture(m, cause)
        row, _ = run_one(fixture, task, pol, 100, fits[task.familyId], block)
        rows.append(row)
    controls = []
    catalog = tuple((sku, m.products[v.product].role) for sku, v in m.variants.items())
    for t in m.tasks:
        slots = parse_catalog(t.utterance, t.store, t.principal, t.allowed, catalog)
        if slots is None:
            controls.append(
                {
                    "task": t.taskId,
                    "mode": "rules-catalog",
                    "cap": None,
                    "policy": None,
                    "result": "unsupported_grammar",
                    "success": None,
                }
            )
        for mode in ("rules-catalog", "gold-slots-gold-pool"):
            if (
                mode == "rules-catalog"
                and slots is None
                or mode == "gold-slots-gold-pool"
                and t.goal != "basket"
            ):
                continue
            # Full closed domain, including every infeasible basket; no outcome filtering.
            task = (
                t.model_copy(update={"candidates": t.domain})
                if mode == "gold-slots-gold-pool"
                else t
            )
            for cap, pol in product(CONFIG["caps"], CONFIG["policies"]):
                row, _ = run_one(
                    m,
                    task,
                    pol,
                    cap,
                    fits[t.familyId],
                    block,
                    slots if mode == "rules-catalog" else None,
                    mode,
                )
                rows.append(row)
                controls.append(
                    {
                        "task": t.taskId,
                        "mode": mode,
                        "cap": cap,
                        "policy": pol,
                        "result": row["result"]["status"],
                        "success": row["score"]["success"],
                    }
                )
    table(OUT / "controls.csv", controls)
    table(OUT / "metrics.csv", tables)
    table(OUT / "scaling.csv", scales)
    (OUT / "runs.jsonl.gz").write_bytes(
        gzip.compress(b"".join(encoded(row) + b"\n" for row in rows), mtime=0)
    )


if __name__ == "__main__":
    main()
