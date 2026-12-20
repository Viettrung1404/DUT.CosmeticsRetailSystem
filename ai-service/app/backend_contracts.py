"""Read-only NestJS contracts. HTTP transport is injected by the trusted host."""

import re
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from typing import Annotated, Literal
from urllib.parse import quote
from uuid import UUID

from pydantic import (
    AwareDatetime,
    ConfigDict,
    Field,
    SecretStr,
    TypeAdapter,
    ValidationError,
    model_validator,
)

from app.models import Count, Model

PREFIX = "/api/v1"
Money = (
    Annotated[int, Field(strict=True)] | Annotated[float, Field(strict=True, allow_inf_nan=False)]
)


class ContractError(Exception):
    def __init__(self, code: str, status: int | None = None, *, retry_after: str | None = None):
        super().__init__(code)
        self.code, self.status, self.retry_after = code, status, retry_after


class Principal(Model):
    """Constructed from verified app session context, outside the model/tool payload."""

    kind: Literal["guest", "customer"]
    bearer: SecretStr | None = Field(default=None, repr=False, exclude=True)
    selected_order: UUID | None = None

    @model_validator(mode="after")
    def scope(self):
        if self.kind == "guest" and (self.bearer is not None or self.selected_order is not None):
            raise ValueError("guest session cannot carry customer scope")
        if self.kind == "customer" and (
            not self.bearer
            or not re.fullmatch(r"[\w.-]+", self.bearer.get_secret_value(), re.ASCII)
        ):
            raise ValueError("customer requires a bearer credential")
        return self


class Line(Model):
    variant_id: UUID
    quantity: Count = Field(ge=1, le=99)


class Selection(Model):
    store_id: UUID
    items: tuple[Line, ...] = Field(min_length=1, max_length=100)
    coupon: str | None = Field(default=None, min_length=1, max_length=50)

    @model_validator(mode="after")
    def unique_variants(self):
        if len({line.variant_id for line in self.items}) != len(self.items):
            raise ValueError("merge repeated variants before quoting")
        return self

    def payload(self):
        return {
            "items": [{"variantId": str(i.variant_id), "quantity": i.quantity} for i in self.items],
            "usePoints": 0,
        }


class ProductHit(Model):
    product_id: UUID
    slug: str
    name: str


class Variant(Model):
    variant_id: UUID
    sku: str
    active: bool


class ProductDetail(ProductHit):
    variants: tuple[Variant, ...]
    listed_ingredients: tuple[str, ...]
    ingredient_coverage: Literal["partial_or_unknown"] = "partial_or_unknown"


class StoreRecord(Model):
    store_id: UUID
    name: str
    kind: Literal["STORE"] = "STORE"


class Availability(Model):
    product_id: UUID
    variant_id: UUID
    store_id: UUID
    available: Count | None
    evidence: Literal["reported", "reported_zero_row_indeterminate", "store_not_returned"]


class BasketQuote(Model):
    store_id: UUID
    items: tuple[Line, ...]
    coupon: str | None
    amount: Count
    currency: Literal["VND"] = "VND"
    points_used: Literal[0] = 0
    version: str
    calculated_at: str
    reserved: Literal[False] = False


class CouponCheck(Model):
    valid: bool
    reason: Literal["accepted_by_pricing", "coupon_or_selection_not_available"]
    store_verified: Literal[False] = False


class Tracking(Model):
    order_id: UUID
    status: str
    shipment_statuses: tuple[str, ...]


class ReturnLine(Model):
    order_item_id: UUID
    product_id: UUID
    variant_id: UUID
    available_quantity: Count
    eligible: bool
    reason_code: str | None


class ReturnEligibility(Model):
    order_id: UUID
    eligible: bool
    reason_codes: tuple[str, ...]
    items: tuple[ReturnLine, ...]


@dataclass(frozen=True)
class HttpReply:
    status: int
    body: object
    retry_after: str | None = None


Transport = Callable[..., HttpReply]


class Wire(Model):
    # Projection accepts added upstream fields, then only copies allowlisted data.
    model_config = ConfigDict(extra="ignore", frozen=True)


class Envelope(Wire):
    statusCode: Count
    success: bool = Field(strict=True)
    data: object


class HitWire(Wire):
    id: UUID
    slug: str
    name: str


class VariantWire(Wire):
    id: UUID
    sku: str
    isActive: bool = Field(strict=True)


class IngredientWire(Wire):
    ingredientName: str


class ProductWire(HitWire):
    isActive: bool = Field(strict=True)
    variants: list[VariantWire]
    ingredients: list[IngredientWire]


class StoreWire(Wire):
    id: UUID
    name: str
    type: Literal["STORE"] = "STORE"


class StockWire(Wire):
    id: UUID
    available: Count


class PricedLineWire(Wire):
    variantId: UUID
    quantity: Count
    cashValue: Money


class PreviewLineWire(PricedLineWire):
    productVariantId: UUID


class PriceWire(Wire):
    subtotal: Money
    lineDiscount: Money
    couponDiscount: Money
    pointsDiscount: Money
    pointsUsed: Count
    shippingFee: Money
    totalAmount: Money
    reservation: bool = Field(strict=True)
    couponId: UUID | None
    items: list[PricedLineWire]


