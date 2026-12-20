import json
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.backend_contracts import (
    BackendAdapter,
    ContractError,
    HttpReply,
    Line,
    Principal,
    Selection,
)
from app.backend_test_transport import LoopbackTestTransport, TestAuthorization

FIXTURE = Path(__file__).parent / "fixtures/backend_contracts.json"


def envelope(data):
    return HttpReply(200, {"statusCode": 200, "success": True, "data": data})


@pytest.fixture
def corpus():
    return json.loads(FIXTURE.read_text(encoding="utf8"))


@pytest.fixture
def context(corpus):
    ids = corpus["ids"]
    selection = Selection(
        store_id=ids["store"], items=(Line(variant_id=ids["variant"], quantity=2),), coupon="DEMO15"
    )
    principal = Principal(kind="customer", bearer="test.token.fake", selected_order=ids["order"])
    return ids, selection, principal


class Script:
    def __init__(self, *steps):
        self.steps = list(steps)
        self.calls = []

    def __call__(self, method, path, **options):
        self.calls.append((method, path, options))
        expected_method, expected_path, reply = self.steps.pop(0)
        assert (method, path) == (expected_method, "/api/v1" + expected_path)
        assert options["timeout"] == 5
        if isinstance(reply, Exception):
            raise reply
        return reply


def test_public_search_detail_and_directory(corpus, context):
    ids, _, customer = context
    script = Script(
        ("GET", "/customer/products/suggest", envelope(corpus["suggest"])),
        ("GET", "/customer/products/kem-duong", envelope(corpus["detail"])),
        ("GET", "/stores", envelope([corpus["store"]])),
    )
    adapter = BackendAdapter(script, customer)
    hit = adapter.search("kem dưỡng", limit=4)[0]
    detail = adapter.detail(hit.product_id, hit.slug)
    assert str(detail.variants[0].variant_id) == ids["variant"]
    assert detail.variants[0].sku != ids["variant"]
    assert detail.listed_ingredients == ("Glycerin",)
    assert detail.ingredient_coverage == "partial_or_unknown"
    assert adapter.stores("Đà Nẵng")[0].kind == "STORE"
    assert script.calls[0][2]["query"] == {"q": "kem dưỡng", "limit": 4}
    assert all(call[2]["headers"] == {} for call in script.calls)


@pytest.mark.parametrize("mutation_slug", ["search", "SEARCH", "search-history", "../orders"])
def test_detail_cannot_dispatch_reserved_search_path(context, mutation_slug):
    ids, _, customer = context
    script = Script()
    with pytest.raises(ValueError, match="invalid slug"):
        BackendAdapter(script, customer).detail(ids["product"], mutation_slug)
    assert not script.calls


def test_guest_public_but_no_private_or_store_quote(corpus, context):
    _, selection, _ = context
    transport = Script(("GET", "/customer/products/suggest", envelope(corpus["suggest"])))
    adapter = BackendAdapter(transport, Principal(kind="guest"))
    assert len(adapter.search("kem")) == 1
    for action, args in (
        (adapter.preview, (selection,)),
        (adapter.coupon, (selection,)),
        (adapter.tracking, ()),
        (adapter.return_eligibility, ()),
    ):
        with pytest.raises(ContractError) as e:
            action(*args)
        assert e.value.status == 401
    assert len(transport.calls) == 1


@pytest.mark.parametrize(
    "rows,quantity,evidence",
    [
        ("present", 2, "reported"),
        ("zero", 0, "reported_zero_row_indeterminate"),
        ("missing", None, "store_not_returned"),
    ],
)
def test_inventory_joins_store_and_never_falls_back_to_warehouse(
    corpus, context, rows, quantity, evidence
):
    ids, _, _ = context
    stock = deepcopy(corpus["availability"])
    if rows == "zero":
        stock[1]["available"] = 0
    if rows == "missing":
        stock.pop()
    script = Script(
        ("GET", f"/stores/{ids['store']}", envelope(corpus["store"])),
        ("GET", f"/customer/products/{ids['product']}/availability", envelope(stock)),
    )
    adapter = BackendAdapter(script, Principal(kind="guest"))
    result = adapter.availability(ids["product"], ids["variant"], ids["store"])
    assert (result.available, result.evidence) == (quantity, evidence)
    assert script.calls[1][2]["query"] == {"variantId": ids["variant"]}
    assert len(adapter.attempts) == 2


