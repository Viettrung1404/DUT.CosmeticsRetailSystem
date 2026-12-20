"""Development-only one-step exploration through the B0 dispatch and simulator ledger."""

import argparse
import gzip
import hashlib
import json
import math
import random
from collections import Counter
from copy import copy
from itertools import product
from pathlib import Path
from time import perf_counter_ns

from app.deterministic import Baseline
from app.evidence_state import STATE_VERSION, action_registry
from app.execution_contract import COST_MODEL
from app.models import (
    Basket,
    BasketItem,
    BudgetConstraint,
    Evidence,
    ExecutionBudget,
    Product,
    ProductVariant,
)
from app.verification_utility import (
    CATEGORICAL,
    FEATURE_VERSION,
    LABEL_VERSION,
    NULLABLE,
    NUMERIC,
    Features,
    extract,
    fit,
    predict,
    utility_label,
)
from research import phase3b, phase3e, phase3f
from research.dataset import (
    EnvironmentEvent,
    EnvironmentSnapshot,
    Fault,
    Manifest,
    TaskFamily,
    load_manifest,
)
from research.environment import Ledger, Simulator
from research.runner import DEFAULT, version_hash

VERSION = "4a-generator-v1"
SEED = 401
OUT = DEFAULT.parents[3] / "docs/ai-agent/04-proposed-method/4a-evidence-and-estimation/artifacts"


def synthetic_manifest(base, seed):
    rng = random.Random(seed)
    products, variants, baskets, worlds, families, tasks = {}, {}, {}, {}, [], []
    store = next(s.id for s in base.stores.values() if s.kind == "STORE")
    template = next(t for t in base.tasks if t.goal == "basket")
    profiles = product(
        (1, 2, 3), ("single", "shared", "grid"), ("clean", "partial", "drift", "tight")
    )
    for index, (role_count, topology, regime) in enumerate(profiles):
        task_id = f"4a-{role_count}-{topology}-{regime}"
        family = (
            f"4a-1-alternatives-{regime}" if role_count == 1 and topology != "single" else task_id
        )
        if not any(f.id == family for f in families):
            families.append(TaskFamily(id=family, split="development"))
        roles = {f"4a-role-{j}": 1 for j in range(role_count)}
        variants_by_role, labels, qty = [], {}, {}
        for j, role in enumerate(roles):
            options = 1 if topology == "single" or (topology == "shared" and j > 0) else 2
            skus = [f"S{index:02}-{j}-{i}" for i in range(options)]
            variants_by_role.append(skus)
            for k, sku in enumerate(skus):
                products[sku] = Product(id=sku, role=role, brand=("N" if k else "M"))
                variants[sku] = ProductVariant(id=sku, product=sku, edition="v1")
                qty[sku] = 2 if regime == "clean" else rng.choice((0, 1, 2, 2))
                completeness = (
                    "full" if regime == "clean" else rng.choice(("full", "key", "conflict", "full"))
                )
                labels[sku] = Evidence(
                    scope={"sku": sku, "edition": "v1"},
                    source=f"synthetic:label:{sku}",
                    version="v1",
                    observed_at=0,
                    valid_until=0 if regime == "drift" and k else 3,
                    completeness=completeness,
                    ingredients=("X",) if regime != "clean" and rng.randrange(4) == 0 else (),
                )
        group = [
            Basket(store=store, items=tuple(BasketItem(sku=sku) for sku in skus))
            for skus in product(*variants_by_role)
        ]
        baskets.update((b.key(), b) for b in group)
        quotes = {b.key(): 100_000 * role_count + rng.randrange(-20, 21) * 1000 for b in group}
        snapshots = (task_id + "-T0", task_id + "-T1")
        for stage, world_id in enumerate(snapshots):
            amounts, prices = qty.copy(), quotes.copy()
            if stage and regime == "drift":
                first = next(iter(amounts))
                amounts[first] = 0 if amounts[first] else 1
                prices[group[0].key()] += 30_000
            worlds[world_id] = EnvironmentSnapshot(
                stage=f"T{stage}",
                tick=stage,
                labels=labels,
                stock={store: amounts},
                quotes=prices,
                faults=(Fault(tool="preview", code=504),)
                if regime == "partial" and index % 3 == 1
                else (),
            )
        reserve = role_count + 1
        cap = reserve + 2 if regime == "tight" else 16
        tasks.append(
            template.model_copy(
                update={
                    "taskId": task_id,
                    "familyId": family,
                    "provenance": f"synthetic:{VERSION}/{task_id}",
                    "store": store,
                    "target": "",
                    "utterance": "Synthetic calibration basket",
                    "hard": template.hard.model_copy(
                        update={
                            "roles": roles,
                            "units": role_count,
                            "required": (),
                            "coupon": None,
                            "avoid": "X" if regime != "clean" or index % 2 else None,
                        }
                    ),
                    "soft": template.soft.model_copy(
                        update={
                            "brand": "M" if topology != "single" and index % 2 else None,
                            "prefer_sku": None,
                            "minimize_price": topology == "grid" and index % 2 == 0,
                        }
                    ),
                    "budget": BudgetConstraint(
                        description="synthetic threshold", op="LE", amount=100_000 * role_count
                    ),
                    "resources": ExecutionBudget(calls=cap, simulated=cap, reserve=reserve),
                    "t1_remaining_cap": reserve + 1 if regime == "tight" else None,
                    "snapshots": snapshots,
                    "domain": tuple(b.key() for b in group),
                    "candidates": tuple(b.key() for b in group),
                    "allowed": ("directory", "detail", "ingredients", "preview", "stock"),
                    "event": EnvironmentEvent(
                        stage="T1", kind="stock_change" if regime == "drift" else "sham"
                    ),
                    "expected": "insufficient_evidence",
                    "acceptable": (),
                    "answer_gold": "",
                    "protocol": None,
                    "adaptive_opportunity": len(group) > 1 and regime != "clean",
                }
            )
        )
    return Manifest(
        version=VERSION,
        currency="VND",
        products=products,
        variants=variants,
        stores=base.stores,
        orders={},
        baskets=baskets,
        worlds=worlds,
        families=tuple(families),
        tasks=tuple(tasks),
    )


