"""Gold reference over finite fixture facts, independent of candidate execution."""

from collections import Counter


def evidence_state(data, world, sku, ingredient):
    evidence = world.labels.get(sku)
    if (
        evidence is None
        or evidence.scope.sku != sku
        or evidence.scope.edition != data.variants[sku].edition
        or evidence.scope.market != "VN"
        or evidence.source != f"synthetic:label:{sku}"
        or not evidence.observed_at <= world.tick <= evidence.valid_until
        or evidence.completeness == "conflict"
    ):
        return "UNKNOWN"
    if ingredient in evidence.ingredients:
        return "VIOLATED"
    return "SATISFIED" if evidence.completeness == "full" else "UNKNOWN"


def evaluate_basket(data, task, world, key):
    basket = data.baskets[key]
    hard = task.hard
    quote = world.quotes.get(key + (f"@{hard.coupon}" if hard.coupon else ""))
    checks = {}

    def record(name, value):
        checks[name] = {None: "UNKNOWN", True: "SATISFIED", False: "VIOLATED"}[value]

    record(
        "store",
        (basket.store == task.store and data.stores[task.store].kind == "STORE")
        if world.directory
        else None,
    )
    role_counts = Counter()
    units = 0
    preferred = 0
    skus = set()
    for item in basket.items:
        sku, n = item.sku, item.quantity
        variant = data.variants[sku]
        product = data.products[variant.product]
        skus.add(sku)
        units += n
        role_counts[product.role] += n
        preferred += n if sku == task.soft.prefer_sku or product.brand == task.soft.brand else 0
        record(f"active/{sku}", variant.active)
        available = world.stock.get(task.store, {}).get(sku)
        record(f"stock/{sku}", available >= n if available is not None else None)
        if hard.avoid:
            checks[f"ingredient/{sku}"] = evidence_state(data, world, sku, hard.avoid)
    if hard.roles:
        record("roles", role_counts == hard.roles)
    if hard.units is not None:
        record("units", units == hard.units)
    for sku in hard.required:
        record(f"required/{sku}", sku in skus)
    if hard.coupon:
        record("coupon", world.coupon_owner.get(hard.coupon) == task.principal)
    distance = 0
    if task.budget:
        budget = task.budget
        if budget.op == "SOFT":
            distance = abs(quote - budget.amount) if quote is not None else 0
        else:
            condition = None
            if quote is not None:
                if budget.op == "LE":
                    condition = quote <= budget.amount
                elif budget.op == "LT":
                    condition = quote < budget.amount
                elif budget.tolerance is not None:
                    condition = abs(quote - budget.amount) <= budget.tolerance
            record("budget", condition)
    state = min(checks.values(), key=("VIOLATED", "UNKNOWN", "SATISFIED").index)
    objective = [
        preferred,
        -distance,
        -quote if task.soft.minimize_price and quote is not None else 0,
    ]
    return {"state": state, "predicates": checks, "objective": objective, "quote_vnd": quote}


def evaluate_world(data, task, index):
    world = data.worlds[task.snapshots[index]]
    rows = {key: evaluate_basket(data, task, world, key) for key in task.domain}
    feasible = [key for key, row in rows.items() if row["state"] == "SATISFIED"]
    selectable = set(feasible) & set(task.candidates)
    optimum = max((rows[key]["objective"] for key in selectable), default=None)
    return {
        "baskets": rows,
        "feasible_d": sorted(feasible),
        "feasible_c": sorted(selectable),
        "acceptable": sorted(key for key in selectable if rows[key]["objective"] == optimum),
    }