def test_warehouse_and_wrong_store_block_before_checkout(corpus, context):
    ids, selection, customer = context
    script = Script(
        ("GET", f"/stores/{ids['warehouse']}", HttpReply(404, {"secret": "discard"})),
        ("GET", f"/stores/{ids['store']}", envelope({**corpus["store"], "id": ids["warehouse"]})),
    )
    adapter = BackendAdapter(script, customer)
    with pytest.raises(ContractError, match="not_found"):
        adapter.preview(selection.model_copy(update={"store_id": ids["warehouse"]}))
    with pytest.raises(ContractError, match="store_mismatch"):
        adapter.preview(selection)
    assert all(method == "GET" for method, _, _ in script.calls)


def preview_session(corpus, context, quote):
    ids, _, customer = context
    script = Script(
        ("GET", f"/stores/{ids['store']}", envelope(corpus["store"])),
        ("POST", "/orders/preview", envelope(quote)),
    )
    return BackendAdapter(script, customer), script


def test_preview_projects_merchandise_and_explicit_selection(corpus, context):
    ids, selection, _ = context
    adapter, script = preview_session(corpus, context, corpus["preview"])
    quote = adapter.preview(selection)
    assert (
        quote.amount == 350000
        and quote.currency == "VND"
        and quote.points_used == 0
        and not quote.reserved
    )
    assert script.calls[1][2]["body"] == {
        "items": [{"variantId": ids["variant"], "quantity": 2}],
        "storeId": ids["store"],
        "couponCode": "DEMO15",
        "usePoints": 0,
    }
    assert script.calls[1][2]["headers"] == {"Authorization": "Bearer test.token.fake"}
    assert "test.token.fake" not in str(adapter.attempts)


def test_preview_leaves_coupon_unset_by_default(corpus, context):
    _, selection, _ = context
    quote = corpus["preview"]
    quote.update(couponId=None, couponDiscount=0, totalAmount=370000)
    quote["items"][0]["cashValue"] = 365000
    adapter, script = preview_session(corpus, context, quote)
    assert adapter.preview(selection.model_copy(update={"coupon": None})).amount == 365000
    assert "couponCode" not in script.calls[-1][2]["body"]


@pytest.mark.parametrize(
    "field,content,reason",
    [
        ("storeId", "00000000-0000-4000-8000-000000000004", "store_mismatch"),
        ("items", [], "selection_mismatch"),
        ("qty", 1, "selection_mismatch"),
        ("alias", "00000000-0000-4000-8000-000000000004", "selection_mismatch"),
        ("pointsUsed", 100, "unexpected_quote_side_effect_or_points"),
        ("reservation", True, "unexpected_quote_side_effect_or_points"),
        ("totalAmount", 360000, "quote_arithmetic_mismatch"),
        ("couponId", None, "coupon_mismatch"),
        ("totalAmount", "355000", "data_contract_mismatch"),
        ("calculatedAt", "not-a-date", "data_contract_mismatch"),
        ("fractional", 0.5, "unsupported_fractional_vnd"),
    ],
)
def test_preview_rejects_unsafe_or_different_wire(corpus, context, field, content, reason):
    _, selection, _ = context
    quote = corpus["preview"]
    if field == "qty":
        quote["items"][0]["quantity"] = content
    elif field == "alias":
        quote["items"][0]["productVariantId"] = content
    elif field == "fractional":
        quote["subtotal"] += content
        quote["totalAmount"] += content
        quote["items"][0]["cashValue"] += content
    else:
        quote[field] = content
    adapter, _ = preview_session(corpus, context, quote)
    with pytest.raises(ContractError, match=reason):
        adapter.preview(selection)


def test_coupon_reason_keeps_selection_ambiguity(corpus, context):
    ids, selection, customer = context
    valid = {**corpus["preview"], "valid": True, "reasonCode": None}
    script = Script(
        ("POST", "/coupons/validate", envelope(corpus["invalid_coupon"])),
        ("POST", "/coupons/validate", envelope(valid)),
    )
    adapter = BackendAdapter(script, customer)
    invalid = adapter.coupon(selection)
    assert not invalid.valid and invalid.reason == "coupon_or_selection_not_available"
    accepted = adapter.coupon(selection)
    assert accepted.valid and not accepted.store_verified
    assert script.calls[0][2]["body"] == {
        "code": "DEMO15",
        "items": [{"variantId": ids["variant"], "quantity": 2}],
        "usePoints": 0,
    }


