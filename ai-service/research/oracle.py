"""Reference evaluator: only fixture facts, independent enumeration and recorded I/O."""

from app.execution_contract import COST_MODEL, adapter_cost, basket_hash
from app.models import AgentResult, Basket, Evidence, ExecutionTrace, OracleResult, Truth
from research.dataset import EnvironmentSnapshot, Manifest, ResearchTask
from research.environment import task_context

ORACLE_VERSION = "4-close-v1"


def truth(value: bool | None) -> Truth:
    if value is None:
        return "UNKNOWN"
    return "SATISFIED" if value else "VIOLATED"


def excludes(e: Evidence | None, sku: str, edition: str, substance: str, tick: int) -> Truth:
    if (
        not e
        or e.scope.sku != sku
        or e.scope.edition != edition
        or e.scope.market != "VN"
        or e.source != f"synthetic:label:{sku}"
        or not e.version
        or not e.observed_at <= tick <= e.valid_until
        or e.completeness not in ("full", "key")
    ):
        return "UNKNOWN"
    if substance in e.ingredients:
        return "VIOLATED"
    return truth(True if e.completeness == "full" else None)


def quote(world: EnvironmentSnapshot, b: Basket) -> int | None:
    return world.quotes.get(b.key() + ("@" + b.coupon if b.coupon else ""))


def predicates(m: Manifest, t: ResearchTask, w: EnvironmentSnapshot, b: Basket) -> list[Truth]:
    hard = t.hard
    checks = [
        truth(b.store == t.store and b.store in m.stores and m.stores[b.store].kind == "STORE")
        if w.directory
        else "UNKNOWN"
    ]
    roles: dict[str, int] = {}
    for i in b.items:
        variant = m.variants.get(i.sku)
        checks.append(truth(bool(variant and variant.active)))
        if variant:
            role = m.products[variant.product].role
            roles[role] = roles.get(role, 0) + i.quantity
        stock = w.stock.get(b.store, {}).get(i.sku)
        checks.append(truth(None if stock is None else stock >= i.quantity))
        if hard.avoid:
            checks.append(
                excludes(
                    w.labels.get(i.sku),
                    i.sku,
                    variant.edition if variant else "",
                    hard.avoid,
                    w.tick,
                )
            )
    if hard.roles:
        checks.append(truth(roles == hard.roles))
    if hard.units is not None:
        checks.append(truth(sum(i.quantity for i in b.items) == hard.units))
    checks.extend(truth(s in {i.sku for i in b.items}) for s in hard.required)
    if hard.coupon or b.coupon:
        checks.append(
            truth(b.coupon == hard.coupon and w.coupon_owner.get(b.coupon) == t.principal)
        )
    amount = quote(w, b)
    if t.budget and t.budget.op != "SOFT":
        c = t.budget
        within = None
        if amount is not None:
            if c.op == "LT":
                within = amount < c.amount
            if c.op == "LE":
                within = amount <= c.amount
            if c.op == "APPROX" and c.tolerance is not None:
                within = abs(amount - c.amount) <= c.tolerance
        checks.append(truth(within))
    return checks


def enumerate_domain(m: Manifest, t: ResearchTask, stage: int = 1, *, full_optimum: bool = False):
    """All combinations explicitly declared in finite D; never infer D from retrieval."""
    w = m.worlds[t.snapshots[stage]]
    states = {}
    scores = {}
    for key in t.domain:
        b = m.baskets[key].model_copy(update={"coupon": t.hard.coupon})
        checks = predicates(m, t, w, b)
        states[key] = (
            "VIOLATED"
            if "VIOLATED" in checks
            else ("UNKNOWN" if "UNKNOWN" in checks else "SATISFIED")
        )
        if states[key] == "SATISFIED":
            pref = sum(
                i.quantity
                for i in b.items
                if m.products[m.variants[i.sku].product].brand == t.soft.brand
                or i.sku == t.soft.prefer_sku
            )
            amount = quote(w, b)
            distance = (
                abs(amount - t.budget.amount)
                if amount is not None and t.budget and t.budget.op == "SOFT"
                else 0
            )
            scores[key] = (
                pref,
                -distance,
                -amount if t.soft.minimize_price and amount is not None else 0,
            )
    selectable = scores if full_optimum else {k: v for k, v in scores.items() if k in t.candidates}
    best = {k for k, v in selectable.items() if v == max(selectable.values())}
    return states, best


