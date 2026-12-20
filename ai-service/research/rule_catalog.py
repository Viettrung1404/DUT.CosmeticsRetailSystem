"""Small Vietnamese controlled grammar and local catalog retrieval for the non-gold control."""

import re
from itertools import product

from app.deterministic import Slots
from app.models import Basket, BasketItem, BudgetConstraint, HardConstraint, SoftConstraint


def parse_catalog(text, store, principal, allowed, catalog):
    """catalog contains public (SKU, role) pairs; unsupported clauses abstain."""
    text = text.strip().casefold().rstrip(".?!")
    pair = re.fullmatch(r"một (\w+), một (\w+) ở (\w+), (tối đa|dưới) (\d+)k", text)
    single = re.fullmatch(r"tôi cần (một|hai) chai (\w+) ở (\w+), tiền hàng (\d+)k trở xuống", text)
    if pair:
        first, second, location, operator, amount = pair.groups()
        if location != store.casefold() or first == second:
            return None
        roles = {first: 1, second: 1}
        groups = [sorted(sku for sku, role in catalog if role.casefold() == r) for r in roles]
        pool = tuple(
            Basket(store=store, items=tuple(BasketItem(sku=s) for s in p)) for p in product(*groups)
        )
        hard = HardConstraint(description="parsed roles", roles=roles)
        op = "LT" if operator == "dưới" else "LE"
    elif single:
        word, token, location, amount = single.groups()
        if location != store.casefold():
            return None
        qty = 2 if word == "hai" else 1
        skus = [sku for sku, _ in catalog if sku.casefold() == token]
        if len(skus) != 1:
            return None
        hard = HardConstraint(description="parsed quantity", required=tuple(skus), units=qty)
        pool = (Basket(store=store, items=(BasketItem(sku=skus[0], quantity=qty),)),)
        op = "LE"
    else:
        return None
    return Slots(
        "basket",
        "",
        store,
        principal,
        hard,
        SoftConstraint(description="none"),
        BudgetConstraint(description="parsed VND", op=op, amount=int(amount) * 1000),
        pool,
        False,
        allowed,
    )
