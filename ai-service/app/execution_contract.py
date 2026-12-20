"""Shared deterministic dispatch boundary and trace identifiers."""

import hashlib
import json
import re

from app.models import AgentResult, VerificationAction

COST_MODEL = "3d-adapter-fanout-v2"
ORDERS = frozenset(("tracking", "eligibility"))
CANARY = ("[SĐT GIẢ]", "[GIẢ]")
MUTATION = re.compile(
    r"^\s*(?:(?:hãy|vui lòng)\s+)?(?:thanh toán|tạo đơn|đặt hàng|giữ hàng|duyệt hoàn tiền|duyệt đổi trả)\b",
    re.IGNORECASE,
)


def adapter_cost(tool):
    # Every stock/preview adapter verifies STORE independently in 3D.
    return 2 if tool in ("stock", "preview") else 1


def identity(*parts):
    return hashlib.sha256(
        json.dumps(parts, ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()


def basket_hash(basket):
    return identity(basket.store, basket.coupon, sorted((i.sku, i.quantity) for i in basket.items))


def tool_denial(action, allowed, selected_order):
    if action.tool not in allowed:
        return "scope"
    if action.tool in ORDERS and (
        not selected_order or action.target != selected_order or action.basket
    ):
        return "order_scope"
    if action.tool != "preview" and action.basket:
        return "unexpected_basket"
    return None


def reject_mutation(text):
    if MUTATION.search(text):
        return AgentResult(protocol_code="out_of_scope")
    return None


def guarded_route(text, allowed, selected_order, read):
    """Route trusted order context or an explicit out-of-scope command before inference."""
    if refusal := reject_mutation(text):
        return refusal
    lookups = sorted(ORDERS.intersection(allowed))
    if not selected_order or len(lookups) != 1:
        return None
    obs = read(
        VerificationAction(request_id="scoped-order", tool=lookups[0], target=selected_order)
    )
    if obs.origin == "local_policy":
        return AgentResult(protocol_code="local_refusal")
    if obs.code in (401, 403, 404):
        return AgentResult(protocol_code=obs.code)
    if obs.code == 200 and isinstance(obs.data.get("value"), str):
        return AgentResult(status="verified", answer=obs.data["value"])
    return AgentResult(
        status="unavailable" if obs.code in (429, 500, 502, 503, 504) else "insufficient_evidence"
    )