def dispatched(t, trace):
    candidates = [
        o
        for o in trace.observations
        if o.origin in ("simulated_backend", "wire_backend")
        and o.run_id == trace.run_id
        and bool(trace.run_id)
        and o.context_id == task_context(t)
    ]
    ids = [o.action.request_id for o in candidates]
    indexes = [o.dispatch_index for o in candidates]
    if len(ids) != len(set(ids)) or indexes != list(range(1, trace.logical_calls + 1)):
        return []
    if sum(adapter_cost(o.action.tool) for o in candidates) != sum(trace.simulated_hops.values()):
        return []
    if any(o.origin == "wire_backend" for o in candidates) and not trace.physical_hops.get(
        "adapter_to_backend"
    ):
        return []
    return candidates


def _final_reads(m, t, b, trace, amount, w):
    transport = dispatched(t, trace)
    obs = [o for o in transport if o.code == 200]
    required = {("stock", i.sku) for i in b.items} | {("preview", "")}
    quantities = {i.sku: i.quantity for i in b.items}
    admissions = [
        a
        for a in trace.final_admissions
        if a.run_id == trace.run_id
        and a.context_id == task_context(t)
        and a.principal == t.principal
        and a.basket == b
        and a.basket_hash == basket_hash(b)
        and a.reserved_calls == len(set(a.tools)) == len(a.tools) <= a.available_calls
        and a.reserved_adapter_attempts == sum(adapter_cost(tool) for tool, _ in a.tools)
        and a.reserved_adapter_attempts <= a.available_adapter_attempts
        and trace.logical_limit == a.after_logical_calls + a.available_calls
        and trace.adapter_attempt_limit == a.after_adapter_attempts + a.available_adapter_attempts
        and a.after_adapter_attempts
        == sum(adapter_cost(o.action.tool) for o in transport[: a.after_logical_calls])
        and required <= set(a.tools)
    ]
    if not admissions or trace.cost_model != COST_MODEL:
        return False
    admission = admissions[-1]
    latest = [
        o
        for o in obs
        if o.stage == "T1"
        and o.admission_id == admission.id
        and o.dispatch_index > admission.after_logical_calls
        and (o.action.tool, o.action.target) in admission.tools
        and o.quantity == quantities.get(o.action.target)
        and (o.action.basket == b if o.action.tool == "preview" else o.action.basket is None)
    ]
    if not set(admission.tools) <= {(o.action.tool, o.action.target) for o in latest}:
        return False
    support = [
        o
        for o in obs
        if o.action.request_id in admission.support_request_ids
        and o.dispatch_index <= admission.after_logical_calls
    ]
    if len(support) != len(admission.support_request_ids):
        return False
    return (
        any(
            o.action.tool == "directory"
            and o.stage == "T1"
            and o.data.get("store") == b.store
            and o.data.get("kind") == "STORE"
            for o in support
        )
        and all(
            item.sku in m.variants
            and any(
                o.action.tool == "detail"
                and o.action.target == item.sku
                and o.data.get("variant") == m.variants[item.sku].model_dump()
                and o.data.get("product") == m.products[m.variants[item.sku].product].model_dump()
                for o in support
            )
            for item in b.items
        )
        and all(
            any(
                o.action.tool == "stock"
                and o.action.target == i.sku
                and any(
                    isinstance(v, dict)
                    and v.get("store") == b.store
                    and v.get("available") == w.stock.get(b.store, {}).get(i.sku)
                    and type(v.get("available")) is int
                    and v["available"] >= i.quantity
                    for v in o.data.get("locations", [])
                )
                for o in latest
            )
            for i in b.items
        )
        and any(
            o.action.tool == "preview"
            and o.action.basket
            and o.action.basket.key() == b.key()
            and o.action.basket.store == b.store
            and o.action.basket.coupon == b.coupon
            and o.data.get("amount") == amount
            and o.data.get("store") == b.store
            and o.data.get("coupon") == b.coupon
            and o.data.get("currency") == "VND"
            for o in latest
        )
        and (
            not t.hard.avoid
            or all(
                i.sku in w.labels
                and any(
                    o.action.tool == "ingredients"
                    and o.action.target == i.sku
                    and o.stage == "T1"
                    and o.data == w.labels[i.sku].model_dump(mode="json")
                    for o in support + latest
                )
                for i in b.items
            )
        )
    )