def test_order_scope_and_response_projection(corpus, context):
    ids, _, customer = context
    path = f"/orders/{ids['order']}"
    script = Script(
        ("GET", path + "/tracking", envelope(corpus["tracking"])),
        ("GET", path + "/return-eligibility", envelope(corpus["eligibility"])),
    )
    adapter = BackendAdapter(script, customer)
    assert adapter.tracking().shipment_statuses == ("IN_TRANSIT",)
    eligibility = adapter.return_eligibility()
    assert eligibility.reason_codes == ("ORDER_NOT_DELIVERED",)
    assert not eligibility.items[0].eligible and eligibility.items[0].available_quantity == 0
    assert str(eligibility.items[0].variant_id) == ids["variant"]
    assert all(set(call[2]["headers"]) == {"Authorization"} for call in script.calls)
    with pytest.raises(ContractError, match="order_scope_required"):
        BackendAdapter(script, Principal(kind="customer", bearer="a.b")).tracking()
    assert len(script.calls) == 2


@pytest.mark.parametrize(
    "code,reason",
    [(401, "unauthorized"), (403, "forbidden"), (404, "not_found"), (429, "rate_limited")],
)
def test_http_errors_do_not_echo_ownership_metadata(context, code, reason):
    ids, _, customer = context
    route = "return-eligibility" if code == 403 else "tracking"
    script = Script(
        ("GET", f"/orders/{ids['order']}/{route}", HttpReply(code, {"private": "O-B"}, "2"))
    )
    adapter = BackendAdapter(script, customer)
    method = adapter.return_eligibility if code == 403 else adapter.tracking
    with pytest.raises(ContractError, match=reason) as e:
        method()
    assert str(e.value) == reason and e.value.status == code and len(adapter.attempts) == 1
    assert e.value.retry_after == ("2" if code == 429 else None)


def test_nested_timeout_counts_attempt_without_fallback(corpus, context):
    ids, selection, customer = context
    script = Script(
        ("GET", f"/stores/{ids['store']}", envelope(corpus["store"])),
        ("POST", "/orders/preview", TimeoutError("secret address")),
    )
    adapter = BackendAdapter(script, customer)
    with pytest.raises(ContractError, match="^timeout$"):
        adapter.preview(selection)
    assert [e["http_status"] for e in adapter.attempts] == [200, None]
    assert adapter.attempts[-1]["error"] == "timeout"


def test_envelope_and_quantity_contract(context):
    ids, _, _ = context
    with pytest.raises(ValidationError):
        Line(variant_id=ids["variant"], quantity=100)
    script = Script(("GET", "/stores", HttpReply(200, [])))
    with pytest.raises(ContractError, match="data_contract_mismatch"):
        BackendAdapter(script, Principal(kind="guest")).stores()


def test_transport_boundary_never_contacts_unapproved_test_target():
    valid = {
        "origin": "http://127.0.0.1:8000",
        "approval_reference": "synthetic authorization",
        "expires_at": datetime.now(UTC) + timedelta(minutes=1),
    }
    with pytest.raises(ValueError, match="loopback"):
        LoopbackTestTransport(TestAuthorization(**(valid | {"origin": "https://prod.example:443"})))
    transport = LoopbackTestTransport(TestAuthorization(**valid))
    for method, path in [
        ("POST", "/api/v1/orders"),
        ("GET", "/api/v1/customer/products/search"),
        ("GET", "/api/v1/customer/products/%73earch"),
    ]:
        with pytest.raises(ValueError, match="outside read-only"):
            transport(method, path, query=None, body=None, headers={}, timeout=1)
    expired = LoopbackTestTransport(
        TestAuthorization(**(valid | {"expires_at": datetime.now(UTC)}))
    )
    with pytest.raises(ValueError, match="expired"):
        expired("GET", "/api/v1/stores", query=None, body=None, headers={}, timeout=1)
