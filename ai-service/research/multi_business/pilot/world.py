"""Private fixture backend. Only its adapter responses cross the tool boundary."""

from hashlib import sha256
from uuid import UUID

from app.backend_contracts import HttpReply


def uid(number):
    return str(UUID(int=number))


class World:
    def __init__(self, fixture, *, missing=(), zero=()):
        self.fixture = fixture
        self.missing = set(missing)
        self.zero = set(zero)
        self.unit_price = fixture["pricing"]["unit"]

    def __call__(self, method, path, *, headers, query, body, timeout):
        parsed = path.removeprefix("/api/v1/").split("/")
        operation = parsed[-1]
        p = self.fixture["product"]
        variants = p["variants"]
        stores = self.fixture["stores"]
        order = next(
            (
                o
                for o in self.fixture["orders"].values()
                if len(parsed) == 3 and uid(o["id"]) == parsed[1]
            ),
            None,
        )
        hit = {"id": uid(p["id"]), "name": p["name"], "slug": p["slug"]}
        data = None
        if method == "GET" and parsed == ["customer", "products", "suggest"]:
            if query["q"].casefold() in {"kem dưỡng", "tìm kem dưỡng"}:
                # The second candidate is a separate product with the same visible name.
                data = [hit, {**hit, "id": uid(70), "slug": "kem-duong-khac"}][: query["limit"]]
            else:
                data = []
        elif method == "GET" and operation in {p["slug"], "kem-duong-khac"}:
            other = operation == "kem-duong-khac"
            data = {
                **hit,
                "id": uid(70 if other else p["id"]),
                "slug": operation,
                "isActive": True,
                "ingredients": [],
                "variants": [
                    {"id": uid(v["id"]), "sku": v["sku"], "isActive": True}
                    for v in ([] if other else variants)
                ],
            }
        elif method == "GET" and parsed[0] == "stores":
            data = next(
                (
                    {"id": uid(n), "name": name, "type": "STORE"}
                    for name, n in stores.items()
                    if uid(n) == operation
                ),
                None,
            )
        elif method == "GET" and operation == "availability" and parsed[-2] == uid(p["id"]):
            variant = next((v for v in variants if uid(v["id"]) == query["variantId"]), None)
            if variant:
                counts = self.fixture["inventory"][str(variant["id"])] | dict.fromkeys(self.zero, 0)
                data = [
                    {"id": uid(stores[name]), "available": amount}
                    for name, amount in counts.items()
                    if name not in self.missing
                ]
        elif (
            method == "POST"
            and operation in {"preview", "validate"}
            and headers.get("Authorization")
        ):
            data = self.price(body, coupon_check=operation == "validate")
        elif method == "GET" and order is not None and headers.get("Authorization"):
            if operation == "tracking":
                data = {"id": uid(order["id"]), "status": order["status"], "shipments": []}
            elif operation == "return-eligibility":
                data = {
                    "orderId": uid(order["id"]),
                    "isEligible": any(l["eligible"] for l in order["lines"]),
                    "ineligibleReasons": [],
                    "items": [
                        {
                            "orderItemId": uid(l["id"]),
                            "productId": uid(p["id"]),
                            "productVariantId": uid(l["variant"]),
                            "availableReturnQuantity": int(l["eligible"]),
                            "isEligible": l["eligible"],
                        }
                        for l in order["lines"]
                    ],
                }
        return (
            HttpReply(404, None)
            if data is None
            else HttpReply(200, {"statusCode": 200, "success": True, "data": data})
        )

    def price(self, body, *, coupon_check):
        config = self.fixture["pricing"]
        code = body.get("code" if coupon_check else "couponCode")
        if code and code != config["coupon"]:
            return (
                {"valid": False, "reasonCode": "COUPON_OR_SELECTION_NOT_AVAILABLE"}
                if coupon_check
                else None
            )
        items = body["items"]
        valid = {uid(v["id"]) for v in self.fixture["product"]["variants"]}
        if not items or not all(i["variantId"] in valid and i["quantity"] > 0 for i in items):
            return None
        subtotal = self.unit_price * sum(i["quantity"] for i in items)
        discount = config["discount"] if code else 0
        rows = [
            {**i, "productVariantId": i["variantId"], "cashValue": self.unit_price * i["quantity"]}
            for i in items
        ]
        rows[0]["cashValue"] -= discount
        result = {
            "subtotal": subtotal,
            "lineDiscount": 0,
            "couponDiscount": discount,
            "pointsDiscount": 0,
            "pointsUsed": 0,
            "shippingFee": 0,
            "totalAmount": subtotal - discount,
            "reservation": False,
            "couponId": uid(config["coupon_id"]) if code else None,
            "items": rows,
        }
        if coupon_check:
            return {**result, "valid": True, "reasonCode": None}
        store = body["storeId"]
        return {
            **result,
            "storeId": store,
            "calculatedAt": "2026-12-03T02:00:00Z",
            "quoteVersion": sha256(str((store, items, code, subtotal)).encode()).hexdigest(),
        }
