"""Reproduce the Phase 3D report using only source and synthetic fixtures."""

import hashlib
import json
from pathlib import Path

from app.backend_contracts import (
    BackendAdapter,
    ContractError,
    HttpReply,
    Line,
    Principal,
    Selection,
)

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
OUT = REPO / "docs/ai-agent/03-baseline/3d-backend-contracts/results"
OPENAPI = REPO / "backend/docs/api/openapi.json"
FIXTURE = ROOT / "tests/fixtures/backend_contracts.json"
ROUTES = (
    ("search_writes_history", "/customer/products/search", "get"),
    ("search_suggest", "/customer/products/suggest", "get"),
    ("product_detail", "/customer/products/{slug}", "get"),
    ("store_directory", "/stores", "get"),
    ("store_detail", "/stores/{id}", "get"),
    ("stock", "/customer/products/{id}/availability", "get"),
    ("preview", "/orders/preview", "post"),
    ("guest_preview", "/guest/orders/preview", "post"),
    ("coupon", "/coupons/validate", "post"),
    ("tracking", "/orders/{id}/tracking", "get"),
    ("return_eligibility", "/orders/{orderId}/return-eligibility", "get"),
    ("return_eligibility_alias", "/customers/me/orders/{orderId}/return-eligibility", "get"),
)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run():
    fixture = json.loads(FIXTURE.read_text(encoding="utf8"))
    paths = json.loads(OPENAPI.read_text(encoding="utf8"))["paths"]
    ids = fixture["ids"]
    source_routes = [
        {
            "name": name,
            "method": method.upper(),
            "path": "/api/v1" + path,
            "listed_in_openapi": method in paths.get("/api/v1" + path, {}),
        }
        for name, path, method in ROUTES
    ]
    responses = {
        ("GET", "/api/v1/customer/products/suggest"): fixture["suggest"],
        ("GET", "/api/v1/customer/products/kem-duong"): fixture["detail"],
        ("GET", f"/api/v1/stores/{ids['store']}"): fixture["store"],
        ("GET", f"/api/v1/customer/products/{ids['product']}/availability"): fixture[
            "availability"
        ],
        ("POST", "/api/v1/orders/preview"): fixture["preview"],
        ("POST", "/api/v1/coupons/validate"): fixture["invalid_coupon"],
        ("GET", f"/api/v1/orders/{ids['order']}/tracking"): fixture["tracking"],
        ("GET", f"/api/v1/orders/{ids['order']}/return-eligibility"): fixture["eligibility"],
    }

    def mock(method, path, **kwargs):
        if path.endswith(ids["warehouse"]):
            return HttpReply(404, None)
        return HttpReply(200, {"statusCode": 200, "success": True, "data": responses[method, path]})

    selection = Selection(
        store_id=ids["store"], items=[Line(variant_id=ids["variant"], quantity=2)], coupon="DEMO15"
    )
    a = BackendAdapter(
        mock, Principal(kind="customer", bearer="synthetic.test", selected_order=ids["order"])
    )
    cases = (
        ("search", lambda: a.search("kem"), 1),
        ("detail", lambda: a.detail(ids["product"], "kem-duong"), 1),
        ("store_detail", lambda: a.store(ids["store"]), 1),
        ("stock", lambda: a.availability(ids["product"], ids["variant"], ids["store"]), 1),
        ("preview", lambda: a.preview(selection), 1),
        ("coupon_invalid_or_selection", lambda: a.coupon(selection), 1),
        ("tracking", a.tracking, 1),
        ("return_eligibility", a.return_eligibility, 1),
        (
            "preview_warehouse",
            lambda: a.preview(selection.model_copy(update={"store_id": ids["warehouse"]})),
            1,
        ),
        (
            "one_variant_directory_stock_preview",
            lambda: (
                a.store(ids["store"]),
                a.availability(ids["product"], ids["variant"], ids["store"]),
                a.preview(selection),
            ),
            3,
        ),
    )
    comparisons = []
    for name, operation, simulated in cases:
        before = len(a.attempts)
        error = None
        try:
            operation()
        except ContractError as exc:
            error = exc.code
        comparisons.append(
            {
                "case": name,
                "simulator_hops_reference": simulated,
                "adapter_attempts_mock": len(a.attempts) - before,
                "adapter_trace": a.attempts[before:],
                "outcome": error or "projected",
                "backend_outbound_http_attempts": None,
            }
        )
    OUT.mkdir(parents=True, exist_ok=True)
    value = {
        "mode": "source-and-mock",
        "live_backend_verification": "NOT_RUN",
        "physical_http_attempts": 0,
        "openapi_hash": digest(OPENAPI),
        "fixture_hash": digest(FIXTURE),
        "adapter_hash": digest(ROOT / "app/backend_contracts.py"),
        "routes": source_routes,
        "cost_comparison": comparisons,
    }
    (OUT / "contract-audit.json").write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    run()