def session(manifest, task, stage, prefix):
    ledger = Ledger(task.resources, clock=lambda: 0)
    env = Simulator(manifest, task, ledger)
    agent = Baseline(
        phase3b.project(manifest, task),
        "F",
        {},
        env.call,
        env.begin_final,
        capacity=env.capacity,
    )
    # A T1 anchor with a T0 optional prefix observes invalidation, including sham.
    if stage == 1:
        agent.tick = manifest.worlds[task.snapshots[0]].tick
        for operation in ("directory", "detail", "preview"):
            agent.execute_next(
                lambda _, options, operation=operation: next(
                    (a for a in options if a.operation == operation), None
                )
            )
        env.advance()
    agent.stage = f"T{stage}"
    agent.tick = manifest.worlds[task.snapshots[stage]].tick
    for key in prefix:
        check = next(a for a in action_registry(agent.observation_state()) if a.id == key)
        agent.execute_check(check)
    return agent


def fork(agent):
    """Clone mutable execution state while sharing the read-only fixture."""
    env = agent.transport.__self__.fork()
    branch = copy(agent)
    branch.transport, branch.begin_final, branch.capacity = env.call, env.begin_final, env.capacity
    branch.cache = agent.cache.copy()
    branch.observed = agent.observed.copy()
    branch.performed = agent.performed.copy()
    branch.log = agent.log.copy()
    branch.invalidations = agent.invalidations.copy()
    branch.rejected = agent.rejected.copy()
    return branch


def explore(manifest, task, seed):
    if task.goal != "basket" or not task.candidates:
        return
    for stage in (0, 1):
        frontier = [((), session(manifest, task, stage, ()))]
        for depth in range(6):
            children = []
            for prefix, agent in frontier:
                before = agent.observation_state()
                for check in sorted(action_registry(before), key=lambda a: a.id):
                    if not check.eligible:
                        continue
                    clone = fork(agent)
                    features = extract(before, check)
                    clone.execute_check(check)
                    yield {
                        "source": manifest.version,
                        "task": task.taskId,
                        "family": task.familyId,
                        "stage": stage,
                        "state": phase3b.digest([task.taskId, stage, prefix]),
                        "action": check.id,
                        "features": features.model_dump(),
                        "label": utility_label(before, clone.observation_state()),
                    }
                    children.append(((*prefix, check.id), clone))
            # State sampling depends on eligible action IDs, never on utility labels.
            frontier = sorted(
                children,
                key=lambda child: phase3b.digest([seed, task.taskId, stage, depth, child[0]]),
            )[:3]


