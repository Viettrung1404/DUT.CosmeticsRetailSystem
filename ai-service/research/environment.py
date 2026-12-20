"""Offline read-only tool transport. Stage transitions belong to the experiment driver."""

from app.execution_contract import ORDERS, identity
from app.executor import BudgetExhausted, Ledger, ReadExecutor
from app.models import Model, Stage, VerificationAction
from research.dataset import Manifest, ResearchTask

__all__ = ["BudgetExhausted", "Ledger", "PublicTurn", "Simulator", "task_context"]


def task_context(task):
    return identity(
        task.taskId, task.principal, task.store, task.target, task.snapshots, task.candidates
    )


class Simulator(ReadExecutor):
    def __init__(
        self,
        manifest: Manifest,
        task: ResearchTask,
        ledger: Ledger,
        *,
        run_key="default",
        auth_denial=None,
    ):
        self._manifest, self._task, self._auth_denial = manifest, task, auth_denial
        context_id = task_context(task)
        super().__init__(
            ledger,
            allowed=task.allowed,
            selected_order=task.target
            if ORDERS.intersection(task.allowed) and task.target
            else None,
            candidates=task.candidates,
            store=task.store,
            principal=task.principal,
            context_id=context_id,
            run_id=identity(context_id, manifest.version, run_key, ledger.limits.model_dump()),
            t1_cap=task.t1_remaining_cap,
        )

    def _read(self, a: VerificationAction) -> tuple[int, dict]:
        m, t = self._manifest, self._task
        w = m.worlds[t.snapshots[int(self._stage == "T1")]]
        k = a.target
        if a.tool in ("tracking", "eligibility"):
            if self._auth_denial in (401, 403, 404):
                return self._auth_denial, {}
            order = m.orders.get(k)
            if not order or order.owner != t.principal or t.principal == "guest":
                return 403, {}
        for fault in w.faults:
            if fault.tool == a.tool and (not fault.target or fault.target == k):
                return fault.code, {}
        if a.tool == "search":
            skus = sorted({i.sku for key in t.candidates for i in m.baskets[key].items})
            return 200, {
                "skus": [s for s in skus if not k or m.products[m.variants[s].product].role == k]
            }
        if a.tool == "directory":
            store = m.stores.get(k)
            if not w.directory or not store or store.kind != "STORE":
                return 404, {}
            return 200, {"store": k, "kind": "STORE"}
        if a.tool in ("tracking", "eligibility"):
            return 200, {"value": getattr(m.orders[k], a.tool)}
        if a.tool == "coupon":
            return 200, {"eligible": w.coupon_owner.get(k) == t.principal}
        if a.tool == "preview":
            b = a.basket
            if b is None or b.store != t.store or b.key() not in t.candidates:
                return 422, {}
            key = b.key()
            if b.coupon:
                if w.coupon_owner.get(b.coupon) != t.principal:
                    return 422, {}
                key += "@" + b.coupon
            if key not in w.quotes:
                return 404, {}
            return 200, {
                "store": b.store,
                "amount": w.quotes[key],
                "currency": "VND",
                "coupon": b.coupon,
            }
        variant = m.variants.get(k)
        if variant is None:
            return 404, {}
        if a.tool == "detail":
            return 200, {
                "variant": variant.model_dump(),
                "product": m.products[variant.product].model_dump(),
            }
        if a.tool == "ingredients":
            evidence = w.labels.get(k)
            return (200, evidence.model_dump(mode="json")) if evidence else (404, {})
        if a.tool == "stock":
            return 200, {
                "locations": [
                    {"store": store, "available": items[k]}
                    for store, items in w.stock.items()
                    if k in items
                ]
            }
        raise AssertionError(a.tool)


class PublicTurn(Model):
    """Serializable input; no references to harness, ledger, future events or gold."""

    utterance: str
    principal: str
    store: str
    stage: Stage
    selected_order: str | None = None
