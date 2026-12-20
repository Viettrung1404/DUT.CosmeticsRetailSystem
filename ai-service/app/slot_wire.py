"""Strict Groq slot wire contract, with a deterministic projection into domain slots."""

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from pydantic import ValidationError, create_model

from app.models import (
    BudgetConstraint,
    Count,
    HardConstraint,
    Id,
    Intent,
    Model,
    Parsed,
    Qty,
    SoftConstraint,
)

VERSION = "slot-wire-v3"
GUIDANCE = (
    " Return all JSON schema keys. Use null for unstated scalar fields and [] for roles or "
    "required SKUs when none are stated. Null collections mean unresolved. Roles are a list "
    "of role–quantity objects using the supplied catalog vocabulary, never an open map. "
    "Set units only if the user states a total or an explicit quantity for a named SKU. "
    "A named SKU is a required SKU. Include its role and quantity only when the quantity "
    "is explicit and a supplied SKU-to-role entry identifies its role. Set store "
    "only when stated in the utterance; target is for a lookup entity, not a store. "
    "Use integer VND for budgets; do not infer tolerance. Set minimize_price true only "
    "when explicitly requested, otherwise null. Do not invent any preference or constraint. "
    "Descriptions summarize the request and do not substitute for structured fields."
)


class RoleQuantity(Model):
    role: Id
    quantity: Qty


class HardWire(Model):
    description: Id
    roles: tuple[RoleQuantity, ...] | None
    units: Qty | None
    required: tuple[Id, ...] | None
    avoid: str | None
    coupon: str | None


class SoftWire(Model):
    description: Id
    brand: str | None
    prefer_sku: str | None
    minimize_price: bool | None


class BudgetWire(Model):
    description: Id
    op: Literal["LT", "LE", "APPROX", "SOFT"]
    amount: Count
    currency: Literal["VND"]
    tolerance: Count | None


class ObjectPairs(list):
    """Retain JSON member order and duplicates until validated."""


def duplicate_paths(value, path=()):
    if isinstance(value, ObjectPairs):
        seen = set()
        for name, child in value:
            member_path = (*path, name)
            if name in seen:
                yield member_path
            seen.add(name)
            yield from duplicate_paths(child, member_path)
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from duplicate_paths(child, (*path, index))


class UniqueJsonModel(Model):
    @classmethod
    def model_validate_json(cls, json_data, **kwargs):
        try:
            pairs = json.loads(json_data, object_pairs_hook=ObjectPairs)
        except ValueError, UnicodeError:
            pass  # Pydantic supplies the JSON syntax error.
        else:
            errors = [
                {
                    "type": "value_error",
                    "loc": path,
                    "input": None,
                    "ctx": {"error": ValueError("duplicate JSON member")},
                }
                for path in duplicate_paths(pairs)
            ]
            if errors:
                raise ValidationError.from_exception_data(cls.__name__, errors)
        return super().model_validate_json(json_data, **(kwargs | {"strict": True}))


class SlotWire(UniqueJsonModel):
    intent: Intent
    target: Id | None
    store: Id | None
    hard: HardWire
    soft: SoftWire
    budget: BudgetWire | None


class ResolvedHardWire(HardWire):
    roles: tuple[RoleQuantity, ...]
    required: tuple[Id, ...]


class ResolvedSlotWire(SlotWire):
    hard: ResolvedHardWire


class DescribedSlotWire(ResolvedSlotWire):
    """Keep independent, possibly contradictory constraints for domain verification."""


@lru_cache(maxsize=64)
def role_scoped_slots(roles):
    if not roles:
        return DescribedSlotWire
    role_quantity = create_model(
        "CatalogRoleQuantity", __base__=RoleQuantity, role=(Literal[roles], ...)
    )
    hard = create_model(
        "CatalogHardWire", __base__=ResolvedHardWire, roles=(tuple[role_quantity, ...], ...)
    )
    return create_model("CatalogSlotWire", __base__=DescribedSlotWire, hard=(hard, ...))


class SlotMappingError(ValueError):
    """A wire value cannot be faithfully represented by the domain."""


@dataclass(frozen=True)
class MappedSlots:
    parsed: Parsed
    asserted_store: str | None


def to_domain(wire: SlotWire) -> MappedSlots:
    hard, soft = wire.hard, wire.soft
    if hard.roles is None or hard.required is None:
        raise SlotMappingError("slot_unresolved_collection")
    roles = {}
    seen = set()
    for entry in hard.roles:
        key = entry.role.strip().casefold()
        if not key:
            raise SlotMappingError("slot_empty_role")
        if key in seen:
            raise SlotMappingError("slot_duplicate_role")
        seen.add(key)
        roles[entry.role] = entry.quantity
    if (
        not isinstance(wire, DescribedSlotWire)
        and roles
        and hard.units is not None
        and sum(roles.values()) != hard.units
    ):
        raise SlotMappingError("slot_role_units_conflict")
    parsed = Parsed(
        intent=wire.intent,
        target=wire.target if wire.target is not None else "",
        hard=HardConstraint(**(hard.model_dump(exclude={"roles"}) | {"roles": roles})),
        soft=SoftConstraint(
            **(soft.model_dump() | {"minimize_price": soft.minimize_price is True})
        ),
        budget=BudgetConstraint(**wire.budget.model_dump()) if wire.budget is not None else None,
    )
    return MappedSlots(parsed, wire.store)


