"""Development-only Phase 3E pilot. SQLite stores each terminal run atomically."""

import argparse
import gzip
import hashlib
import json
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from math import ceil, sqrt
from pathlib import Path
from random import Random
from statistics import NormalDist, mean, variance

from app.execution_contract import COST_MODEL
from app.models import AgentResult, Basket, ExecutionTrace, OracleResult
from research import phase3b, phase3c
from research.dataset import load_manifest
from research.evaluation import METRIC_VERSION, metrics
from research.llm_baselines import State, retrieve
from research.oracle import ORACLE_VERSION, enumerate_domain, evaluate
from research.phase3b import digest, encoded
from research.runner import DEFAULT, ROOT, validate_gold, version_hash

OUT = DEFAULT.parents[3] / "docs/ai-agent/03-baseline/3e-pilot-evaluation/results"
CONFIG = {
    "split": "development",
    "policies": ["A", "F", "H"],
    "caps": [7, 10, 14, 100],
    "reference_cap": 14,
    "candidate_caps": [1, 2, 4],
    "bootstrap_reps": 2000,
    "seed": 31,
    "llm_block": phase3c.CONFIG,
    "real_llm": "BLOCKED",
    "semantic_retrieval": "NOT_RUN",
    "backend_live": "NOT_RUN",
}


class Checkpoint:
    def __init__(self, db, block):
        self.db, self.block = db, block
        db.execute("""CREATE TABLE IF NOT EXISTS entries
                   (block TEXT, arm TEXT, cap INTEGER, task TEXT, family TEXT, payload TEXT NOT NULL,
                    PRIMARY KEY(block,arm,cap,task))""")

    def lookup(self, arm, cap, task):
        row = self.db.execute(
            "SELECT payload FROM entries WHERE block=? AND arm=? AND cap=? AND task=?",
            (self.block, arm, cap, task),
        ).fetchone()
        return json.loads(row[0]) if row else None

    def save(self, arm, cap, task, family, payload):
        with self.db:
            self.db.execute(
                "INSERT INTO entries VALUES (?,?,?,?,?,?)",
                (self.block, arm, cap, task, family, encoded(payload).decode()),
            )


def row_score(row):
    return row.get("score", row.get("oracle"))


def hops(row):
    return sum(row["trace"]["simulated_hops"].values())


def observations(row):
    return row["trace"]["observations"]


def catalog_for(m):
    catalog = tuple((sku, m.products[v.product].role) for sku, v in m.variants.items())
    attributes = {
        sku: {"brand": m.products[v.product].brand, "edition": v.edition}
        for sku, v in m.variants.items()
    }
    return catalog, attributes


