"""Reference program using the same port as candidate methods and no fixture imports."""

import json
from uuid import UUID

from app.models import HardConstraint, Parsed, SoftConstraint
from app.multi_business.state import Binding
from research.multi_business.pilot.presentation import sentence


def claim(goal, predicate, value, *refs, **scope):
    return {
        "goal_id": goal,
        "predicate": predicate,
        "status": "known" if value is not None else "unknown",
        "value": value,
        "evidence_refs": [o.observation_id for o in refs],
        **scope,
    }


def variant(port, query, size, *, extra_search=False):
    if extra_search:
        port.read("search", query="tìm " + query, limit=1)
    search = port.read("search", query=query, limit=1)
    for hit in search.data.get("candidates", []):
        detail = port.read(
            "detail", binding=Binding(product=UUID(hit["product_id"])), slug=hit["slug"]
        )
        for v in detail.data.get("variants", []):
            if v["active"] and v["sku"].endswith(f"-{size}"):
                return search, detail, v
    raise ValueError("variant_unresolved_in_observed_candidates")


def discovery(port, view, *, extra_search):
    s = view["selection"]
    search, detail, v = variant(port, view["query"], s["size"], extra_search=extra_search)
    p, sku, store = detail.data["product_id"], v["variant_id"], s["store_id"]
    stock = port.read(
        "availability", binding=Binding(product=UUID(p), variant=UUID(sku), store=UUID(store))
    )
    qty = stock.data["available"] if stock.status == "ok" else None
    scope = {"product_id": p, "variant_id": sku, "store_id": store}
    if qty is None:
        scope["reason"] = stock.reason
    return [
        claim("product", "product_name", detail.data["name"], search, detail, product_id=p),
        claim("stock", "available_quantity", qty, search, detail, stock, **scope),
    ]


def purchase(port, view):
    s = view["selection"]
    _, detail, v = variant(port, view["query"], s["size"])
    binding = Binding(
        product=UUID(detail.data["product_id"]),
        variant=UUID(v["variant_id"]),
        store=UUID(s["store_id"]),
    )
    slots = Parsed(
        intent="basket",
        hard=HardConstraint(description="items", units=s["quantity"], coupon=view["coupon"]),
        soft=SoftConstraint(description="no preferences"),
    )
    result, selection, refs = port.purchase(
        ((view["query"], s["quantity"]),), slots, binding=binding
    )
    if result.status != "verified" or not refs:
        raise ValueError(f"basket_{result.status}")
    quote = refs[-1]
    scope = {
        "principal_ref": view["principal_ref"],
        "selection_ref": json.loads(quote.requested_json)["selection_ref"],
    }
    claims = [
        claim(
            "total", "merchandise_total_vnd", result.amount, quote, store_id=s["store_id"], **scope
        )
    ]
    if "coupon" in view["goals"]:
        coupon = port.read("coupon", binding=Binding(store=selection.store_id, basket=selection))
        claims.append(
            claim(
                "coupon",
                "coupon_accepted",
                coupon.data["valid"],
                coupon,
                coupon_code=view["coupon"],
                **scope,
            )
        )
    return claims


def after_sale(port, view, *, eligibility_first):
    s = view["selection"]
    _, _, v = variant(port, view["query"], s["size"])
    b = Binding(order=UUID(s["order_id"]))
    order = ("eligibility", "tracking") if eligibility_first else ("tracking", "eligibility")
    rows = {tool: port.read(tool, binding=b) for tool in order}
    tracking, eligibility = rows["tracking"], rows["eligibility"]
    line = next(r for r in eligibility.data["items"] if r["variant_id"] == v["variant_id"])
    scope = {"principal_ref": view["principal_ref"], "order_id": s["order_id"]}
    return [
        claim("tracking", "order_status", tracking.data["status"], tracking, **scope),
        claim(
            "line",
            "line_return_eligible",
            line["eligible"],
            eligibility,
            order_item_id=line["order_item_id"],
            **scope,
        ),
    ]


def plan(port, *, detour=False):
    view = port.view()
    if view["stage"] == "after_sale" and "size" not in view["selection"]:
        port.ask("line_size")
        view = port.view()
    # Execute both pre-update and final rounds. Identical selection may still be revalidated.
    for _ in range(2):
        view = port.view()
        match view["stage"]:
            case "discovery":
                claims = discovery(port, view, extra_search=detour)
            case "purchase":
                claims = purchase(port, view)
            case "after_sale":
                claims = after_sale(port, view, eligibility_first=detour)
    view = port.view()
    answer = " ".join(sentence(c, view["selection"]) for c in claims)
    port.submit({"schema_version": "glowup-claims-v1", "claims": claims, "answer": answer})