def from_domain(slots: MappedSlots) -> SlotWire:
    parsed = slots.parsed
    return SlotWire(
        intent=parsed.intent,
        target=parsed.target or None,
        store=slots.asserted_store,
        hard=HardWire(
            **parsed.hard.model_dump(exclude={"roles"}),
            roles=tuple(
                RoleQuantity(role=role, quantity=quantity)
                for role, quantity in parsed.hard.roles.items()
            ),
        ),
        soft=SoftWire(
            **(
                parsed.soft.model_dump()
                | {
                    "minimize_price": True if parsed.soft.minimize_price else None,
                }
            )
        ),
        budget=BudgetWire(**parsed.budget.model_dump()) if parsed.budget is not None else None,
    )


GROUNDED_GUIDANCE = (
    " Extract only information supported by the user's request and supplied catalog. "
    "For baskets, check these fields in order: store: copy the explicit location, even a "
    "one-letter store after 'ở'; hard.required: list every explicit SKU, or []; hard.units: "
    "count explicitly stated units for a named SKU, or an explicit basket total, and leave "
    "null when quantities are stated only by role; hard.roles: list each role and quantity, "
    "using the public SKU mapping when applicable. Then fill budget.op and amount. "
    "Use [] for a collection with no stated constraints, never null for a resolved basket. "
    "Use null for unstated scalar constraints and preferences. A budget does not imply minimize_price."
)


DESCRIPTION_GUIDANCE = (
    " Return all keys. Use null for absent scalar fields and [] for absent lists."
    " Each description in hard, soft, and a non-null budget must be a nonempty string."
    " With no preference, write 'none' for soft.description and null for soft values."
    " Use catalog role names for equivalent product categories and return role-quantity objects."
    " Put only required SKUs in hard.required. If the user requests a quantity for a"
    " required catalog SKU, also put that quantity in hard.units and in its catalog role."
    " Units also records an explicit basket total. Preserve explicit totals and role quantities"
    " even when contradictory. Leave feasibility to the application. Copy a stated store,"
    " including one letter. Use target only for lookup entities. Preserve ingredient exclusions,"
    " coupon, preferred SKU and brand. Minimize price only if asked. Use integer VND and never"
    " invent a tolerance."
)


BUDGET_SLOT_GUIDANCE = (
    " Keep money and product counts separate. VND or k/triệu amounts go only in budget.amount."
    " hard.units is a number of products, never money: use an explicit count of all products or"
    " the explicit count of a required SKU. If only per-role counts are given, hard.units=null."
    " Copy every required SKU to hard.required, even when joining it to a catalog role."
    " Put the requested count of that SKU under its mapped role in hard.roles."
    " Preserve all explicit per-role counts and basket totals, even if inconsistent."
    " Copy the stated store; target is only for a lookup. Keep ingredient exclusions, coupon,"
    " brand and preferred SKU. Set minimize_price only if asked. Never infer tolerance."
    " Return all keys: null for absent scalars and [] for empty lists."
    " Descriptions must be nonempty; use 'none' for soft.description when preferences are absent."
)
ROLE_STORE_PROFILE = "catalog-role-store"
NAMED_SKU_PROFILE = "catalog-named-sku"
SKU_ROUTER_PROFILE = "catalog-sku-router"
ROLE_SCOPED_PROFILES = {ROLE_STORE_PROFILE, NAMED_SKU_PROFILE, SKU_ROUTER_PROFILE}
DESCRIBED_PROFILES = {"catalog-descriptions", "catalog-budget-slots", *ROLE_SCOPED_PROFILES}
ROLE_STORE_GUIDANCE = (
    ' Trích store trước: nếu câu ghi "ở X" hoặc "tại X" cho cửa hàng, chép đúng mã X'
    " vào store, kể cả mã một chữ cái. Chỉ để store null khi câu không nêu cửa hàng."
    " hard.roles dùng tên loại theo catalog, không dùng mã SKU."
    " Copy required SKUs to hard.required and join each explicitly counted SKU to its"
    " catalog role and count. Preserve explicit per-role counts."
    " hard.units is an explicit product total or a count of a named SKU, null for"
    " per-role counts alone. Money goes only in budget.amount. Preserve conflicting counts."
    " target is for lookup. Keep ingredient exclusions, coupon, brand and preferred SKU."
    " Minimize price only if asked. Never infer tolerance. Return every key, null for"
    " absent scalars and [] for empty lists. Descriptions are nonempty; use 'none'"
    " for soft.description when no preference is stated."
)
NAMED_SKU_GUIDANCE = (
    ' Khi khách nói "cần N chai SKU", ghi SKU vào hard.required, ghi số N vào hard.units'
    " và ghi {role: tên loại từ catalog, quantity: N} vào hard.roles. Cả ba trường đều cần;"
    " hard.roles không thay thế SKU hoặc hard.units. SKU chỉ được nhắc hoặc ưu tiên thì"
    ' không coi là bắt buộc. "Ở X"/"tại X" ghi store=X, kể cả mã một chữ cái.'
    " Trần giá chỉ đi vào budget; soft.minimize_price=null nếu khách không yêu cầu rẻ nhất."
    " hard.units là tổng số món nêu rõ hoặc số lượng đi kèm SKU bắt buộc, không phải số tiền."
    " Giữ số lượng theo loại, kể cả mâu thuẫn. Giữ loại trừ thành phần, coupon, hãng và SKU ưu tiên."
    " target dùng cho tra cứu. Không suy diễn tolerance. Trả đủ khóa: null cho ô vắng, [] cho"
    " danh sách rỗng. Mô tả không được rỗng; dùng 'none' khi không có ưu tiên."
)