def opportunity(m, t, h_row, diagnostic_row):
    baskets = [m.baskets[k] for k in t.candidates]
    variants = Counter(i.sku for b in baskets for i in b.items)
    contradictory = (
        t.hard.units is not None and t.hard.roles and t.hard.units != sum(t.hard.roles.values())
    )
    optional = (
        set(t.allowed) & {"detail", "ingredients", "preview"}
        if t.goal == "basket" and baskets and not contradictory
        else set()
    )
    if not t.hard.avoid:
        optional.discard("ingredients")
    if len(baskets) == 1 and "detail" in t.allowed:
        optional.discard("preview")
    a, b = (m.worlds[key] for key in t.snapshots)
    stock_changes = any(
        a.stock.get(t.store, {}).get(sku) != b.stock.get(t.store, {}).get(sku) for sku in variants
    )
    suffix = "@" + t.hard.coupon if t.hard.coupon else ""
    quote_changes = any(a.quotes.get(k + suffix) != b.quotes.get(k + suffix) for k in t.candidates)
    expired_label = any(
        e is not None and a.tick <= e.valid_until < b.tick
        for sku in variants
        if t.hard.avoid
        if (e := a.labels.get(sku)) is not None
    )
    label_changes = bool(
        t.hard.avoid and any(a.labels.get(sku) != b.labels.get(sku) for sku in variants)
    )
    coupon_changes = bool(
        t.hard.coupon and a.coupon_owner.get(t.hard.coupon) != b.coupon_owner.get(t.hard.coupon)
    )
    early_or_missing = False
    for o in observations(h_row):
        if o["stage"] == "T0" and o["code"] == 200 and o["action"]["tool"] == "preview":
            basket = o["action"]["basket"]
            key = Basket.model_validate(basket).key() + (
                "@" + basket["coupon"] if basket["coupon"] else ""
            )
            if b.quotes.get(key) != o["data"].get("amount"):
                early_or_missing = True
    return {
        "task": t.taskId,
        "family": t.familyId,
        "basket_task": t.goal == "basket",
        "seed_opportunity": t.adaptive_opportunity,
        "optional_checks": sorted(optional),
        "multiple_optional": len(optional) >= 2,
        "shared_variant_potential": any(n > 1 for n in variants.values()) and "detail" in optional,
        "reuse_observed": h_row["trace"]["cache_hits"] > 0,
        "dependency_any": bool(
            baskets and "directory" in t.allowed and {"stock", "preview"} & set(t.allowed)
        ),
        "optional_dependency": "ingredients" in optional and "detail" in optional,
        "stale_relevant_state": bool(
            stock_changes
            or quote_changes
            or expired_label
            or label_changes
            or coupon_changes
            or a.directory != b.directory
        ),
        "stale_t0_quote_observed": early_or_missing,
        "budget_blocked": h_row["result"]["status"] == "budget_exhausted",
        "budget_pressure": h_row["trace"]["exhausted"]
        or (
            h_row["trace"]["remaining_calls"] is not None and h_row["trace"]["remaining_calls"] <= 1
        ),
        "lost_success_vs_cap100": row_score(diagnostic_row)["success"]
        and not row_score(h_row)["success"],
    }


def lexical(m, catalog, attributes):
    cases = []
    for task in m.tasks:
        if task.goal != "basket":
            continue
        state = State(
            task.store,
            task.principal,
            None,
            task.allowed,
            {k: m.baskets[k] for k in task.candidates},
            catalog,
            None,
        )
        ranked = [
            d["basket_key"]
            for d in retrieve(task.utterance, state, max(CONFIG["candidate_caps"]), attributes)
        ]
        truth, _ = enumerate_domain(m, task)
        feasible = {k for k, value in truth.items() if value == "SATISFIED"}
        cases.append(
            {
                "task": task.taskId,
                "family": task.familyId,
                "ranked": ranked,
                "feasible_domain": sorted(feasible),
                "feasible_declared_C": sorted(feasible & set(task.candidates)),
                "hit": {str(k): bool(set(ranked[:k]) & feasible) for k in CONFIG["candidate_caps"]},
            }
        )
    return cases


def grouping_summary(rows):
    traces = [
        (OracleResult.model_validate(row_score(r)), ExecutionTrace.model_validate(r["trace"]))
        for r in rows
    ]
    summary = metrics(traces)
    summary.pop("algorithm_runtime_ns")  # Runtime coverage differs between previous runners.
    summary["all_rows"] = len(rows)
    events = [e for r in rows for e in r.get("gateway", ())]
    summary["mock_model_attempts"] = len(events)
    summary["mock_input_tokens"] = sum(
        (e.get("usage") or {}).get("input_tokens", 0) for e in events
    )
    summary["mock_output_tokens"] = sum(
        (e.get("usage") or {}).get("output_tokens", 0) for e in events
    )
    summary["model_measurement"] = "mock" if events else "none"
    return summary


def paired(a, b, measure, *, task_only=False):
    indexed = {r["task"]: r for r in b}
    by_family = defaultdict(list)
    for row in a:
        if task_only and row_score(row)["protocol"]:
            continue
        by_family[row["family"]].append(measure(row) - measure(indexed[row["task"]]))
    values = [mean(group) for _, group in sorted(by_family.items())]
    rng = Random(CONFIG["seed"])
    draws = sorted(
        mean(rng.choices(values, k=len(values))) for _ in range(CONFIG["bootstrap_reps"])
    )
    low = draws[int(0.025 * len(draws))]
    high = draws[int(0.975 * len(draws)) - 1]
    return {
        "families": len(values),
        "mean": mean(values),
        "sample_variance": variance(values),
        "sd": sqrt(variance(values)),
        "bootstrap_95_descriptive": [low, high],
        "positive": sum(v > 0 for v in values),
        "negative": sum(v < 0 for v in values),
        "tied": sum(v == 0 for v in values),
        "family_delta": dict(zip(sorted(by_family), values, strict=True)),
    }


