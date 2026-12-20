"""Public M01 output contract shared by every research arm."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Key = Annotated[str, Field(min_length=1, max_length=150, pattern=r"^[A-Za-z0-9._:-]+$")]
Text = Annotated[str, Field(min_length=1)]
Units = Annotated[int, Field(ge=0)]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Claim(Record):
    goal_id: Key
    status: Literal["known", "unknown"]
    evidence_refs: list[Key]
    reason: Key | None = None

    @model_validator(mode="after")
    def validate_support(self) -> Self:
        if len(self.evidence_refs) != len(set(self.evidence_refs)):
            raise ValueError("repeated evidence reference")
        if self.status == "known":
            if self.value is None or not self.evidence_refs or self.reason is not None:
                raise ValueError("known claim requires a value and evidence")
        elif self.value is not None or self.reason is None:
            raise ValueError("unknown claim requires an explicit reason and no value")
        return self


class ProductName(Claim):
    predicate: Literal["product_name"]
    product_id: Key
    value: Text | None


class AvailableQuantity(Claim):
    predicate: Literal["available_quantity"]
    product_id: Key
    variant_id: Key
    store_id: Key
    value: Units | None


class MerchandiseTotal(Claim):
    predicate: Literal["merchandise_total_vnd"]
    principal_ref: Key
    store_id: Key
    selection_ref: Key
    value: Units | None


class CouponAccepted(Claim):
    predicate: Literal["coupon_accepted"]
    principal_ref: Key
    selection_ref: Key
    coupon_code: Text
    value: bool | None


class OrderStatus(Claim):
    predicate: Literal["order_status"]
    principal_ref: Key
    order_id: Key
    value: Text | None


class LineEligible(Claim):
    predicate: Literal["line_return_eligible"]
    principal_ref: Key
    order_id: Key
    order_item_id: Key
    value: bool | None


PublicClaim = Annotated[
    ProductName
    | AvailableQuantity
    | MerchandiseTotal
    | CouponAccepted
    | OrderStatus
    | LineEligible,
    Field(discriminator="predicate"),
]


class Reply(Record):
    schema_version: Literal["glowup-claims-v1"]
    answer: Text
    claims: list[PublicClaim]
