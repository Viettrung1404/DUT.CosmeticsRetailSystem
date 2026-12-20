"""Deterministic Vietnamese text for scored development predicates."""


def sentence(claim, selection):
    p, value = claim["predicate"], claim["value"]
    if p == "product_name":
        return f"Sản phẩm là {value}."
    if p == "available_quantity":
        at = f"tại cửa hàng {selection['store']}"
        if claim["status"] == "unknown":
            return f"Chưa xác nhận được tồn {at}."
        return f"Còn {value} chai {at}."
    if p == "merchandise_total_vnd":
        text = f"Tiền hàng là {value:,} đồng.".replace(",", ".")
        if "budget" in selection:
            text += " Trong ngân sách." if value <= selection["budget"] else " Vượt ngân sách."
        return text
    if p == "coupon_accepted":
        return f"Mã {claim['coupon_code']} được chấp nhận."
    if p == "order_status":
        label = {"SHIPPING": "đang giao", "DELIVERED": "đã giao"}[value]
        return f"Đơn {selection['order']} {label}."
    if p == "line_return_eligible":
        label = "đủ điều kiện trả" if value else "chưa đủ điều kiện trả"
        return f"Dòng kem dưỡng {selection['size']} ml {label}."
    raise ValueError("unsupported presentation predicate")