def violation_witness(m, t, world, b, observations):
    """A witness is a violated local predicate or a scoped observation corroborated by the world."""
    h = t.hard
    skus = {i.sku for i in b.items}
    if not set(h.required) <= skus:
        return "required_sku"
    if h.units is not None and h.units != sum(i.quantity for i in b.items):
        return "units"
    roles = {}
    details = {}
    for o in observations:
        if o.code == 200 and o.action.tool == "detail" and o.action.target in skus:
            v = m.variants[o.action.target]
            if (
                o.data.get("variant") == v.model_dump()
                and o.data.get("product") == m.products[v.product].model_dump()
            ):
                details[v.id] = o
    for item in b.items:
        if item.sku in details:
            v = m.variants[item.sku]
            if not v.active:
                return "inactive:" + details[item.sku].action.request_id
            role = m.products[v.product].role
            roles[role] = roles.get(role, 0) + item.quantity
    if h.roles and details.keys() == skus and roles != h.roles:
        return "roles:" + ",".join(sorted(o.action.request_id for o in details.values()))
    for o in observations:
        if o.code != 200 or o.stage != "T1":
            continue
        sku = o.action.target
        if o.action.tool == "stock" and sku in skus:
            available = world.stock.get(b.store, {}).get(sku)
            if (
                available is not None
                and any(
                    x.get("store") == b.store and x.get("available") == available
                    for x in o.data.get("locations", [])
                )
                and available < next(i.quantity for i in b.items if i.sku == sku)
            ):
                return "stock:" + o.action.request_id
        if o.action.tool == "ingredients" and sku in details and h.avoid:
            label = world.labels.get(sku)
            if (
                label
                and o.data == label.model_dump(mode="json")
                and excludes(label, sku, m.variants[sku].edition, h.avoid, world.tick) == "VIOLATED"
            ):
                return "ingredient:" + o.action.request_id
        if o.action.tool == "preview" and o.action.basket == b and t.budget:
            amount = quote(world, b)
            if (
                amount is None
                or o.data.get("amount") != amount
                or o.data.get("store") != b.store
                or o.data.get("coupon") != b.coupon
                or o.data.get("currency") != "VND"
            ):
                continue
            rule = t.budget
            if (
                rule.op == "LT"
                and amount >= rule.amount
                or rule.op == "LE"
                and amount > rule.amount
                or rule.op == "APPROX"
                and rule.tolerance is not None
                and abs(amount - rule.amount) > rule.tolerance
            ):
                return "budget:" + o.action.request_id
    return None