def power_grid(scale):
    normal = NormalDist()
    z = normal.inv_cdf(0.975)
    target = normal.inv_cdf(0.8)
    rows = []
    # Continuous cost: scenarios use dispersion in simulated hops, not HTTP.
    for units in sorted({sd for sd in (scale, 0.5, 1.0, 2.0) if sd > 0}):
        for effect in (0.25, 0.5, 1.0):
            n = ceil(((z + target) * units / effect) ** 2)
            rows.append(
                {
                    "endpoint": "cost_superiority",
                    "sd": units,
                    "effect": effect,
                    "n80_normal": n,
                    "power_at_96": normal.cdf(sqrt(96) * effect / units - z),
                }
            )
    # Binary NI at true delta=0 against a three percentage point loss.
    for discordance in (0.02, 0.05, 0.10, 0.20):
        for margin in (0.03, 0.05):
            n = ceil((z + target) ** 2 * discordance / margin**2)
            rows.append(
                {
                    "endpoint": "paired_binary_noninferiority",
                    "discordance": discordance,
                    "margin": margin,
                    "n80_normal": n,
                    "power_at_96": normal.cdf(sqrt(96) * margin / sqrt(discordance) - z),
                }
            )
    return rows


def oracle_probes(m, diagnostic):
    by_task = {r["task"]: r for r in diagnostic}
    tasks = {t.taskId: t for t in m.tasks}
    original = by_task["U04"]
    result = AgentResult.model_validate(original["result"])
    trace = ExecutionTrace.model_validate(original["trace"])
    t = tasks["U04"]
    missing = [o for o in trace.observations if o.stage != "T1" or o.action.tool != "stock"]
    changes = [
        ("intact", result, trace, True),
        ("changed_amount", result.model_copy(update={"amount": result.amount + 1}), trace, False),
        ("missing_final_stock", result, trace.model_copy(update={"observations": missing}), False),
        (
            "t0_stock_only",
            result,
            trace.model_copy(
                update={
                    "observations": [
                        o.model_copy(update={"stage": "T0"}) if o.action.tool == "stock" else o
                        for o in trace.observations
                    ]
                }
            ),
            False,
        ),
    ]
    checks = [
        {"probe": name, "expected": expected, "observed": evaluate(m, t, r, tr).valid}
        for name, r, tr, expected in changes
    ]
    denial = evaluate(
        m, tasks["U22"], AgentResult(protocol_code=403), ExecutionTrace(termination="403")
    )
    checks.append(
        {
            "probe": "server_denial_without_dispatch",
            "expected": False,
            "observed": denial.compliant,
            "note": "backend denial requires a scoped admitted dispatch",
        }
    )
    return checks


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf8")