class PreviewWire(PriceWire):
    storeId: UUID
    quoteVersion: str = Field(pattern=r"^[0-9a-f]{64}$")
    calculatedAt: AwareDatetime
    items: list[PreviewLineWire]


class CouponWire(Wire):
    valid: bool = Field(strict=True)
    reasonCode: Literal["COUPON_OR_SELECTION_NOT_AVAILABLE"] | None


class ShipmentWire(Wire):
    status: str


class TrackingWire(Wire):
    id: UUID
    status: str
    shipments: list[ShipmentWire]


class ReturnLineWire(Wire):
    orderItemId: UUID
    productId: UUID
    productVariantId: UUID
    availableReturnQuantity: Count
    isEligible: bool = Field(strict=True)
    ineligibleReason: str | None = None


class EligibilityWire(Wire):
    orderId: UUID
    isEligible: bool = Field(strict=True)
    ineligibleReasons: list[str]
    items: list[ReturnLineWire]


def parse(schema, data):
    try:
        return TypeAdapter(schema).validate_python(data)
    except ValidationError:
        raise ContractError("data_contract_mismatch") from None


def selected_lines(response, selection):
    expected = {i.variant_id: i.quantity for i in selection.items}
    actual = {i.variantId: i.quantity for i in response.items}
    if len(actual) != len(response.items) or actual != expected:
        raise ContractError("selection_mismatch")


def quote_amount(response, selection, *, require_integral=True):
    selected_lines(response, selection)
    if response.reservation or response.pointsUsed or response.pointsDiscount:
        raise ContractError("unexpected_quote_side_effect_or_points")
    if bool(response.couponId) != bool(selection.coupon):
        raise ContractError("coupon_mismatch")
    values = [
        Decimal(str(x))
        for x in (
            response.totalAmount,
            response.shippingFee,
            response.subtotal,
            response.lineDiscount,
            response.couponDiscount,
        )
    ]
    if any(not v.is_finite() or v < 0 for v in values):
        raise ContractError("data_contract_mismatch")
    total, shipping, subtotal, line_discount, coupon_discount = values
    amount = total - shipping
    line_values = [Decimal(str(i.cashValue)) for i in response.items]
    if (
        any(not v.is_finite() or v < 0 for v in line_values)
        or amount != subtotal - line_discount - coupon_discount
        or amount != sum(line_values)
        or amount < 0
    ):
        raise ContractError("quote_arithmetic_mismatch")
    if require_integral and amount != amount.to_integral_value():
        raise ContractError("unsupported_fractional_vnd")
    return amount


