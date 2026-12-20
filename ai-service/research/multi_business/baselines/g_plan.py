"""G's model output and serializable step dependencies shared by replay arms."""

from dataclasses import asdict, dataclass
from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.models import Model

Goals = Literal["product", "stock", "total", "coupon", "tracking", "line"]
Question = Literal[
    "line_size", "size", "store", "order", "query", "quantity", "coupon", "candidate"
]


class Intent(Model):
    query: str | None = Field(default=None, min_length=1, max_length=100)
    goals: tuple[Goals, ...] = Field(min_length=1, max_length=6)
    size: Annotated[int, Field(gt=0, le=10000)] | None = None
    store: str | None = Field(default=None, max_length=60)
    order: str | None = Field(default=None, max_length=60)
    quantity: Annotated[int, Field(gt=0, le=99)] | None = None
    budget: Annotated[int, Field(ge=0)] | None = None
    coupon: str | None = Field(default=None, max_length=50)
    ask: Question | None = None
    refresh: tuple[Literal["availability", "H", "coupon", "tracking", "eligibility"], ...] = ()

    @model_validator(mode="after")
    def unique(self):
        if len(set(self.goals)) != len(self.goals):
            raise ValueError("duplicate goals")
        if not any(
            set(self.goals) <= group
            for group in ({"product", "stock"}, {"total", "coupon"}, {"tracking", "line"})
        ):
            raise ValueError("goals outside a supported chain")
        return self


@dataclass(frozen=True)
class Node:
    name: str
    depends: tuple[str, ...]


def compile_plan(intent):
    goals = set(intent.goals)
    nodes = []
    if goals & {"product", "stock", "total", "coupon", "line"}:
        nodes.extend(
            [
                Node("search", ("query",)),
                Node("detail", ("search.candidates.product_id", "search.candidates.slug")),
            ]
        )
    if goals & {"stock", "total", "coupon", "line"}:
        nodes.append(Node("variant", ("detail.variants", "size")))
    if "product" in goals:
        nodes.append(Node("product", ("detail.product_id", "detail.name")))
    if "stock" in goals:
        nodes.append(
            Node("availability", ("detail.product_id", "variant.variant_id", "host.store_id"))
        )
    if goals & {"total", "coupon"}:
        nodes.append(
            Node(
                "H",
                (
                    "query",
                    "detail.product_id",
                    "variant.variant_id",
                    "host.store_id",
                    "quantity",
                    "coupon",
                ),
            )
        )
    if "total" in goals:
        nodes.append(Node("total", ("H.quote.amount", "H.quote.selection_ref", "budget")))
    if "coupon" in goals:
        nodes.append(Node("coupon", ("H.selection.items", "H.selection.coupon")))
    if "tracking" in goals:
        nodes.append(Node("tracking", ("host.order_id",)))
    if "line" in goals:
        nodes.extend(
            [
                Node("eligibility", ("host.order_id",)),
                Node("line", ("eligibility.items", "variant.variant_id")),
            ]
        )
    return [asdict(node) for node in nodes]
