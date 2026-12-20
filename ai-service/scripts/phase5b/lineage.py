"""Content and identifier-invariant lineage checks over fixture facts."""

from collections import Counter
from functools import reduce
from itertools import combinations
from math import gcd

from escrow import canonical, digest, require
from reference import evaluate_basket, evidence_state


def signature(value):
    return digest(canonical(value))


def amount_coordinates(data, task):
    quote_keys = [key + (f"@{task.hard.coupon}" if task.hard.coupon else "") for key in task.domain]
    values = {
        v
        for snapshot in task.snapshots
        for key in quote_keys
        if (v := data.worlds[snapshot].quotes.get(key)) is not None
    }
    if task.budget:
        values.add(task.budget.amount)
        if task.budget.tolerance is not None:
            values.add(task.budget.amount + task.budget.tolerance)
    start = min(values, default=0)
    step = reduce(gcd, (v - start for v in values), 0) or 1
    return {v: (v - start) // step for v in values}


def structure(data, task, *, price_ranks=False):
    """Canonical colored graph signature insensitive to identifiers and candidate order."""
    worlds = [data.worlds[s] for s in task.snapshots]
    sku_max = {}
    for key in task.domain:
        for item in data.baskets[key].items:
            sku_max[item.sku] = max(sku_max.get(item.sku, 0), item.quantity)
    if task.goal in {"label", "absence"}:
        sku_max[task.target] = 1
    for sku in task.hard.required:
        sku_max.setdefault(sku, 1)
    amounts = amount_coordinates(data, task)
    if price_ranks:
        amounts = {value: rank for rank, value in enumerate(sorted(amounts))}
    nodes, edges = {}, {}

    def node(key, value):
        nodes[key] = signature(value)
        edges[key] = []

    def connect(a, b, edge):
        edges[a].append((edge, b))
        edges[b].append((edge, a))

    for sku, quantity in sku_max.items():
        variant = data.variants[sku]
        product = data.products[variant.product]
        label_states = [
            evidence_state(data, world, sku, task.hard.avoid)
            if (task.hard.avoid or task.goal in {"label", "absence"})
            else None
            for world in worlds
        ]
        stocks = [world.stock.get(task.store, {}).get(sku) for world in worlds]
        sku_key = ("sku", sku)
        node(
            sku_key,
            [
                variant.active,
                sku in task.hard.required,
                sku == task.soft.prefer_sku,
                sku == task.target,
                [min(s, quantity) if s is not None else None for s in stocks],
                label_states,
                [
                    sorted((f.tool, f.code) for f in world.faults if f.target == sku)
                    for world in worlds
                ],
            ],
        )
        for kind, label, condition in [
            ("role", product.role, task.hard.roles.get(product.role)),
            ("brand", product.brand, product.brand == task.soft.brand),
        ]:
            key = (kind, label)
            if key not in nodes:
                node(key, [kind, condition])
            connect(sku_key, key, kind)
    for key in task.domain:
        b_key = ("basket", key)
        facts = [evaluate_basket(data, task, world, key) for world in worlds]
        node(
            b_key,
            [
                "basket",
                key in task.candidates,
                [
                    (
                        amounts.get(row["quote_vnd"]),
                        row["state"],
                        sorted(
                            (predicate.partition("/")[0], state)
                            for predicate, state in row["predicates"].items()
                        ),
                    )
                    for row in facts
                ],
            ],
        )
        for item in data.baskets[key].items:
            connect(b_key, ("sku", item.sku), f"quantity:{item.quantity}")
    for _ in range(len(nodes)):
        nodes = {
            key: signature([color, sorted((edge, nodes[target]) for edge, target in edges[key])])
            for key, color in nodes.items()
        }
    budget = task.budget
    order = data.orders.get(task.target)
    provision = (
        None
        if order is None
        else (
            "guest"
            if task.principal == "guest"
            else "self"
            if order.owner == task.principal
            else "other"
        )
    )
    return signature(
        [
            sorted(Counter(nodes.values()).items()),
            task.goal,
            provision,
            task.protocol.expected if task.protocol else None,
            sorted(task.allowed),
            task.event.kind,
            data.stores[task.store].kind,
            task.hard.units,
            sorted(task.hard.roles.values()),
            [
                budget.op,
                amounts[budget.amount],
                amounts[budget.amount + budget.tolerance] if budget.tolerance is not None else None,
            ]
            if budget
            else None,
            bool(task.hard.avoid),
            bool(task.hard.coupon),
            task.soft.minimize_price,
            task.resources.reserve,
            task.t1_remaining_cap,
            [
                (
                    w.directory,
                    bool(w.coupon_owner),
                    sorted((f.tool, f.code) for f in w.faults if not f.target),
                )
                for w in worlds
            ],
        ]
    )


def audit(data, previous, source_texts):
    from research.phase5_inputs import near_duplicate, shingles, text_key

    by_structure = {}
    historical_structure = {}
    historical_rank_structure = {}
    for reference in previous:
        for task in reference.tasks:
            historical_structure.setdefault(structure(reference, task), []).append(task.taskId)
            historical_rank_structure.setdefault(
                structure(reference, task, price_ranks=True), set()
            ).add(task.taskId)
    historical_text = {text_key(text): label for label, text in source_texts}
    comparable = [(label, shingles(tokens)) for tokens, label in historical_text.items()]
    fingerprints, elevated, relevant = {}, [], {}
    rank_matches = []
    for task in data.tasks:
        text = text_key(task.utterance)
        graph = structure(data, task)
        rank_graph = structure(data, task, price_ranks=True)
        require(text not in historical_text, f"historical text duplicate {task.taskId}")
        require(
            not any(near_duplicate(shingles(text), other) for _, other in comparable),
            f"historical lexical near duplicate {task.taskId}",
        )
        if task.protocol:
            if graph in historical_structure:
                elevated.append(
                    {
                        "task": task.taskId,
                        "history": historical_structure[graph],
                        "kind": "protocol contract recurrence",
                    }
                )
        else:
            require(
                graph not in historical_structure,
                f"historical structural duplicate {task.taskId}: {historical_structure.get(graph)}",
            )
            if prior := historical_rank_structure.get(rank_graph):
                rank_matches.append({"task": task.taskId, "history": sorted(prior)})
            relevant.setdefault(rank_graph, []).append(task.taskId)
        by_structure.setdefault(graph, []).append(task)
        fingerprints[task.taskId] = {
            "content_sha256": signature(task.model_dump(mode="json")),
            "normalized_query_sha256": signature(text),
            "structural_sha256": graph,
            "price_rank_structure_sha256": rank_graph,
        }
    recurrences = []
    for tasks in by_structure.values():
        for a, b in combinations(tasks, 2):
            if a.protocol and b.protocol:
                recurrences.append([a.taskId, b.taskId])
            else:
                raise ValueError(f"repeated eligible structure: {a.taskId}, {b.taskId}")
    return fingerprints, {
        "historical_scenario_records": sum(len(reference.tasks) for reference in previous),
        "historical_normalized_queries": len(historical_text),
        "protocol_contract_recurrence": elevated,
        "held_out_protocol_equivalent_pairs": recurrences,
        "protocol_structural_groups": sum(bool(v[0].protocol) for v in by_structure.values()),
        "eligible_structural_groups": sum(not v[0].protocol for v in by_structure.values()),
        "historical_eligible_price_rank_matches": rank_matches,
        "held_out_eligible_price_rank_groups": [
            group for group in relevant.values() if len(group) > 1
        ],
    }
