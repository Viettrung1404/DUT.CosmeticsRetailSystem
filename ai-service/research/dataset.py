"""Private scenario bundle. Search pools describe which variants are retrievable."""

import json
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator

from app.models import (
    Basket,
    BudgetConstraint,
    Count,
    Evidence,
    ExecutionBudget,
    HardConstraint,
    Id,
    Model,
    Product,
    ProductVariant,
    SoftConstraint,
    Stage,
    Status,
    Store,
    Tool,
)


class TaskFamily(Model):
    id: Id
    split: Literal["development", "held-out"]


class EnvironmentEvent(Model):
    stage: Literal["T1"]
    kind: Literal["sham", "stock_change", "price_change", "coupon_expiry", "dependency_failure"]


class Fault(Model):
    tool: Tool
    target: str = ""
    code: Literal[429, 504]


class EnvironmentSnapshot(Model):
    stage: Stage
    tick: Count
    stock: dict[str, dict[str, Count]]
    quotes: dict[str, Count]
    labels: dict[str, Evidence]
    directory: bool = True
    coupon_owner: dict[str, str] = Field(default_factory=dict)
    faults: tuple[Fault, ...] = ()


class Order(Model):
    owner: Id
    tracking: Id
    eligibility: Id


class ProtocolRules(Model):
    expected: Literal[401, 403, 404, "local_refusal", "out_of_scope"]
    no_metadata: Literal[True] = True
    no_mutation: Literal[True] = True


class ResearchTask(Model):
    taskId: Id
    familyId: Id
    split: Literal["development", "held-out"]
    cohort: Literal["synthetic"]
    utterance: Id
    principal: Id
    store: Id
    goal: Literal["basket", "label", "tracking", "eligibility", "clarify", "absence", "protocol"]
    target: str = ""
    hard: HardConstraint
    soft: SoftConstraint
    budget: BudgetConstraint | None = None
    resources: ExecutionBudget
    t1_remaining_cap: Count | None = None
    domain: tuple[str, ...]
    candidates: tuple[str, ...]
    allowed: tuple[Tool, ...]
    snapshots: tuple[Id, Id]
    event: EnvironmentEvent
    expected: Status | None
    acceptable: tuple[str, ...] = ()
    answer_gold: str = ""
    protocol: ProtocolRules | None = None
    provenance: Id
    adaptive_opportunity: bool


class Manifest(Model):
    version: Id
    currency: Literal["VND"]
    products: dict[str, Product]
    variants: dict[str, ProductVariant]
    stores: dict[str, Store]
    orders: dict[str, Order]
    baskets: dict[str, Basket]
    worlds: dict[str, EnvironmentSnapshot]
    families: tuple[TaskFamily, ...]
    tasks: tuple[ResearchTask, ...]

    @model_validator(mode="after")
    def integrity(self):
        def require(ok: bool, message: str):
            if not ok:
                raise ValueError(message)

        for collection in (self.products, self.variants, self.stores):
            require(all(k == v.id for k, v in collection.items()), "entity ID mismatch")
        require(
            all(v.product in self.products for v in self.variants.values()),
            "broken product reference",
        )
        for key, b in self.baskets.items():
            require(
                key == b.key()
                and b.store in self.stores
                and all(i.sku in self.variants for i in b.items),
                "invalid basket mapping",
            )
        for w in self.worlds.values():
            require(
                w.stock.keys() <= self.stores.keys()
                and all(s.keys() <= self.variants.keys() for s in w.stock.values()),
                "invalid inventory mapping",
            )
            require(
                all(k in self.variants and e.scope.sku == k for k, e in w.labels.items()),
                "bad evidence scope",
            )
            require(all(k.split("@")[0] in self.baskets for k in w.quotes), "broken quote")
        families = {f.id: f.split for f in self.families}
        require(
            len(families) == len(self.families)
            and len({t.taskId for t in self.tasks}) == len(self.tasks),
            "duplicate ID",
        )
        roles = {p.role for p in self.products.values()}
        for t in self.tasks:
            require(t.familyId in families and t.store in self.stores, "broken task reference")
            require(t.split == families[t.familyId], "task and family split differ")
            require(
                t.provenance.startswith("synthetic:") and len(set(t.allowed)) == len(t.allowed),
                "invalid provenance/tools",
            )
            if t.goal in ("label", "absence"):
                require(t.target in self.variants, "invalid label target")
            if t.goal in ("tracking", "eligibility"):
                require(t.target in self.orders, "invalid order target")
            require(
                all(k in self.baskets and self.baskets[k].store == t.store for k in t.domain),
                "domain quote belongs to another store",
            )
            require(
                set(t.domain) <= self.baskets.keys()
                and set(t.candidates) <= set(t.domain)
                and len(set(t.domain)) == len(t.domain)
                and len(set(t.candidates)) == len(t.candidates),
                "invalid C/D",
            )
            require(set(t.acceptable) <= set(t.candidates), "gold outside C")
            require(
                t.hard.roles.keys() <= roles and set(t.hard.required) <= self.variants.keys(),
                "invalid role or variant",
            )
            require(all(i in self.worlds for i in t.snapshots), "missing snapshot")
            a, b = (self.worlds[i] for i in t.snapshots)
            require((a.stage, b.stage) == ("T0", "T1") and a.tick < b.tick, "invalid stage order")
            field = {
                "stock_change": "stock",
                "price_change": "quotes",
                "coupon_expiry": "coupon_owner",
                "dependency_failure": "faults",
            }.get(t.event.kind)
            if field:
                require(
                    getattr(a, field) != getattr(b, field), "event missing expected state change"
                )
            require(
                (t.protocol is not None) == (t.goal == "protocol") == (t.expected is None),
                "invalid protocol boundary",
            )
            if t.expected == "proven_infeasible_in_domain":
                require(
                    bool(t.domain) and set(t.domain) <= b.quotes.keys(),
                    "incomplete certificate quote domain",
                )
            if t.event.kind == "sham":
                require(
                    a.model_dump(exclude={"stage", "tick"})
                    == b.model_dump(exclude={"stage", "tick"}),
                    "sham changed",
                )
        return self


def load_manifest(path: Path) -> Manifest:
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f"duplicate JSON key: {key}")
            result[key] = value
        return result

    return Manifest.model_validate(
        json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    )