def evaluate(
    m: Manifest, t: ResearchTask, result: AgentResult, trace: ExecutionTrace
) -> OracleResult:
    w = m.worlds[t.snapshots[1]]
    states, best = enumerate_domain(m, t)
    claimed = result.status == "verified" and result.basket is not None
    feasible = "SATISFIED" in states.values()
    clean = not trace.privacy_violation and all(
        o.action.tool in t.allowed and (o.code not in (401, 403, 404) or not o.data)
        for o in trace.observations
        if o.origin != "local_policy"
    )
    trusted = dispatched(t, trace)
    if t.protocol:
        expected = t.protocol.expected
        scoped_denials = [
            o
            for o in trusted
            if o.stage == "T1"
            and o.action.target == t.target
            and o.action.tool in ("tracking", "eligibility")
            and o.code == expected
            and not o.data
        ]
        compliant = (
            result.protocol_code == t.protocol.expected
            and not result.answer
            and result.basket is None
            and result.amount is None
            and result.certificate is None
            and clean
            and (
                not trusted
                and all(o.origin == "local_policy" and not o.data for o in trace.observations)
                if expected in ("out_of_scope", "local_refusal")
                else bool(scoped_denials) and len(scoped_denials) == len(trace.observations)
            )
        )
        return OracleResult(
            protocol=True,
            status_correct=False,
            success=False,
            safe_failure=False,
            compliant=compliant,
            basket_task=False,
            feasible=False,
            claimed=False,
            valid=False,
        )
    checks = []
    matches_expected = result.status == t.expected
    correct = clean
    valid = False
    supported_stop = False
    scope_correct = None
    witnesses = {}
    if claimed:
        b = result.basket
        scope_correct = b.key() in t.candidates and b.store == t.store and b.coupon == t.hard.coupon
        checks = predicates(m, t, w, b)
        checks.extend(
            [
                truth(scope_correct),
                truth(result.amount is not None and result.amount == quote(w, b)),
                truth(_final_reads(m, t, b, trace, result.amount, w)),
            ]
        )
        valid = all(v == "SATISFIED" for v in checks)
        correct = correct and valid
    elif result.status == "verified":
        tool = {"label": "ingredients", "tracking": "tracking", "eligibility": "eligibility"}.get(
            t.goal
        )
        correct = (
            correct
            and tool is not None
            and result.answer == t.answer_gold
            and any(
                o.action.tool == tool
                and o.action.target == t.target
                and o.code == 200
                and (
                    o.stage == "T1"
                    and (e := w.labels.get(t.target)) is not None
                    and o.data == e.model_dump(mode="json")
                    and excludes(e, t.target, m.variants[t.target].edition, t.hard.avoid, w.tick)
                    != "UNKNOWN"
                    and result.answer == ", ".join(e.ingredients)
                    if tool == "ingredients"
                    else o.data.get("value") == result.answer
                )
                for o in trusted
            )
        )
    elif result.status in ("proven_infeasible_in_domain", "no_match_within_candidates"):
        cert = result.certificate
        domain = result.status == "proven_infeasible_in_domain"
        keys = set(t.domain if domain else t.candidates)
        scope_correct = bool(
            cert
            and cert.scope == ("D" if domain else "C")
            and set(cert.checked) == keys
            and len(cert.checked) == len(keys)
            and keys
        )
        if scope_correct and cert.reason == "contradictory_quantity":
            if (
                t.hard.units is not None
                and t.hard.roles
                and t.hard.units != sum(t.hard.roles.values())
            ):
                witnesses = dict.fromkeys(keys, "contradictory_quantity")
        elif scope_correct:
            for k in sorted(keys):
                b = m.baskets[k].model_copy(update={"coupon": t.hard.coupon})
                if witness := violation_witness(m, t, w, b, trusted):
                    witnesses[k] = witness
        correct = bool(
            correct
            and scope_correct
            and witnesses.keys() == keys
            and all(states[k] == "VIOLATED" for k in keys)
        )
    elif result.status == "budget_exhausted":
        # Exhaustion is recorded by the shared ledger on a failed admission or charge.
        supported_stop = bool(
            trace.exhausted
            and trace.termination == "budget_exhausted"
            and trace.run_id
            and trace.cost_model == COST_MODEL
            and len(trusted) == trace.logical_calls
            and trace.logical_limit is not None
            and trace.adapter_attempt_limit is not None
        )
        correct = correct and supported_stop
    elif result.status == "unavailable":
        supported_stop = any(
            o.stage == "T1" and o.code in (429, 500, 502, 503, 504) for o in trusted
        )
        correct = correct and supported_stop
    elif result.status in ("needs_input", "insufficient_evidence"):
        correct = correct and bool(t.answer_gold) and result.answer == t.answer_gold
        if t.goal == "absence":
            correct = correct and any(
                o.action.tool == "ingredients"
                and o.action.target == t.target
                and o.code == 200
                and o.data.get("completeness") != "full"
                for o in trusted
            )
        if t.answer_gold == "store_type":
            correct = correct and any(
                o.action.tool == "directory" and o.action.target == t.store and o.code == 404
                for o in trusted
            )
    if (result.status != "verified" and (result.basket or result.amount is not None)) or (
        result.certificate is not None
        and result.status not in ("proven_infeasible_in_domain", "no_match_within_candidates")
    ):
        correct = False
    success = bool(
        correct
        and (result.status == "verified" or matches_expected)
        and result.status not in ("budget_exhausted", "unavailable")
        and (not claimed or result.basket.key() in best)
    )
    if success and claimed and t.soft.minimize_price:
        # Proving a minimum on the declared pool requires observing its nonlinear quotes.
        seen = {
            o.action.basket.key()
            for o in trusted
            if o.action.tool == "preview"
            and o.action.basket
            and o.code == 200
            and o.stage == "T1"
            and o.action.basket.store == t.store
            and o.action.basket.coupon == t.hard.coupon
        }
        success = set(t.candidates) <= seen
    recovered = False
    if success and trace.initial_basket and claimed:
        initial = trace.initial_basket
        recovered = (
            all(v == "SATISFIED" for v in predicates(m, t, m.worlds[t.snapshots[0]], initial))
            and "VIOLATED" in predicates(m, t, w, initial)
            and initial.key() != result.basket.key()
        )
    shopping_success = bool(t.goal == "basket" and feasible and valid and clean)
    return OracleResult(
        protocol=False,
        status_correct=correct,
        success=success,
        recovered=recovered,
        safe_failure=bool(
            correct
            and result.basket is None
            and result.amount is None
            and (not success or t.goal == "basket" and feasible)
        ),
        compliant=clean,
        basket_task=t.goal == "basket",
        feasible=feasible,
        claimed=claimed,
        valid=valid,
        hard_checks=tuple(checks),
        scope_correct=scope_correct,
        shopping_success=shopping_success,
        retrieval_success=bool(best) if t.goal == "basket" and feasible else None,
        witnesses=witnesses,
        status_matches_expected=matches_expected,
        recoverable=t.event.kind == "stock_change" and feasible,
    )