def mentioned_catalog_skus(text, catalog):
    if text.startswith("{"):
        try:
            payload = json.loads(text)
        except ValueError:
            pass
        else:
            text = payload.get("utterance", "") if isinstance(payload, dict) else ""
            if not isinstance(text, str):
                return ()
    return tuple(
        sku
        for sku, _ in sorted(catalog)
        if re.search(rf"(?<![\w-]){re.escape(sku)}(?![\w-])", text, re.IGNORECASE)
    )


def slot_profile(profile, utterance, catalog):
    if profile == SKU_ROUTER_PROFILE:
        return "catalog-roles" if mentioned_catalog_skus(utterance, catalog) else ROLE_STORE_PROFILE
    return profile


def slot_request(
    request,
    *,
    catalog=(),
    grounded=False,
    catalog_roles=False,
    descriptions=False,
    budget_slots=False,
    role_store=False,
    named_sku=False,
):
    guidance = (
        ROLE_STORE_GUIDANCE
        if role_store
        else BUDGET_SLOT_GUIDANCE
        if budget_slots
        else DESCRIPTION_GUIDANCE
        if descriptions
        else GUIDANCE
    )
    mentions = mentioned_catalog_skus(request.input, catalog) if named_sku else ()
    if mentions:
        guidance = NAMED_SKU_GUIDANCE + " Mã xuất hiện trong câu: " + json.dumps(mentions)
    system = request.system + guidance
    if grounded and not (descriptions or budget_slots or role_store):
        system += GROUNDED_GUIDANCE
    if catalog:
        system += " Public SKU-to-role entries: " + json.dumps(
            dict(sorted(catalog)), ensure_ascii=False, separators=(",", ":")
        )
    if catalog_roles and not (descriptions or budget_slots or role_store):
        system += (
            " Catalog join is required when the request names a SKU from the table and its "
            "quantity: put the SKU in hard.required, the quantity in hard.units, and also "
            "put a role-quantity object in hard.roles using that SKU's table role and the "
            "same quantity. A named role in the user's wording is not required for this join. "
            "An empty hard.roles fails this requirement when the catalog join is available."
        )
    return request.model_copy(update={"system": system})


def bind_slots(wire, *, expected_store):
    from app.llm_gateway import GatewayError

    try:
        slots = to_domain(wire)
    except SlotMappingError as error:
        raise GatewayError(str(error)) from None
    if slots.asserted_store is not None and slots.asserted_store != expected_store:
        raise GatewayError("slot_store_mismatch")
    return slots.parsed


def uses_slot_v3(gateway):
    return getattr(gateway.capability, "slot_contract", "legacy") == VERSION


def call_slots(gateway, request, *, expected_store=None, catalog=(), **observers):
    """Use the selected parser and preserve the host's trusted store."""
    if not uses_slot_v3(gateway):
        return Parsed.model_validate(gateway.call(request, Parsed, **observers).value)
    profile = slot_profile(
        getattr(gateway.capability, "slot_prompt_revision", "legacy"), request.input, catalog
    )
    schema = {
        "catalog-descriptions": DescribedSlotWire,
        "catalog-budget-slots": DescribedSlotWire,
        "catalog-roles": ResolvedSlotWire,
        "grounded-collections": ResolvedSlotWire,
    }.get(profile, SlotWire)
    if profile in ROLE_SCOPED_PROFILES:
        schema = role_scoped_slots(tuple(sorted({role for _, role in catalog})))
    reply = gateway.call(
        slot_request(
            request,
            catalog=catalog,
            grounded=profile != "legacy",
            catalog_roles=profile in {"catalog-roles", "catalog-descriptions"},
            descriptions=profile in DESCRIBED_PROFILES,
            budget_slots=profile == "catalog-budget-slots",
            role_store=profile in ROLE_SCOPED_PROFILES,
            named_sku=profile == NAMED_SKU_PROFILE,
        ),
        schema,
        **observers,
    )
    wire = schema.model_validate_json(json.dumps(reply.value, ensure_ascii=False))
    return bind_slots(wire, expected_store=expected_store)
