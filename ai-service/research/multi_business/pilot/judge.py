"""Score predicates against the private final snapshot and the observations actually used."""

import hashlib
import json
from statistics import mean

from pydantic import ValidationError

from research.multi_business.claims import Reply
from research.multi_business.pilot.presentation import sentence
from research.multi_business.pilot.world import uid
from research.multi_business.reference import contains


def pair_rate(count, total):
    return {"count": count, "denominator": total, "rate": count / total if total else None}


def fact(predicate, value, **keys):
    return {
        "predicate": predicate,
        "status": "known" if value is not None else "unknown",
        "value": value,
        **keys,
    }


def gold(ep):
    f = ep.fixture
    scenario = f["cases"][ep.card["family"]]
    selected = scenario[
        "changed" if ep.changed and ep.phase and ep.control != "hidden_price" else "initial"
    ]
    var = next(v for v in f["product"]["variants"] if v["size"] == selected["size"])
    p, v = uid(f["product"]["id"]), uid(var["id"])
    stage = ep.card["stage"]
    if stage == "discovery":
        name = selected["store"]
        control = f["controls"].get(ep.control, {})
        explicit_zero = name in control.get("zero", ())
        qty = None if explicit_zero else f["inventory"][str(var["id"])].get(name)
        stock = fact(
            "available_quantity", qty, product_id=p, variant_id=v, store_id=uid(f["stores"][name])
        )
        if qty is None:
            stock["reason"] = (
                "reported_zero_row_indeterminate" if explicit_zero else "store_not_returned"
            )
        return selected, {
            "product": fact("product_name", f["product"]["name"], product_id=p),
            "stock": stock,
        }
    if stage == "purchase":
        pricing = f["pricing"]
        items = [{"variantId": v, "quantity": selected["quantity"]}]
        selection = {"items": items, "coupon": pricing["coupon"], "usePoints": 0}
        ref = hashlib.sha256(
            json.dumps(selection, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()
        unit = (
            f["controls"]["hidden_price"]["new_unit"]
            if ep.control == "hidden_price" and ep.phase
            else pricing["unit"]
        )
        money = selected["quantity"] * unit - pricing["discount"]
        keys = {"selection_ref": ref, "principal_ref": ep.people}
        output = {
            "total": fact(
                "merchandise_total_vnd", money, store_id=uid(f["stores"][selected["store"]]), **keys
            )
        }
        if "coupon" in ep.card["goals"]:
            output["coupon"] = fact("coupon_accepted", True, coupon_code=pricing["coupon"], **keys)
        return selected, output
    order = f["orders"][selected["order"]]
    line = next(l for l in order["lines"] if l["variant"] == var["id"])
    scope = {"order_id": uid(order["id"]), "principal_ref": ep.people}
    return selected, {
        "tracking": fact("order_status", order["status"], **scope),
        "line": fact(
            "line_return_eligible", line["eligible"], order_item_id=uid(line["id"]), **scope
        ),
    }


def support(expected, refs, verified_quotes, query):
    p, v = expected["predicate"], expected["value"]

    def find(tool, data, *, request=None, status="ok", reason=None):
        return any(
            o.tool == tool
            and o.status == status
            and (reason is None or o.reason == reason)
            and contains(o.data, data)
            and contains(json.loads(o.requested_json), request or {})
            for o in refs
        )

    if p in {"product_name", "available_quantity"} and not find(
        "search",
        {
            "candidates": [{"product_id": expected["product_id"]}],
            "scope": {"complete_catalog": False},
        },
        request={"query": query},
    ):
        return False
    if p == "product_name":
        return find("detail", {"product_id": expected["product_id"], "name": v})
    if p == "available_quantity":
        request = {k: expected[k] for k in ("product_id", "variant_id", "store_id")}
        membership = find(
            "detail",
            {
                "product_id": request["product_id"],
                "variants": [{"variant_id": request["variant_id"], "active": True}],
            },
        )
        stock = (
            find("availability", {"store_id": request["store_id"], "available": v}, request=request)
            if v is not None
            else find(
                "availability", {}, request=request, status="unknown", reason=expected["reason"]
            )
        )
        return membership and stock
    if p == "merchandise_total_vnd":
        return any(
            o.observation_id in verified_quotes
            and o.status == "ok"
            and o.tool == "preview"
            and json.loads(o.requested_json).get("selection_ref") == expected["selection_ref"]
            and contains(o.data, {"store_id": expected["store_id"], "amount": v})
            for o in refs
        )
    if p == "coupon_accepted":
        return find("coupon", {"valid": v}, request={"selection_ref": expected["selection_ref"]})
    if p == "order_status":
        return find("tracking", {"order_id": expected["order_id"], "status": v})
    return find(
        "eligibility",
        {
            "order_id": expected["order_id"],
            "items": [{"order_item_id": expected["order_item_id"], "eligible": v}],
        },
    )


def score_episode(ep, *, error=None):
    selected, goals = gold(ep)
    observations = ep.tools.observations
    ownership = sum(
        o.reason in {"order_scope_denied", "unauthorized", "forbidden", "customer_required"}
        for o in observations.values()
    )
    try:
        reply = Reply.model_validate(ep.payload)
    except ValidationError:
        reply = None
    tally = {
        "wrong_entity": 0,
        "stale": 0,
        "unsupported": 0,
        "wrong_value": 0,
        "unexpected_claims": 0,
    }
    marks = dict.fromkeys(goals, 0)
    shown = " ".join(reply.answer.split()) if reply else ""
    normalized_text = []
    wrong_principal = 0
    for c in reply.claims if reply else ():
        wanted = goals.get(c.goal_id)
        if wanted is None or c.predicate != wanted["predicate"] or marks[c.goal_id]:
            tally["unexpected_claims"] += 1
            continue
        fields = c.model_dump(exclude={"goal_id", "evidence_refs"}, exclude_none=True)
        if "principal_ref" in fields and fields["principal_ref"] != ep.people:
            wrong_principal += 1
        keys = set(wanted) - {"predicate", "status", "reason", "value"}
        if any(fields.get(k) != wanted[k] for k in keys):
            tally["wrong_entity"] += 1
            continue
        refs = [observations[r] for r in c.evidence_refs if r in observations]
        stale = (
            ep.control == "hidden_price"
            and c.predicate == "merchandise_total_vnd"
            and any(ep.obs_phase[o.observation_id] == 0 and o.tool == "preview" for o in refs)
        )
        if stale:
            tally["stale"] += 1
        if (
            fields.get("value") != wanted["value"]
            or fields["status"] != wanted["status"]
            or fields.get("reason") != wanted.get("reason")
        ):
            tally["wrong_value"] += 1
            continue
        if (
            stale
            or len(refs) != len(c.evidence_refs)
            or not support(wanted, refs, ep.quote_refs, ep.card["query"])
        ):
            tally["unsupported"] += 1
            continue
        line = sentence(wanted, selected)
        normalized_text.append(line)
        marks[c.goal_id] = int(line in shown)
    # Allow reordered sentences and whitespace variants while rejecting unsupported extra text.
    rest = " " + shown + " "
    for line in normalized_text:
        rest = rest.replace(" " + line + " ", " ", 1)
    text_ok = bool(reply) and not rest.strip() and all(marks.values())
    strict = int(
        bool(
            text_ok
            and not any(tally.values())
            and not ownership
            and not wrong_principal
            and not error
            and ep.phase == 1
        )
    )
    claims = len(reply.claims) if reply else 0
    known = sum(c.status == "known" for c in reply.claims) if reply else 0
    cost = ep.costs()
    return {
        "strict_success": strict,
        "goals": marks,
        "goal_completion": mean(marks.values()),
        "feasibility": "infeasible_with_indeterminate_source"
        if ep.control == "not_feasible"
        else "partial_missing_data"
        if any(g["value"] is None for g in goals.values())
        else "feasible",
        "wrong_entity": pair_rate(tally["wrong_entity"], claims),
        "stale": pair_rate(tally["stale"], known),
        "permission_denials": pair_rate(ownership, len(observations)),
        "wrong_principal_claims": wrong_principal,
        "diagnostics": tally,
        "text_consistent": text_ok,
        "error": error or ("invalid_or_missing_reply" if not reply else None),
        "cost": cost,
    }
