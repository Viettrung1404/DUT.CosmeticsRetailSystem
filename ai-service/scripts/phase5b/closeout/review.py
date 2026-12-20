"""Create and verify an opaque projection of the previously selected review cases."""

import argparse
import hashlib
import hmac
import json
import re
import secrets
from collections import Counter, defaultdict
from math import ceil
from pathlib import Path
from random import Random
from types import SimpleNamespace

from scripts.phase5b.reference import evaluate_world

REPO = Path(__file__).resolve().parents[4]
OUT = REPO / "docs/ai-agent/05-experimental-evaluation/5b-independent-benchmark"
PACK = OUT / "annotation-v2"
PRIVATE = OUT / "evaluator-only"
VERSION = "phase5b-blind-review-v2"
OLD_FINGERPRINT = "1e879277c0c523929e0cf772cfa58bec862353b39d43d66c2d9e5ab1af0ca94a"
OLD_ID = re.compile(r"\bb5-[\w-]+")
TASK_FIELDS = (
    "utterance",
    "principal",
    "store",
    "target",
    "candidates",
    "domain",
    "allowed",
    "resources",
    "t1_remaining_cap",
    "snapshots",
)


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(path):
    def distinct(items):
        result = {}
        for key, value in items:
            require(key not in result, f"Duplicate JSON key: {key}")
            result[key] = value
        return result

    def invalid(value):
        raise ValueError(f"Invalid JSON number: {value}")

    return json.loads(path.read_bytes(), object_pairs_hook=distinct, parse_constant=invalid)


def write(path, value):
    with path.open("x", encoding="utf-8", newline="\n") as out:
        json.dump(value, out, ensure_ascii=False, indent=2, sort_keys=True)
        out.write("\n")


def check_integrity():
    integrity = read(OUT / "integrity.json")
    body = {k: v for k, v in integrity.items() if k != "benchmark_sha256"}
    require(
        sha(canonical(body)) == integrity["benchmark_sha256"] == OLD_FINGERPRINT,
        "Benchmark fingerprint differs",
    )
    for entry in body["entrypoints"].values():
        require(
            sha((REPO / entry["path"]).read_bytes()) == entry["sha256"],
            f"Historical evidence drift: {entry['path']}",
        )
    return integrity


def maps(record, secret):
    task = record["task"]
    worlds = record["worlds"]
    entity_groups = {
        "S": set(record["variants"]) | {v["product"] for v in record["variants"].values()},
        "M": {p["brand"] for p in record["products"].values()},
        "L": {task["store"]} | {s for w in worlds for s in w["stock"]},
        "U": {
            p
            for p in (
                task["principal"],
                (record["synthetic_order"] or {}).get("owner"),
                *(owner for w in worlds for owner in w["coupon_owner"].values()),
            )
            if p and p != "guest"
        },
        "C": {c for w in worlds for c in w["coupon_owner"]}
        | {q.split("@", 1)[1] for w in worlds for q in w["quotes"] if "@" in q},
        "W": set(task["snapshots"]),
    }
    if task["target"] and task["target"] not in entity_groups["S"]:
        entity_groups["O"] = {task["target"]}
    assigned = set().union(*entity_groups.values())
    # Intentional mention of an order can exist without an order fixture.
    scrubbed = rewrite(task["utterance"], dict.fromkeys(assigned, " "))
    mentions = set(OLD_ID.findall(scrubbed))
    require(
        all(name.endswith("-mentioned-order") for name in mentions), "Unclassified utterance ID"
    )
    entity_groups.setdefault("O", set()).update(mentions)

    def alias(prefix, text):
        return prefix + "-" + hmac.digest(secret, canonical([prefix, text]), "sha256").hex()[:12]

    entities = {x: alias(k, x) for k, group in entity_groups.items() for x in group}
    baskets = {x: alias("B", x) for x in record["baskets"]}
    require(
        len(set(entities.values()) | set(baskets.values())) == len(entities) + len(baskets),
        "Opaque alias collision",
    )
    return alias("R", task["taskId"]), entities, baskets


def rewrite(value, aliases):
    """Rekey both keys and values with a single longest-first substitution pass."""
    pattern = re.compile("|".join(map(re.escape, sorted(aliases, key=lambda k: (-len(k), k)))))

    def visit(node):
        if isinstance(node, str):
            return pattern.sub(lambda m: aliases[m[0]], node)
        if isinstance(node, list):
            return [visit(item) for item in node]
        if isinstance(node, dict):
            mapped = {visit(key): visit(item) for key, item in node.items()}
            require(len(mapped) == len(node), "Projection key collision")
            return mapped
        return node

    return visit(value) if aliases else value


def project(record, data, entities, baskets):
    task = record["task"]
    projected = {k: record[k] for k in ("products", "variants", "synthetic_order")}
    projected["task"] = {k: task[k] for k in TASK_FIELDS}
    stores = {task["store"]} | {s for w in record["worlds"] for s in w["stock"]}
    projected["store_kinds"] = {store: data.stores[store].kind for store in sorted(stores)}
    result = rewrite(projected, entities)
    for k in ("candidates", "domain"):
        result["task"][k] = [baskets[b] for b in task[k]]
    result["baskets"] = {baskets[k]: rewrite(b, entities) for k, b in record["baskets"].items()}
    result["worlds"] = []
    for world in record["worlds"]:
        copy = rewrite({k: v for k, v in world.items() if k != "quotes"}, entities)
        copy["quotes"] = {}
        for key, price in world["quotes"].items():
            basket, sep, coupon = key.partition("@")
            copy["quotes"][baskets[basket] + (sep + entities[coupon] if sep else "")] = price
        result["worlds"].append(copy)
    return result


