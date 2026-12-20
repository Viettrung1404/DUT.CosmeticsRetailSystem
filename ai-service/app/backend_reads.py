"""Versioned translation of read-only actions to the existing backend contract."""

from uuid import UUID

from app.backend_contracts import BackendAdapter, ContractError, Line, Selection
from app.executor import ReadExecutor
from app.models import Id, Model


class CatalogBinding(Model):
    product: UUID
    variant: UUID
    slug: Id
    role: Id
    brand: Id
    edition: Id


class BackendReads(ReadExecutor):
    def __init__(self, ledger, adapter, catalog, *, live=False, **scope):
        super().__init__(ledger, origin="wire_backend" if live else "simulated_backend", **scope)
        if (scope["principal"] == "guest") != (adapter.principal.kind == "guest") or (
            str(adapter.principal.selected_order) if adapter.principal.selected_order else None
        ) != scope["selected_order"]:
            raise ValueError("adapter session does not match the bound task")

        def metered(method, path, **kwargs):
            sequence = sum(ledger.physical.values()) + sum(ledger.replayed.values()) + 1
            ledger.record_external_attempt(
                f"backend-{sequence}", "adapter_to_backend", physical=live
            )
            remaining = (
                ledger.limits.deadline_ms * 1_000_000 - (ledger.clock() - ledger.start)
            ) / 1e9
            if remaining <= 0:
                ledger.stop_for_reserve()
            kwargs["timeout"] = min(remaining, kwargs["timeout"])
            return adapter.transport(method, path, **kwargs)

        self.adapter = BackendAdapter(metered, adapter.principal, timeout=adapter.timeout)
        self.catalog: dict[str, CatalogBinding] = dict(catalog)

    def _read(self, action):
        op, sku = action.tool, action.target
        if op in ("detail", "stock", "ingredients") and sku not in self.catalog:
            return 404, {}
        try:
            return self._translate(action)
        except ContractError as exc:
            return (exc.status or (504 if exc.code == "timeout" else 502)), {}

    def _translate(self, action):
        op, sku = action.tool, action.target
        binding = self.catalog.get(sku)
        backend = self.adapter
        if op == "directory" and sku == self._store:
            backend.store(UUID(self._store))
            return 200, {"store": self._store, "kind": "STORE"}
        if op == "detail":
            row = backend.detail(binding.product, binding.slug)
            variant = next(
                (v for v in row.variants if v.variant_id == binding.variant and v.sku == sku), None
            )
            if not variant:
                return 404, {}
            return 200, {
                "variant": {
                    "id": sku,
                    "edition": binding.edition,
                    "active": variant.active,
                    "product": str(binding.product),
                },
                "product": {
                    "id": str(binding.product),
                    "role": binding.role,
                    "brand": binding.brand,
                },
            }
        if op == "ingredients":
            # The wire contract exposes a product-level list with unknown variant coverage.
            return 422, {}
        if op == "stock":
            row = backend.availability(binding.product, binding.variant, UUID(self._store))
            if row.evidence != "reported":
                return 200, {"locations": []}
            return 200, {"locations": [{"store": self._store, "available": row.available}]}
        if op == "preview":
            b = action.basket
            if not b or b.store != self._store or b.key() not in self._candidates:
                return 422, {}
            lines = tuple(
                Line(variant_id=self.catalog[i.sku].variant, quantity=i.quantity) for i in b.items
            )
            row = backend.preview(
                Selection(store_id=UUID(self._store), items=lines, coupon=b.coupon)
            )
            return 200, {
                "store": str(row.store_id),
                "amount": row.amount,
                "currency": row.currency,
                "coupon": row.coupon,
                "version": row.version,
                "observed_at": row.calculated_at,
            }
        if op == "tracking":
            return 200, {"value": backend.tracking().status}
        if op == "eligibility":
            eligible = backend.return_eligibility().eligible
            return 200, {
                "value": "được gửi yêu cầu" if eligible else "chưa đủ điều kiện gửi yêu cầu"
            }
        return 422, {}
