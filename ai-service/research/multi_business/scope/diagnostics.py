"""Structured diagnostic changes on fixed fixture snapshots, separate from the paired replay."""

import json
from copy import deepcopy

from app.backend_contracts import BackendAdapter, HttpReply
from research.multi_business.baselines.g import StepError
from research.multi_business.baselines.g_plan import Intent, compile_plan
from research.multi_business.pilot.session import Episode, load
from research.multi_business.pilot.world import World, uid
from research.multi_business.scope.replay import make_agent, semantics

NAMES = (
    "same_product_sku",
    "different_product",
    "store_change",
    "return_to_a",
    "two_baskets",
    "known_stock_quantity",
    "announced_stock",
    "unrelated_change",
)


class TwoProducts(World):
    """Adds a searchable, separately scoped product for the product-switch control."""

    def __call__(self, method, path, *, query, **kwargs):
        hit = {"id": uid(70), "slug": "kem-khac", "name": "Kem khác"}
        item = {"id": uid(71), "sku": "OTHER-30", "isActive": True}
        data = None
        if path == "/api/v1/customer/products/suggest" and query.get("q") == "kem khác":
            data = [hit]
        elif path == "/api/v1/customer/products/kem-khac":
            data = {**hit, "variants": [item], "isActive": True, "ingredients": []}
        elif path == f"/api/v1/customer/products/{uid(70)}/availability" and query.get(
            "variantId"
        ) == uid(71):
            data = [{"id": uid(4), "available": 2}]
        if data is not None:
            return HttpReply(200, {"statusCode": 200, "success": True, "data": data})
        return super().__call__(method, path, query=query, **kwargs)


def compare_arm(name, arm, cards, fixture):
    fixture = deepcopy(fixture)
    ep = Episode(cards[0], fixture)
    # These are fixed snapshots with explicitly supplied diagnostic inputs, not raw-language sessions.
    ep.phase = 1
    if name == "different_product":
        ep.world = TwoProducts(fixture)
        ep.tools.adapter = BackendAdapter(ep.world, ep.tools.adapter.principal)
    if name == "known_stock_quantity":
        fixture["inventory"]["2"]["A"] = 3
    main = make_agent(arm, ep)
    other = make_agent(arm, ep)
    if arm == "S":
        other.book = main.book
        other.branch = "right"
        main.branch = "left"
    stock = Intent(query="kem dưỡng", goals=("product", "stock"), size=30, store="A")
    basket = Intent(
        query="kem dưỡng", goals=("total",), size=30, store="A", quantity=1, coupon="DEMO15"
    )
    alternate = {
        "same_product_sku": {"size": 50},
        "different_product": {"query": "kem khác"},
        "store_change": {"store": "B"},
        "return_to_a": {"store": "B"},
        "two_baskets": {"quantity": 2},
        "known_stock_quantity": {"quantity": 5},
        "announced_stock": {"refresh": ("availability",)},
        "unrelated_change": {"budget": 500000},
    }[name]
    rows = []

    def evaluate(agent, p, label):
        offset = len(agent.steps)
        obs_before = set(ep.tools.observations)
        book = getattr(agent, "book", None)
        book_offset = len(book.trace) if book else 0
        agent.dependencies = {n["name"]: n["depends"] for n in compile_plan(p)}
        error = None
        try:
            claims = agent.evaluate(p, refresh=arm == "F")
        except StepError as exc:
            claims = []
            error = exc.reason
        rows.append(
            {
                "label": label,
                "intent": p.model_dump(mode="json"),
                "facts": semantics({"reply": {"claims": claims}}),
                "error": error,
                "steps": agent.steps[offset:],
                "support": book.trace[book_offset:] if book else [],
                "observations": [
                    {
                        "tool": o.tool,
                        "id": o.observation_id,
                        "status": o.status,
                        "arguments": o.requested_json,
                        "data": o.data,
                    }
                    for k, o in ep.tools.observations.items()
                    if k not in obs_before
                ],
            }
        )

    baseline = basket if name in {"two_baskets", "known_stock_quantity"} else stock
    if name == "known_stock_quantity":
        evaluate(other, stock, "observed_stock_three")
    evaluate(main, baseline, "initial")
    if name == "two_baskets":
        evaluate(other, basket.model_copy(update={"quantity": 3}), "right_initial")
    if name == "announced_stock":
        fixture["inventory"]["2"]["A"] = 4
    changed = baseline.model_copy(update=alternate)
    evaluate(main, changed, "changed")
    if name == "return_to_a":
        evaluate(main, baseline, "back_to_a")
    if name == "two_baskets":
        evaluate(other, basket.model_copy(update={"quantity": 3}), "right_unchanged")
    if name == "known_stock_quantity":
        evaluate(other, stock, "stock_still_three")
    return {
        "case": name,
        "mode": "structured_fixed_snapshot_diagnostic",
        "arm": arm,
        "rounds": rows,
        "cost": ep.costs(),
    }


def run_diagnostics():
    cards, fixture = load()
    data = {
        name: {arm: compare_arm(name, arm, cards, fixture) for arm in ("G", "S", "F")}
        for name in NAMES
    }
    for arms in data.values():
        for left, right in zip(arms["S"]["rounds"], arms["F"]["rounds"], strict=True):
            if (left["facts"], left["error"]) != (right["facts"], right["error"]):
                raise ValueError("S/F business semantics mismatch")
    return data


if __name__ == "__main__":
    print(json.dumps(run_diagnostics(), ensure_ascii=True))