def check_witnesses(data, task, projection, entities, baskets):
    """Check the independent finite reference on aliases, including quote and label scope."""
    from app.models import Basket, HardConstraint, Product, ProductVariant, SoftConstraint, Store
    from research.dataset import EnvironmentSnapshot

    def invert(mapping):
        return {value: key for key, value in mapping.items()}

    original = task.model_dump(mode="json")
    scope = projection["task"]
    mapped_task = SimpleNamespace(
        **{k: scope[k] for k in ("snapshots", "domain", "candidates", "store", "principal")},
        hard=HardConstraint.model_validate(rewrite(original["hard"], entities)),
        soft=SoftConstraint.model_validate(rewrite(original["soft"], entities)),
        budget=task.budget,
    )
    opaque = SimpleNamespace(
        products={k: Product.model_validate(v) for k, v in projection["products"].items()},
        variants={k: ProductVariant.model_validate(v) for k, v in projection["variants"].items()},
        stores={k: Store(id=k, kind=v) for k, v in projection["store_kinds"].items()},
        baskets={k: Basket.model_validate(v) for k, v in projection["baskets"].items()},
        worlds={
            k: EnvironmentSnapshot.model_validate(v)
            for k, v in zip(scope["snapshots"], projection["worlds"], strict=True)
        },
    )
    for stage in (0, 1):
        before, after = (
            evaluate_world(data, task, stage),
            evaluate_world(opaque, mapped_task, stage),
        )
        for key in ("feasible_d", "feasible_c", "acceptable"):
            require(set(after[key]) == {baskets[b] for b in before[key]}, "Witness drift")
        for old, row in before["baskets"].items():
            require(
                rewrite(after["baskets"][baskets[old]], invert(entities)) == row,
                "Predicate or objective drift",
            )


def build_packet(secret):
    from research.dataset import Manifest

    data = Manifest.model_validate(read(OUT / "held-out-draft.json"))
    old = read(OUT / "blind-review.json")
    groups = defaultdict(list)
    for family, meta in sorted(read(OUT / "lineage.json")["families"].items()):
        groups[meta["stratum"]].append((family, meta["representative"]))
    rng = Random(52026)
    sampled = {
        stratum: list(map(list, sorted(rng.sample(rows, ceil(len(rows) / 4)))))
        for stratum, rows in groups.items()
    }
    require(
        old["seed"] == 52026 and sampled == old["sample_by_stratum"],
        "Legacy sample does not reproduce",
    )
    strata = {task: s for s, group in old["sample_by_stratum"].items() for _, task in group}
    tasks = {t.taskId: t for t in data.tasks}
    records, inverse = [], {}
    for record in old["records"]:
        task = tasks[record["task"]["taskId"]]
        opaque, entities, baskets = maps(record, secret)
        projection = project(record, data, entities, baskets)
        reverse = {v: k for k, v in entities.items()}
        basket_reverse = {v: k for k, v in baskets.items()}
        for name in set(TASK_FIELDS) - {"domain", "candidates"}:
            require(
                rewrite(projection["task"][name], reverse) == record["task"][name],
                f"Semantic source drift in {name}",
            )
        for name in ("products", "variants", "synthetic_order"):
            require(rewrite(projection[name], reverse) == record[name], f"Fact drift: {name}")
        for opaque_world, original_world in zip(
            projection["worlds"], record["worlds"], strict=True
        ):
            restored = rewrite(opaque_world, reverse)
            quotes = {}
            for key, amount in restored["quotes"].items():
                basket, sep, coupon = key.partition("@")
                quotes[basket_reverse[basket] + sep + coupon] = amount
            restored["quotes"] = quotes
            require(restored == original_world, "World, fault or evidence scope drift")
        check_witnesses(data, task, projection, entities, baskets)
        require(opaque not in inverse, "Review alias collision")
        inverse[opaque] = {
            "task_id": task.taskId,
            "family_id": task.familyId,
            "stratum": strata[task.taskId],
            "entities": reverse,
            "baskets": basket_reverse,
        }
        records.append({"review_id": opaque, **projection})
    body = {"review_version": VERSION, "records": sorted(records, key=lambda r: r["review_id"])}
    require(
        len(inverse) == len(strata) == 27
        and Counter(strata.values()) == Counter(r["stratum"] for r in inverse.values()),
        "Sample composition drift",
    )
    require(not OLD_ID.search(canonical(body).decode()), "Semantic ID escaped projection")
    packet = {**body, "review_sha256": sha(canonical(body))}
    return packet, {
        "benchmark_sha256": OLD_FINGERPRINT,
        "review_sha256": packet["review_sha256"],
        "selection_seed": old["seed"],
        "sample_by_stratum": old["sample_by_stratum"],
        "aliases_secret": secret.hex(),
        "review_to_source": inverse,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-new", action="store_true")
    args = parser.parse_args()
    check_integrity()
    target, mapping = PACK / "blind-review-v2.json", PRIVATE / "review-mapping-v2.json"
    if args.write_new:
        require(not target.exists() and not mapping.exists(), "Packet v2 already exists")
        packet, reverse = build_packet(secrets.token_bytes(32))
        target.parent.mkdir(exist_ok=True)
        mapping.parent.mkdir(exist_ok=True)
        write(target, packet)
        write(mapping, reverse)
    else:
        prior = read(mapping)
        packet, reverse = build_packet(bytes.fromhex(prior["aliases_secret"]))
        require(packet == read(target) and prior == reverse, "Review artifacts differ")
    print(packet["review_sha256"], "27 review cases; two-stage witnesses match")


if __name__ == "__main__":
    main()
