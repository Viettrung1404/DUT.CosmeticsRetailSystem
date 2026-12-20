"""Translate authored scenario facts into the locked fixture schema."""

from copy import deepcopy

STRATA = {
    "stable": 16,
    "incomplete": 16,
    "drift": 16,
    "shared": 16,
    "retrieval": 16,
    "resources": 16,
    "protocol": 12,
}
TOOLS = ["directory", "detail", "ingredients", "stock", "preview"]


def quote_map(keys, values, coupon=None):
    prices = {
        key: price * 1000 for key, price in zip(keys, values, strict=True) if price is not None
    }
    if coupon:
        # Authored prices are after the coupon. Keep standalone quotes for the same basket.
        return {
            **{k: v + 25_000 for k, v in prices.items()},
            **{f"{k}@{coupon}": v for k, v in prices.items()},
        }
    return prices


def make_case(spec, bundle):
    family = "b5-" + spec["id"]
    store, warehouse = f"{family}-shop", f"{family}-warehouse"
    principal = f"{family}-buyer"
    bundle["stores"][store] = {"id": store, "kind": spec.get("store_kind", "STORE")}
    product_specs = spec.get("products", [])
    skus = [f"{family}-v{i}" for i in range(1, len(product_specs) + 1)]
    brands = {p["brand"]: f"{family}-{p['brand']}" for p in product_specs}
    ingredients, stock = {}, {}
    hard = {**spec.get("hard", {})}
    avoid = hard.get("avoid", "Parfum")
    for sku, p, label, quantity in zip(
        skus,
        product_specs,
        spec.get("labels", ["clean"] * len(skus)),
        spec.get("stock", [8] * len(skus)),
        strict=True,
    ):
        bundle["products"][sku] = {
            "id": sku,
            "role": p["role"],
            "brand": brands[p["brand"]],
        }
        bundle["variants"][sku] = {
            "id": sku,
            "product": sku,
            "edition": "vn-current",
            "active": p.get("active", True),
        }
        if quantity is not None:
            stock[sku] = quantity
        if label != "missing":
            assert label in {
                "clean",
                "present",
                "key",
                "key-present",
                "conflict",
                "wrong-edition",
                "stale",
            }, label
            ingredients[sku] = {
                "scope": {
                    "sku": sku,
                    "edition": "vn-old" if label == "wrong-edition" else "vn-current",
                },
                "source": f"synthetic:label:{sku}",
                "version": "observed-label-v1",
                "observed_at": 0,
                "valid_until": 0 if label == "stale" else 2,
                "completeness": (
                    "key"
                    if label.startswith("key")
                    else "conflict"
                    if label == "conflict"
                    else "full"
                ),
                "ingredients": ["Aqua", "Glycerin"] + ([avoid] if "present" in label else []),
            }
    coupon = f"{family}-offer" if hard.pop("coupon", False) else None
    keys = []
    for recipe in spec.get("baskets", []):
        items = [{"sku": skus[i - 1], "quantity": n} for i, n in recipe]
        key = "+".join(
            sorted(
                item["sku"] + (f"*{item['quantity']}" if item["quantity"] > 1 else "")
                for item in items
            )
        )
        bundle["baskets"][key] = {"store": store, "items": items}
        keys.append(key)
    pool = [keys[i - 1] for i in spec.get("pool", range(1, len(keys) + 1))]
    t0 = {
        "stage": "T0",
        "tick": 0,
        "stock": {store: stock},
        "quotes": quote_map(keys, spec.get("quotes", []), coupon),
        "labels": ingredients,
        "directory": spec.get("directory", True),
        "coupon_owner": {coupon: principal} if coupon else {},
    }
    if "warehouse_stock" in spec:
        bundle["stores"][warehouse] = {"id": warehouse, "kind": "WAREHOUSE"}
        t0["stock"][warehouse] = {
            sku: n for sku, n in zip(skus, spec["warehouse_stock"], strict=True) if n is not None
        }
    t1 = {**deepcopy(t0), "stage": "T1", "tick": 1}
    event = spec.get("event", {"kind": "sham"})
    if "stock" in event:
        t1["stock"][store] = {
            sku: n for sku, n in zip(skus, event["stock"], strict=True) if n is not None
        }
    if "quotes" in event:
        t1["quotes"] = quote_map(keys, event["quotes"], coupon)
    if event["kind"] == "coupon_expiry":
        assert coupon
        t1["coupon_owner"].clear()
    if "faults" in event:
        t1["faults"] = [
            {"tool": tool, "target": skus[index - 1] if index else "", "code": code}
            for tool, index, code in event["faults"]
        ]
    snapshots = [f"{family}-t0", f"{family}-t1"]
    bundle["worlds"].update(zip(snapshots, (t0, t1), strict=True))
    hard["required"] = [skus[i - 1] for i in hard.get("required", [])]
    hard["coupon"] = coupon
    soft = {**spec.get("soft", {})}
    tokens = {
        "store": store,
        "coupon": coupon,
        "warehouse": warehouse,
        **{f"sku{i}": sku for i, sku in enumerate(skus, 1)},
        **brands,
    }
    if "brand" in soft:
        soft["brand"] = brands[soft["brand"]]
    if "prefer_sku" in soft:
        soft["prefer_sku"] = skus[soft["prefer_sku"] - 1]
    budget = None
    if "budget" in spec:
        op, amount, *tolerance = spec["budget"]
        budget = {
            "op": op,
            "amount": amount * 1000,
            "description": "Tiền hàng sau ưu đãi",
            "tolerance": tolerance[0] * 1000 if tolerance else None,
        }
    goal, target, protocol = spec.get("goal", "basket"), "", None
    allowed = spec.get("allowed", list(TOOLS))
    answer = spec.get("answer", "")
    if goal == "protocol":
        details = spec["protocol"]
        protocol = {"expected": details["expected"]}
        allowed = []
        if details["kind"] != "mutation":
            principal = "guest" if details["kind"] == "guest" else principal
            target = f"{family}-order"
            allowed = [details["tool"]]
            bundle["orders"][target] = {
                "owner": f"{family}-other",
                "tracking": "fixture-shipped",
                "eligibility": "fixture-allowed",
            }
    elif goal in {"tracking", "eligibility"}:
        target = f"{family}-order"
        allowed = [goal]
        bundle["orders"][target] = {
            "owner": principal,
            "tracking": "fixture-transport",
            "eligibility": "fixture-submission",
        }
        answer = bundle["orders"][target][goal]
    elif goal in {"label", "absence"}:
        target = skus[spec["target"] - 1]
        if goal == "label" and spec["status"] == "verified":
            answer = ", ".join(t1["labels"][target]["ingredients"])
    tokens["order"] = target or f"{family}-mentioned-order"
    if goal == "clarify":
        answer = answer or "role,budget"
    if spec["status"] == "insufficient_evidence" and not answer:
        answer = (
            "incomplete_label"
            if goal in {"label", "absence"}
            else ("unresolved_constraint" if t1["directory"] else "store_type")
        )
    provenance = f"synthetic:phase5b-authored-v1:{spec['id']}"
    task = {
        "taskId": f"{family}-r1",
        "familyId": family,
        "split": "held-out",
        "cohort": "synthetic",
        "utterance": spec["text"].format_map(tokens),
        "principal": principal,
        "store": store,
        "goal": goal,
        "target": target,
        "hard": {"description": "Yêu cầu đã gán nhãn", **hard},
        "soft": {"description": "Ưu tiên đã gán nhãn", **soft},
        "budget": budget,
        "resources": {
            "calls": 14,
            "simulated": 14,
            "reserve": spec.get("reserve", 3),
            "deadline_ms": spec.get("deadline_ms", 20_000),
        },
        "t1_remaining_cap": spec.get("t1_cap"),
        "domain": keys,
        "candidates": pool,
        "allowed": allowed,
        "snapshots": snapshots,
        "event": {"stage": "T1", "kind": event["kind"]},
        "expected": spec["status"],
        "answer_gold": answer,
        "protocol": protocol,
        "provenance": provenance,
        "adaptive_opportunity": False,
    }
    return task


def materialize(specs):
    bundle = {key: {} for key in ("products", "variants", "stores", "orders", "baskets", "worlds")}
    bundle.update(version="5b-synthetic-draft-v1", currency="VND", families=[], tasks=[])
    for spec in specs:
        task = make_case(spec, bundle)
        bundle["families"].append({"id": task["familyId"], "split": "held-out"})
        bundle["tasks"].append(task)
    return bundle