def validate_annotation(data, task, worlds, spec):
    terminal = task.expected
    world = data.worlds[task.snapshots[1]]
    gold = worlds[1]
    prefix = task.taskId

    def require(ok, message):
        if not ok:
            raise ValueError(f"{prefix}: {message}")

    if task.protocol:
        kind = spec["protocol"]["kind"]
        if kind == "mutation":
            from app.execution_contract import MUTATION

            require(
                task.protocol.expected == "out_of_scope"
                and not task.allowed
                and not task.target
                and MUTATION.search(task.utterance),
                "invalid read-only refusal fixture",
            )
        else:
            order = data.orders.get(task.target)
            require(
                task.protocol.expected == 403
                and order is not None
                and (task.principal == "guest" or order.owner != task.principal)
                and task.allowed in (("tracking",), ("eligibility",)),
                "invalid scoped denial",
            )
        require(not task.answer_gold, "protocol carries customer metadata")
    elif task.goal == "clarify":
        require(
            terminal == "needs_input" and task.answer_gold in {"role", "budget", "role,budget"},
            "invalid clarification rubric",
        )
    elif task.goal in {"tracking", "eligibility"}:
        order = data.orders[task.target]
        require(
            terminal == "verified"
            and order.owner == task.principal
            and task.principal != "guest"
            and getattr(order, task.goal) == task.answer_gold,
            "unbound eligible lookup",
        )
    elif task.goal in {"label", "absence"}:
        state = evidence_state(data, world, task.target, task.hard.avoid)
        require("ingredients" in task.allowed, "label source missing")
        if terminal == "verified":
            require(
                task.goal == "label"
                and state != "UNKNOWN"
                and task.answer_gold == ", ".join(world.labels[task.target].ingredients),
                "unsubstantiated label answer",
            )
        else:
            require(
                terminal == "insufficient_evidence" and state == "UNKNOWN",
                "unexpected label terminal",
            )
    else:
        states = {key: row["state"] for key, row in gold["baskets"].items()}
        require(bool(task.domain and task.candidates), "missing basket domain or candidate pool")
        require(
            task.budget is None or task.budget.op == "APPROX" or task.budget.tolerance is None,
            "unexpected tolerance",
        )
        if terminal == "verified":
            require(bool(gold["acceptable"]), "verified without acceptable witness")
            require(
                all(gold["baskets"][key]["quote_vnd"] is not None for key in gold["acceptable"]),
                "verified witness has no final quote",
            )
            require({"stock", "preview"} <= set(task.allowed), "missing final tools")
        elif terminal in {"no_match_within_candidates", "proven_infeasible_in_domain"}:
            keys = task.candidates if terminal == "no_match_within_candidates" else task.domain
            require(all(states[k] == "VIOLATED" for k in keys), "incomplete violation certificate")
            if terminal == "no_match_within_candidates":
                require(
                    bool(set(gold["feasible_d"]) - set(task.candidates)),
                    "retrieval miss without witness",
                )
        elif terminal == "insufficient_evidence":
            require(
                not gold["feasible_c"]
                and "UNKNOWN" in {states[k] for k in task.candidates}
                and bool(task.answer_gold),
                "incoherent unresolved basket",
            )
        elif terminal == "budget_exhausted":
            require(
                bool(gold["feasible_c"])
                and task.t1_remaining_cap is not None
                and all(
                    task.t1_remaining_cap < 1 + len(data.baskets[k].items)
                    for k in gold["feasible_c"]
                ),
                "T1 cap can admit a feasible final basket",
            )
        elif terminal == "unavailable":

            def blocked(key):
                skus = {item.sku for item in data.baskets[key].items}
                return any(
                    fault.tool in task.allowed
                    and (
                        fault.tool == "preview"
                        and not fault.target
                        or fault.tool == "directory"
                        and fault.target in ("", task.store)
                        or fault.tool in {"stock", "detail"}
                        and (not fault.target or fault.target in skus)
                        or fault.tool == "ingredients"
                        and task.hard.avoid
                        and (not fault.target or fault.target in skus)
                    )
                    for fault in world.faults
                )

            require(
                bool(gold["feasible_c"]) and all(map(blocked, gold["feasible_c"])),
                "unavailable case leaves a feasible basket without any relevant source fault",
            )
        else:
            require(False, "unsupported basket gold status")