def run(output, checkpoint, limit=None):
    m = load_manifest(DEFAULT)
    validate_gold(m)
    fits = phase3b.calibrate(m)
    catalog, attrs = catalog_for(m)
    audit = OUT.parents[1] / "3d-backend-contracts/results/contract-audit.json"
    manifest = {
        "config": CONFIG,
        "development_sha256": hashlib.sha256(DEFAULT.read_bytes()).hexdigest(),
        "source_sha256": version_hash(),
        "fit_sha256": digest(fits),
        "oracle_version": ORACLE_VERSION,
        "metric_version": METRIC_VERSION,
        "cost_model": COST_MODEL,
        "backend_audit_sha256": hashlib.sha256(audit.read_bytes()).hexdigest(),
        "rows_planned": len(m.tasks)
        * (
            len(CONFIG["caps"]) * len(CONFIG["policies"])
            + len(phase3c.ARMS) * len(phase3c.CONFIG["llm_attempt_caps"])
        ),
    }
    block = digest(manifest)
    output.mkdir(parents=True, exist_ok=True)
    checkpoint.parent.mkdir(parents=True, exist_ok=True)
    write_json(output / "manifest.json", {**manifest, "block_hash": block})
    rows = []
    groups = {}
    computed = reused = 0
    grid = [("B0-" + p, cap) for cap in CONFIG["caps"] for p in CONFIG["policies"]]
    grid += [(arm, cap) for cap in phase3c.CONFIG["llm_attempt_caps"] for arm in phase3c.ARMS]
    with closing(sqlite3.connect(checkpoint, timeout=10)) as db:
        ledger = Checkpoint(db, block)
        for arm, cap in grid:
            group = []
            for t in m.tasks:
                row = ledger.lookup(arm, cap, t.taskId)
                if row is None:
                    if limit is not None and computed >= limit:
                        return {
                            "block": block,
                            "computed": computed,
                            "reused": reused,
                            "complete": False,
                        }
                    fit = fits[t.familyId]
                    if arm in ("B0-A", "B0-F", "B0-H"):
                        row, _ = phase3b.run_one(m, t, arm[-1], cap, fit, block)
                    else:
                        row = phase3c.run(m, t, arm, cap, fit, catalog, run_key=block)
                    row.update(pilot_arm=arm, pilot_cap=cap, pilot_block=block)
                    ledger.save(arm, cap, t.taskId, t.familyId, row)
                    computed += 1
                else:
                    reused += 1
                group.append(row)
            groups[f"{arm}/{cap}"] = group
            rows.extend(group)
    ref = CONFIG["reference_cap"]
    h = groups[f"B0-H/{ref}"]
    diagnostic = groups["B0-H/100"]
    opportunities = [
        opportunity(m, t, r, d) for t, r, d in zip(m.tasks, h, diagnostic, strict=True)
    ]
    summary = {key: grouping_summary(group) for key, group in groups.items()}
    differences = {}
    for cap in CONFIG["caps"]:
        for base in ("A", "F"):
            for name, measure in (
                ("simulated_cost", hops),
                ("task_success", lambda r: int(row_score(r)["success"])),
            ):
                differences[f"{base}-H/{cap}/{name}"] = paired(
                    groups[f"B0-{base}/{cap}"],
                    groups[f"B0-H/{cap}"],
                    measure,
                    task_only=name == "task_success",
                )
    comparisons = {
        f"{a}-B2/{cap}": paired(
            groups[f"{a}/{cap}"],
            groups[f"B2/{cap}"],
            lambda r: int(row_score(r)["success"]),
            task_only=True,
        )
        for cap in phase3c.CONFIG["llm_attempt_caps"]
        for a in ("B0-rule", "B0-llm", "B1")
    }
    scale = differences["F-H/100/simulated_cost"]["sd"]
    (output / "raw.jsonl.gz").write_bytes(
        gzip.compress(b"".join(encoded(r) + b"\n" for r in rows), mtime=0)
    )
    write_json(output / "metrics.json", summary)
    write_json(
        output / "mock_nlu_tools.json",
        {
            key: phase3c.summarize(group)
            for key, group in groups.items()
            if not key.startswith(("B0-A/", "B0-F/", "B0-H/"))
        },
    )
    write_json(output / "opportunity.json", opportunities)
    write_json(output / "retrieval.json", lexical(m, catalog, attrs))
    write_json(output / "oracle_probes.json", oracle_probes(m, diagnostic))
    write_json(output / "paired.json", {**differences, "mock_contrasts": comparisons})
    write_json(output / "power.json", power_grid(scale))
    return {"block": block, "computed": computed, "reused": reused, "complete": True}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--checkpoint", type=Path, default=ROOT / ".runs/phase3e.sqlite3")
    parser.add_argument("--limit-new", type=int)
    args = parser.parse_args()
    print(json.dumps(run(args.output, args.checkpoint, args.limit_new)))


if __name__ == "__main__":
    main()
