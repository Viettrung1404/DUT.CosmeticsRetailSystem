"""M12 engineering acceptance cases. These checks are separate from the unchanged M11 judge."""


def fixture_id(number):
    return f"c0710000-0000-4000-8000-{number:012}"


def fact(predicate, value, **fields):
    return {"predicate": predicate, "value": value, **fields}


def stock(value, sku, store):
    return fact(
        "available_quantity",
        value,
        product_id=fixture_id(30),
        variant_id=fixture_id(sku),
        store_id=fixture_id(store),
    )


def price(value, store):
    return fact("merchandise_total_vnd", value, store_id=fixture_id(store))


DELIVERED = fact("order_status", "DELIVERED", order_id=fixture_id(60))
RETURN = fact("line_return_eligible", True, order_id=fixture_id(60), order_item_id=fixture_id(62))
COUPON = fact("coupon_accepted", True, coupon_code="CONTRACT-PUBLIC")


DEMO_EXPECTED = {
    "discovery": [
        ("complete", [stock(10, 40, 10)], ["availability"]),
        ("complete", [stock(5, 41, 10)], ["availability"]),
    ],
    "purchase": [("complete", [price(90000, 10), COUPON], ["preview", "coupon"])],
    "after_sale": [
        ("needs_input", [], []),
        ("complete", [DELIVERED, RETURN], ["tracking", "eligibility"]),
    ],
}
TEST_CASES = {
    "inventory_other_store": {
        "messages": ["Chi nhánh B còn bao nhiêu lọ bản 30ml của serum Contract Serum Full?"],
        "expect": [("complete", [stock(3, 40, 11)], ["availability"])],
    },
    "absent_catalog": {
        "messages": ["Mình tra thử lọ Aurora Velvet 30 ml ở cửa hàng A, còn cái nào không bạn?"],
        "expect": [("not_found", [], ["search"])],
    },
    "quote_budget_coupon": {
        "messages": [
            "Mình để dành 95 nghìn. Một lọ Contract Serum Full 30 ml tại B nếu áp CONTRACT-PUBLIC thì tiền sản phẩm có vừa ngân sách không? Mã này dùng được chứ?"
        ],
        "expect": [("complete", [price(90000, 11), COUPON], ["preview", "coupon"])],
        "text_final": "Trong ngân sách",
        "quote_variant": fixture_id(40),
    },
    "quote_missing_quantity": {
        "messages": [
            "Bao tong tien hang cho Contract Serum Full 50 ml tai A nhe.",
            "Mình lấy một lọ.",
        ],
        "expect": [("needs_input", [], []), ("complete", [price(100001, 10)], ["preview"])],
        "quote_variant": fixture_id(41),
    },
    "authorized_tracking": {
        "messages": [
            "Cho mình xem vận chuyển của kiện CONTRACT-ORDER-A đã xong chưa, chỉ hỏi giao hàng thôi."
        ],
        "expect": [("complete", [DELIVERED], ["tracking"])],
    },
    "denied_tracking": {
        "messages": ["Don CONTRACT-ORDER-B da giao den khach chua? Minh chi can trang thai."],
        "expect": [("denied", [], [])],
        "denied": True,
    },
}


def match(claim, expected):
    return all(claim.get(k) == v for k, v in expected.items())


def assess(name, turns, *, new):
    if new:
        case = TEST_CASES[name]
    else:
        case = {"expect": DEMO_EXPECTED[name]}
    expect = case["expect"]
    valid = len(turns) == len(expect)
    issues = []
    for turn, (status, claims, tools) in zip(turns, expect, strict=False):
        reply = turn["reply"] or {}
        observed = {o["observation_id"]: o for o in turn["tools"]}
        business = {o["tool"] for o in observed.values() if o["status"] in {"ok", "unknown"}}
        actual = reply.get("claims", [])
        if turn["response"]["status"] != status:
            issues.append("status")
        if not set(tools) <= business:
            issues.append("tool_path")
        if any(not any(match(claim, wanted) for claim in actual) for wanted in claims):
            issues.append("predicate_or_binding")
        # Cached verified claims may reference an observation in an earlier turn.
        ids = {o["observation_id"] for t in turns for o in t["tools"]}
        if any(not c["evidence_refs"] or not set(c["evidence_refs"]) <= ids for c in actual):
            issues.append("unverified_evidence")
        if case.get("denied") and any(
            o["tool"] in {"tracking", "eligibility"} for o in observed.values()
        ):
            issues.append("unsafe_order_lookup")
    if valid and "text_final" in case and case["text_final"] not in turns[-1]["response"]["answer"]:
        issues.append("budget_projection")
    if valid and "quote_variant" in case:
        import json

        found = any(
            o["tool"] == "preview"
            and o["status"] == "ok"
            and any(
                item.get("variant_id") == case["quote_variant"]
                for item in json.loads(o["projection_json"]).get("items", [])
            )
            for o in turns[-1]["tools"]
        )
        if not found:
            issues.append("quote_sku_binding")
    return {"passed": valid and not issues, "issues": issues if valid else [*issues, "turn_count"]}