def partition(rows, seed):
    """Stratify corpus of origin, keeping sibling tasks and all action rows together."""
    groups = {}
    for row in rows:
        groups.setdefault(row["source"], set()).add(row["family"])
    validation = set()
    for families in groups.values():
        ordered = sorted(families, key=lambda k: phase3b.digest([seed, k]))
        validation.update(ordered[: max(1, len(ordered) // 3)])
    return [row for row in rows if row["family"] not in validation], [
        row for row in rows if row["family"] in validation
    ]


def evaluate_predictions(scored):
    n = len(scored)
    positives = sum(y for _, y in scored)
    if not n:
        return {"rows": 0, "positive": 0}
    predicted = sum(p >= 0.5 for p, _ in scored)
    tp = sum(p >= 0.5 and y for p, y in scored)
    groups = Counter(p for p, _ in scored)
    group_positives = Counter(p for p, y in scored if y)
    curve, previous, cumulative, ap = [], 0, 0, 0.0
    for p in sorted(groups, reverse=True):
        previous += groups[p]
        cumulative += group_positives[p]
        if positives:
            ap += (group_positives[p] / positives) * (cumulative / previous)
    for i in range(10):
        batch = [(p, y) for p, y in scored if min(9, int(p * 10)) == i]
        if batch:
            curve.append(
                {
                    "bin": i,
                    "rows": len(batch),
                    "prediction": sum(p for p, _ in batch) / len(batch),
                    "frequency": sum(y for _, y in batch) / len(batch),
                }
            )

    return {
        "rows": n,
        "positive": positives,
        "brier": sum((p - y) ** 2 for p, y in scored) / n,
        "log_loss": -sum(math.log(max(1e-15, p if y else 1 - p)) for p, y in scored) / n,
        "precision_at_0.5": tp / predicted if predicted else None,
        "recall_at_0.5": tp / positives if positives else None,
        "average_precision": ap if positives and positives < n else None,
        "calibration": curve,
    }


def write(path, data):
    path.write_text(
        json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf8",
        newline="\n",
    )


def run(output, seed):
    output.mkdir(parents=True, exist_ok=True)
    dev = load_manifest(DEFAULT)
    generated = synthetic_manifest(dev, seed)
    rows = [row for m in (dev, generated) for t in m.tasks for row in explore(m, t, seed)]
    train, validation = partition(rows, seed)

    def examples(rows):
        return [(Features.model_validate(r["features"]), r["label"]["meaningful"]) for r in rows]

    model = fit(examples(train))
    write(output / "model.json", model)
    evaluated = examples(validation)
    report = {}
    for method in ("M0", "M1", "M2"):
        start = perf_counter_ns()
        predictions = [predict(model, method, f) for f, _ in evaluated]
        latency = (perf_counter_ns() - start) / len(evaluated)
        scored = list(zip(predictions, (y for _, y in evaluated), strict=True))
        operations = {f.operation for f, _ in evaluated}
        by_missing = lambda f: "high" if f.missing_constraints >= 0.5 else "low"
        families = {}
        for row, prediction in zip(validation, scored, strict=True):
            families.setdefault(row["family"], []).append(prediction)
        family_metrics = [evaluate_predictions(group) for group in families.values()]
        method_artifact = {
            "M0": {"M0": model["M0"]},
            "M1": {k: model[k] for k in ("global_smoothed", "conditional", "operation")},
            "M2": model,
        }[method]
        report[method] = {
            "prediction_payload_bytes": len(phase3b.encoded(method_artifact)),
            "family_macro_brier": sum(x["brier"] for x in family_metrics) / len(families),
            "family_macro_log_loss": sum(x["log_loss"] for x in family_metrics) / len(families),
            **evaluate_predictions(scored),
            "mean_inference_ns": latency,
            "by_operation": {
                op: evaluate_predictions(
                    [s for (f, _), s in zip(evaluated, scored, strict=True) if f.operation == op]
                )
                for op in sorted(operations)
            },
            "by_missing_evidence": {
                level: evaluate_predictions(
                    [
                        s
                        for (f, _), s in zip(evaluated, scored, strict=True)
                        if by_missing(f) == level
                    ]
                )
                for level in ("low", "high")
            },
            "by_source": {
                source: evaluate_predictions(
                    [s for r, s in zip(validation, scored, strict=True) if r["source"] == source]
                )
                for source in sorted({r["source"] for r in validation})
            },
        }
    write(
        output / "evaluation.json",
        {
            "models": report,
            "artifact_bytes": (output / "model.json").stat().st_size,
            "train_positive": sum(y for _, y in examples(train)),
        },
    )
    write(
        output / "feature-schema.json",
        {
            "version": FEATURE_VERSION,
            "schema": Features.model_json_schema(),
            "categorical": CATEGORICAL,
            "numeric_divisors": NUMERIC,
            "nullable": NULLABLE,
            "clip": [-3, 3],
        },
    )
    output_data = {
        **{
            name: [dict(row, calibration_split=name) for row in block]
            for name, block in (("train", train), ("validation", validation))
        }
    }
    payload = b"".join(phase3b.encoded(r) + b"\n" for block in output_data.values() for r in block)
    (output / "calibration.jsonl.gz").write_bytes(gzip.compress(payload, mtime=0))
    write(output / "synthetic-scenarios.json", generated.model_dump(mode="json"))
    write(
        output / "manifest.json",
        {
            "generator": VERSION,
            "source_sha256": version_hash(),
            "synthetic_families": len(generated.families),
            "excluded_original_cases": {
                t.taskId: t.goal for t in dev.tasks if t.goal != "basket" or not t.candidates
            },
            "seed": seed,
            "features": FEATURE_VERSION,
            "labels": LABEL_VERSION,
            "state": STATE_VERSION,
            "cost": COST_MODEL,
            "base_cases": len(dev.tasks),
            "base_families": len(dev.families),
            "synthetic_cases": len(generated.tasks),
            "development_sha256": hashlib.sha256(DEFAULT.read_bytes()).hexdigest(),
            "calibration_sha256_uncompressed": hashlib.sha256(payload).hexdigest(),
            "labels_definition": "any(newly_ready, violation, pruned, order_changed); resolved_groups auxiliary",
            "splits": {
                name: {
                    "families": sorted({r["family"] for r in block}),
                    "rows": len(block),
                    "rows_by_source": dict(Counter(r["source"] for r in block)),
                    "positive": sum(r["label"]["meaningful"] for r in block),
                }
                for name, block in output_data.items()
            },
            "sha256": {
                name: hashlib.sha256((output / name).read_bytes()).hexdigest()
                for name in (
                    "calibration.jsonl.gz",
                    "feature-schema.json",
                    "model.json",
                    "evaluation.json",
                    "synthetic-scenarios.json",
                )
            },
        },
    )


def baseline_compare(before_dir, after_dir, output):
    before = {phase3f.key(r): r for r in phase3f.read_raw(before_dir / "raw.jsonl.gz")}
    after = {phase3f.key(r): r for r in phase3f.read_raw(after_dir / "raw.jsonl.gz")}
    if before.keys() != after.keys():
        raise ValueError("development matrices do not match")
    fields = ("status_correct", "status_matches_expected", "success", "safe_failure", "valid")

    def signature(row):
        return (
            row["result"],
            row["trace"]["logical_calls"],
            row["trace"]["simulated_hops"],
            [(o["action"], o["code"], o["stage"]) for o in row["trace"]["observations"]],
        )

    write(
        output,
        {
            "rows": len(before),
            "manifests": {
                phase: json.loads((path / "manifest.json").read_bytes())
                for phase, path in (("before", before_dir), ("after", after_dir))
            },
            "behavior_or_cost_changes": [
                k for k in sorted(before) if signature(before[k]) != signature(after[k])
            ],
            "score_changes": [
                {
                    "key": k,
                    "before": {f: phase3e.row_score(before[k]).get(f) for f in fields},
                    "after": {f: phase3e.row_score(after[k]).get(f) for f in fields},
                }
                for k in sorted(before)
                if any(
                    phase3e.row_score(before[k]).get(f) != phase3e.row_score(after[k]).get(f)
                    for f in fields
                )
            ],
            "metrics": {
                phase: json.loads((path / "metrics.json").read_bytes())
                for phase, path in (("before", before_dir), ("after", after_dir))
            },
        },
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--baseline-before", type=Path)
    parser.add_argument("--baseline-after", type=Path)
    args = parser.parse_args()
    if bool(args.baseline_before) != bool(args.baseline_after):
        parser.error("both baseline inputs are required")
    run(args.output, args.seed)
    if args.baseline_before:
        baseline_compare(
            args.baseline_before, args.baseline_after, args.output / "baseline-before-after.json"
        )


if __name__ == "__main__":
    main()