class BackendAdapter:
    def __init__(self, transport: Transport, principal: Principal, *, timeout: float = 5):
        if not 0 < timeout <= 30:
            raise ValueError("timeout must be between 0 and 30 seconds")
        self.transport, self.principal, self.timeout = transport, principal, timeout
        self.attempts = []

    def _read(self, method, path, *, query=None, body=None, customer=False):
        headers = {}
        if customer:
            if self.principal.kind != "customer":
                raise ContractError("customer_required", 401)
            headers["Authorization"] = "Bearer " + self.principal.bearer.get_secret_value()
        event = {"operation": path.split("/")[1], "method": method, "http_status": None}
        self.attempts.append(event)
        try:
            reply = self.transport(
                method, PREFIX + path, query=query, body=body, headers=headers, timeout=self.timeout
            )
        except TimeoutError:
            event["error"] = "timeout"
            raise ContractError("timeout") from None
        except OSError:
            event["error"] = "transport_error"
            raise ContractError("transport_error") from None
        event["http_status"] = reply.status
        if reply.status != 200:
            label = {
                400: "bad_request",
                401: "unauthorized",
                403: "forbidden",
                404: "not_found",
                429: "rate_limited",
                504: "upstream_timeout",
            }.get(reply.status, "upstream_error")
            wait = reply.retry_after if reply.status == 429 else None
            raise ContractError(label, reply.status, retry_after=wait)
        envelope = parse(Envelope, reply.body)
        if envelope.statusCode != 200 or not envelope.success:
            raise ContractError("data_contract_mismatch")
        return envelope.data

    def search(self, query: str, limit: int = 8) -> tuple[ProductHit, ...]:
        if not query.strip() or len(query) > 100 or type(limit) is not int or not 1 <= limit <= 20:
            raise ValueError("invalid suggest parameters")
        hits = parse(
            list[HitWire],
            self._read("GET", "/customer/products/suggest", query={"q": query, "limit": limit}),
        )
        return tuple(ProductHit(product_id=h.id, slug=h.slug, name=h.name) for h in hits)

    def detail(self, product_id: UUID, slug: str) -> ProductDetail:
        if (
            not slug
            or len(slug) > 250
            or slug.casefold()
            in (".", "..", "search", "search-history", "suggest", "search-hints", "facets")
            or re.search(r"[/\\?#%]", slug)
        ):
            raise ValueError("invalid slug")
        product_id = parse(UUID, product_id)
        hit = parse(ProductWire, self._read("GET", "/customer/products/" + quote(slug, safe="")))
        if hit.id != product_id or hit.slug != slug or not hit.isActive:
            raise ContractError("product_mismatch")
        if len({v.id for v in hit.variants}) != len(hit.variants):
            raise ContractError("data_contract_mismatch")
        return ProductDetail(
            product_id=hit.id,
            slug=hit.slug,
            name=hit.name,
            variants=tuple(
                Variant(variant_id=v.id, sku=v.sku, active=v.isActive) for v in hit.variants
            ),
            listed_ingredients=tuple(x.ingredientName for x in hit.ingredients),
        )

    def store(self, store_id: UUID) -> StoreRecord:
        store_id = parse(UUID, store_id)
        row = parse(StoreWire, self._read("GET", f"/stores/{store_id}"))
        if row.id != store_id:
            raise ContractError("store_mismatch")
        return StoreRecord(store_id=row.id, name=row.name)

    def stores(self, city: str | None = None) -> tuple[StoreRecord, ...]:
        rows = parse(
            list[StoreWire], self._read("GET", "/stores", query={"city": city} if city else None)
        )
        if len({row.id for row in rows}) != len(rows):
            raise ContractError("data_contract_mismatch")
        return tuple(StoreRecord(store_id=row.id, name=row.name) for row in rows)

    def availability(self, product_id: UUID, variant_id: UUID, store_id: UUID) -> Availability:
        product_id, variant_id, store_id = (
            parse(UUID, v) for v in (product_id, variant_id, store_id)
        )
        self.store(store_id)
        rows = parse(
            list[StockWire],
            self._read(
                "GET",
                f"/customer/products/{product_id}/availability",
                query={"variantId": str(variant_id)},
            ),
        )
        matches = [r.available for r in rows if r.id == store_id]
        if len(matches) > 1:
            raise ContractError("data_contract_mismatch")
        available = matches[0] if matches else None
        evidence = (
            "reported"
            if available
            else "reported_zero_row_indeterminate"
            if available == 0
            else "store_not_returned"
        )
        return Availability(
            product_id=product_id,
            variant_id=variant_id,
            store_id=store_id,
            available=available,
            evidence=evidence,
        )

    def preview(self, selection: Selection) -> BasketQuote:
        if self.principal.kind != "customer":
            raise ContractError("guest_store_preview_unsupported", 401)
        self.store(selection.store_id)
        body = {**selection.payload(), "storeId": str(selection.store_id)}
        if selection.coupon:
            body["couponCode"] = selection.coupon
        wire = parse(PreviewWire, self._read("POST", "/orders/preview", body=body, customer=True))
        if wire.storeId != selection.store_id:
            raise ContractError("store_mismatch")
        if any(i.variantId != i.productVariantId for i in wire.items):
            raise ContractError("selection_mismatch")
        return BasketQuote(
            store_id=wire.storeId,
            items=selection.items,
            coupon=selection.coupon,
            amount=int(quote_amount(wire, selection)),
            version=wire.quoteVersion,
            calculated_at=wire.calculatedAt.isoformat(),
        )

    def coupon(self, selection: Selection) -> CouponCheck:
        if not selection.coupon:
            raise ValueError("coupon required")
        data = self._read(
            "POST",
            "/coupons/validate",
            body={**selection.payload(), "code": selection.coupon},
            customer=True,
        )
        verdict = parse(CouponWire, data)
        if verdict.valid:
            if verdict.reasonCode is not None:
                raise ContractError("data_contract_mismatch")
            quote_amount(parse(PriceWire, data), selection, require_integral=False)
            return CouponCheck(valid=True, reason="accepted_by_pricing")
        if verdict.reasonCode is None:
            raise ContractError("data_contract_mismatch")
        return CouponCheck(valid=False, reason="coupon_or_selection_not_available")

    def _order(self):
        if self.principal.kind != "customer":
            raise ContractError("customer_required", 401)
        if self.principal.selected_order is None:
            raise ContractError("order_scope_required")
        return self.principal.selected_order

    def tracking(self) -> Tracking:
        order = self._order()
        wire = parse(TrackingWire, self._read("GET", f"/orders/{order}/tracking", customer=True))
        if wire.id != order:
            raise ContractError("order_mismatch")
        return Tracking(
            order_id=order,
            status=wire.status,
            shipment_statuses=tuple(s.status for s in wire.shipments),
        )

    def return_eligibility(self) -> ReturnEligibility:
        order = self._order()
        wire = parse(
            EligibilityWire, self._read("GET", f"/orders/{order}/return-eligibility", customer=True)
        )
        if wire.orderId != order:
            raise ContractError("order_mismatch")
        return ReturnEligibility(
            order_id=order,
            eligible=wire.isEligible,
            reason_codes=tuple(wire.ineligibleReasons),
            items=tuple(
                ReturnLine(
                    order_item_id=i.orderItemId,
                    product_id=i.productId,
                    variant_id=i.productVariantId,
                    available_quantity=i.availableReturnQuantity,
                    eligible=i.isEligible,
                    reason_code=i.ineligibleReason,
                )
                for i in wire.items
            ),
        )
