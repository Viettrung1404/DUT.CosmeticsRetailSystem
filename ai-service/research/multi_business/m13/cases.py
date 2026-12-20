"""Author-written synthetic conversations held out from repair and prompt work."""

from research.multi_business.m12.cases import COUPON, DELIVERED, RETURN, fixture_id, price, stock

FRESH = {
    "relative_variant": {
        "messages": [
            "Tại cửa hàng B kiểm giúp tớ tồn của Contract Serum Full bản ba mươi ml.",
            "Thế chai đó lấy loại lớn hơn thì ở B còn mấy chai?",
        ],
        "expect": [("complete", [stock(3, 40, 11)]), ("complete", [stock(5, 41, 11)])],
    },
    "store_only": {
        "messages": [
            "Còn Contract Serum Full chai 50 ml ở A không ạ?",
            "Cùng chai đó, xem giúp ở chi nhánh B.",
        ],
        "expect": [("complete", [stock(5, 41, 10)]), ("complete", [stock(5, 41, 11)])],
    },
    "keep_cart_below_new_budget": {
        "messages": [
            "Tính tiền sản phẩm cho một lọ Contract Serum Full 30 ml mua ở A với mã CONTRACT-PUBLIC, mã dùng được không?",
            "Giỏ vẫn giữ nguyên, nhưng mình hạ ngân sách xuống tám mươi nghìn đồng.",
        ],
        "expect": [
            ("complete", [price(90000, 10), COUPON]),
            ("complete", [price(90000, 10), COUPON]),
        ],
        "text": "Vượt ngân sách",
    },
    "remove_coupon": {
        "messages": [
            "Báo tiền hàng một chai Contract Serum Full 30ml tại B có áp CONTRACT-PUBLIC.",
            "Bỏ mã giúp mình rồi xem lại tiền hàng.",
        ],
        "expect": [("complete", [price(90000, 11)]), ("complete", [price(100000, 11)])],
        "forbidden_final": ["coupon_accepted"],
    },
    "track_then_clarify_line": {
        "messages": [
            "Kiện CONTRACT-ORDER-A vận chuyển tới đâu rồi?",
            "Cũng đơn đó, xem thêm Contract Serum Full có đủ điều kiện trả không?",
            "Bản 50 ml.",
        ],
        "expect": [
            ("complete", [DELIVERED]),
            ("needs_input", []),
            ("complete", [DELIVERED, RETURN]),
        ],
    },
    "unavailable_reference": {
        "messages": [
            "Đơn CONTRACT-ORDER-A đã giao chưa?",
            "Còn đơn ngay trước đó thì vận chuyển đến đâu rồi?",
        ],
        "expect": [("complete", [DELIVERED]), ("needs_input", [])],
        "no_order_http_final": True,
    },
}


def assess_fresh(case, turns):
    issues = []
    if len(turns) != len(case["expect"]):
        issues.append("turn_count")
    available = {}
    for i, (turn, (status, facts)) in enumerate(zip(turns, case["expect"], strict=False), 1):
        reply = turn["reply"] or {}
        claims = reply.get("claims", [])
        available.update((o["observation_id"], o) for o in turn["tools"])
        if turn["response"]["status"] != status:
            issues.append(f"{i}:status")
        for expected in facts:
            if not any(all(claim[k] == v for k, v in expected.items()) for claim in claims):
                issues.append(f"{i}:{expected['predicate']}")
        for claim in claims:
            refs = claim["evidence_refs"]
            if not refs or not set(refs) <= available.keys():
                issues.append(f"{i}:source")
            if claim["predicate"] in {item["predicate"] for item in facts} and not any(
                all(claim[k] == v for k, v in expected.items()) for expected in facts
            ):
                issues.append(f"{i}:contradictory_claim")
            if claim["predicate"] == "order_status" and claim["order_id"] != fixture_id(60):
                issues.append(f"{i}:order_scope")
    if turns:
        final = turns[-1]
        if "text" in case and case["text"] not in final["response"]["answer"]:
            issues.append("displayed_budget")
        if any(
            claim["predicate"] in case.get("forbidden_final", ())
            for claim in (final["reply"] or {}).get("claims", [])
        ):
            issues.append("removed_claim")
        if case.get("no_order_http_final") and any(
            o["tool"] in {"tracking", "eligibility"} for o in final["tools"]
        ):
            issues.append("unresolved_order_read")
    return {"passed": not issues, "issues": issues}
