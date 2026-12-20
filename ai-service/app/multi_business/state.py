"""Per-conversation branch bindings and shared clarification policy."""

from dataclasses import dataclass, field, replace
from threading import RLock
from typing import Literal
from uuid import UUID

from app.backend_contracts import Selection


@dataclass(frozen=True)
class Binding:
    product: UUID | None = None
    variant: UUID | None = None
    sku: str | None = None
    store: UUID | None = None
    order: UUID | None = None
    line: UUID | None = None
    basket: Selection | None = None

    def __post_init__(self):
        if (self.variant or self.sku) and not self.product:
            raise ValueError("variant needs a product")
        if self.line and not self.order:
            raise ValueError("line needs an order")
        if self.basket and self.store != self.basket.store_id:
            raise ValueError("basket/store mismatch")


Status = Literal["pending", "needs_input", "complete", "unknown", "error"]


@dataclass(frozen=True)
class Goal:
    selected: Binding
    compared: tuple[Binding, ...] = ()
    mentioned: tuple[Binding, ...] = ()
    past_selections: tuple[Binding, ...] = ()
    revision: int = 0
    status: Status = "pending"
    support: tuple[str, ...] = ()
    question: str | None = None


@dataclass
class Dialogue:
    """Host grants order references for this one authenticated conversation."""

    orders: frozenset[UUID]
    _goals: dict[str, Goal] = field(default_factory=dict, init=False, repr=False)
    _lock: RLock = field(default_factory=RLock, init=False, repr=False)

    def goal(self, key):
        with self._lock:
            return self._goals[key]

    def bind(self, key, selected, *, compared=(), mentioned=()):
        # A binding is replaced as a whole; a child identity cannot leak from the old parent.
        with self._lock:
            if any(
                b.order and b.order not in self.orders for b in (selected, *compared, *mentioned)
            ):
                raise PermissionError("order outside conversation")
            old = self._goals.get(key)
            compared, mentioned = tuple(compared), tuple(mentioned)
            if old:
                mentioned = tuple(
                    dict.fromkeys((*old.mentioned, old.selected, *old.compared, *mentioned))
                )
                past = old.past_selections + ((old.selected,) if old.selected != selected else ())
                changed = (old.selected, old.compared) != (selected, compared)
                g = replace(
                    old,
                    selected=selected,
                    compared=compared,
                    mentioned=mentioned,
                    past_selections=past,
                    revision=old.revision + int(changed),
                    status="pending" if changed else old.status,
                    support=() if changed else old.support,
                    question=None if changed else old.question,
                )
            else:
                g = Goal(selected, compared, mentioned)
            self._goals[key] = g
            return g

    def finish(
        self, key, revision, status: Status, support=(), *, seen=(), selected=None, question=None
    ):
        with self._lock:
            old = self.goal(key)
            if old.revision != revision:
                raise ValueError("goal changed during execution")
            if selected is not None or seen:
                old = self.bind(
                    key, selected or old.selected, compared=old.compared, mentioned=seen
                )
            self._goals[key] = replace(
                old, status=status, support=tuple(dict.fromkeys(support)), question=question
            )

    def resolve(self, key, phrase):
        """Resolve within the named branch. Return None and ask when there is no unique referent."""
        with self._lock:
            g = self.goal(key)
            phrase = " ".join(phrase.casefold().split())
            candidates = ()
            if phrase == "đơn trước":
                orders = [
                    b.order for b in g.past_selections if b.order and b.order != g.selected.order
                ]
                candidates = tuple(orders[-1:])
            elif phrase == "chai đó":

                def target(b):
                    return (b.product, b.variant) if b.product else None

                candidates = tuple(filter(None, (target(b) for b in (g.selected, *g.compared))))
                if not candidates:
                    candidates = tuple(filter(None, (target(b) for b in g.mentioned)))
                if not candidates:
                    candidates = tuple(
                        t
                        for other in self._goals.values()
                        for b in (other.selected, *other.compared, *other.mentioned)
                        if (t := target(b))
                    )
            if phrase == "đơn trước" and not candidates and g.selected.order is None:
                candidates = tuple(
                    o.selected.order for o in self._goals.values() if o.selected.order
                )
            unique = tuple(dict.fromkeys(candidates))
            if len(unique) == 1:
                return unique[0]
            question = (
                "Bạn muốn hỏi đơn nào?"
                if phrase == "đơn trước"
                else "Bạn muốn chọn sản phẩm hoặc dung tích nào?"
            )
            self.finish(key, g.revision, "needs_input", question=question)
            return None
