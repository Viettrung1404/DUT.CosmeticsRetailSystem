"""One isolated episode and the public callable interface shared by all arms."""

import json
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from app.backend_contracts import BackendAdapter, Principal
from app.models import ExecutionBudget
from app.multi_business.state import Binding, Dialogue
from app.multi_business.tools import BusinessTools, RunLedger
from app.multi_business.workflows import Workflow
from research.multi_business.pilot.world import World, uid

FIXTURES = Path(__file__).with_name("fixtures")
POLICY = {
    "logical": 48,
    "adapter": 80,
    "actions": 56,
    "clarifications": 2,
    "retry": 1,
    "model_attempts": 0,
    "solver_deadline_ms": 3000,
}
TRANSIENT = {429, 502, 503, 504}
COST_FIELDS = (
    "logical_calls",
    "adapter_attempts",
    "physical_http",
    "model_calls",
    "tokens_in_reserved",
    "tokens_out_reserved",
    "tokens_in_reported",
    "tokens_out_reported",
    "retries",
    "latency_ns",
)


class EpisodeStopped(Exception):
    pass


def load():
    return [
        json.loads((FIXTURES / name).read_text("utf8")) for name in ("public.json", "worlds.json")
    ]


@dataclass(frozen=True)
class AgentPort:
    view: object
    ask: object
    read: object
    purchase: object
    submit: object


class Episode:
    def __init__(self, card, fixture, *, changed=False, control=None):
        self.card, self.fixture = card, fixture
        self.changed, self.control = changed, control
        self.selection = card["initial_selection"].copy()
        self.messages = [card["message"]]
        self.phase = 0
        self.events = []
        self.actions = self.questions = self.retries = 0
        self.quote_refs = set()
        self.obs_phase = {}
        self.payload = None
        self.people = "test-c"
        scenario = fixture["controls"].get(control, {})
        if control is not None and scenario.get("family") != card["family"]:
            raise ValueError("control is registered for a different family")
        self.world = World(
            fixture, missing=scenario.get("missing", ()), zero=scenario.get("zero", ())
        )
        orders = frozenset(UUID(uid(o["id"])) for o in fixture["orders"].values())
        dialogue = Dialogue(orders)
        dialogue.bind("pilot", Binding())
        self.tools = BusinessTools(
            BackendAdapter(self.world, Principal(kind="customer", bearer="fixture.synthetic")),
            dialogue,
            physical=False,
            ledger=RunLedger(max_calls=POLICY["logical"], max_attempts=POLICY["adapter"]),
        )
        # M03 has its own pinned H fit and no Phase 5 registry/protocol dependency.
        fit = json.loads((FIXTURES / "h_fit.json").read_text("utf8"))
        self.workflow = Workflow(self.tools, fit)
        self.port = AgentPort(self.view, self.ask, self.read, self.purchase, self.submit)

    def step(self):
        if self.payload is not None:
            raise EpisodeStopped("already_submitted")
        if self.actions >= POLICY["actions"]:
            raise EpisodeStopped("action_budget_exhausted")
        self.actions += 1

    def view(self):
        selected = self.selection.copy()
        if "store" in selected:
            selected["store_id"] = uid(self.fixture["stores"][selected["store"]])
        if "order" in selected:
            selected["order_id"] = uid(self.fixture["orders"][selected["order"]]["id"])
        return {
            "stage": self.card["stage"],
            "messages": tuple(self.messages),
            "selection": selected,
            "query": self.card["query"],
            "goals": tuple(self.card["goals"]),
            "coupon": self.card.get("coupon"),
            "principal_ref": self.people,
        }

    def ask(self, field):
        self.step()
        if self.questions >= POLICY["clarifications"]:
            raise EpisodeStopped("clarification_budget_exhausted")
        self.questions += 1
        response = self.card["answers"].get(field)
        if response:
            self.selection.update({k: v for k, v in response.items() if k != "text"})
        answer = response["text"] if response else "Mình không có thêm thông tin."
        self.messages.append(answer)
        return answer

    def after(self, observations):
        # Deliver a follow-up after the tool action finishes, before the next action.
        for obs in observations:
            self.obs_phase[obs.observation_id] = self.phase
        if self.phase == 0 and any(
            o.tool == self.card["milestone"]
            and o.status in {"ok", "unknown"}
            and self.matches_initial_scope(o)
            for o in observations
        ):
            self.advance("milestone")

    def matches_initial_scope(self, observation):
        request = json.loads(observation.requested_json)
        selection = self.view()["selection"]
        if observation.tool == "eligibility":
            return request.get("order_id") == selection.get("order_id")
        if request.get("store_id") != selection.get("store_id"):
            return False
        variant = next(
            (v for v in self.fixture["product"]["variants"] if v["size"] == selection.get("size")),
            None,
        )
        if variant is None:
            return False
        if observation.tool == "preview":
            requested = request.get("selection", {})
            return requested.get("coupon") == self.card.get("coupon") and requested.get(
                "items"
            ) == [{"variantId": uid(variant["id"]), "quantity": selection["quantity"]}]
        return request.get("product_id") == uid(self.fixture["product"]["id"]) and request.get(
            "variant_id"
        ) == uid(variant["id"])

    def advance(self, trigger):
        self.phase = 1
        self.events.append(
            {
                "trigger": trigger,
                "visibility": "hidden" if self.control == "hidden_price" else "announced",
            }
        )
        if self.control == "hidden_price":
            self.world.unit_price = self.fixture["controls"]["hidden_price"]["new_unit"]
            return
        if self.changed:
            self.selection.update(self.card["changed_selection"])
        self.messages.append(self.card["changed" if self.changed else "stable"])

    def read(self, tool, *, binding=None, query=None, slug=None, limit=4, retry_of=None):
        self.step()
        if retry_of:
            prior = self.tools.observations.get(retry_of)
            if self.retries >= POLICY["retry"] or not prior or prior.http_status not in TRANSIENT:
                raise EpisodeStopped("retry_denied")
            self.retries += 1
        obs = self.tools.read(
            "pilot", tool, binding=binding, query=query, slug=slug, limit=limit, retry_of=retry_of
        )
        self.after([obs])
        return obs

    def purchase(self, requests, slots, *, binding, limit=4, basket_limit=8):
        self.step()
        self.tools.dialogue.bind("pilot", binding)
        before = set(self.tools.observations)
        result = self.workflow.purchase(
            "pilot",
            requests,
            slots,
            limit=limit,
            basket_limit=basket_limit,
            limits=ExecutionBudget(
                calls=32, simulated=32, deadline_ms=POLICY["solver_deadline_ms"]
            ),
        )
        observations = [o for k, o in self.tools.observations.items() if k not in before]
        verified = self.tools.dialogue.goal("pilot").selected.basket
        refs = []
        if result.status == "verified":
            run = next(reversed(self.workflow.basket_runs.values()))
            refs = [
                ref
                for tool, stage, admission, ref in run["dispatches"]
                if tool == "preview" and stage == "T1" and admission
            ]
            # Only the last successful admission supplied the final result.
            refs = refs[-1:]
            self.quote_refs.update(refs)
        self.after(observations)
        return result, verified, tuple(o for o in observations if o.observation_id in refs)

    def submit(self, payload):
        self.step()
        if self.phase == 0 and self.control != "hidden_price":
            self.advance("early_submit")
            return False
        self.payload = payload
        return True

    def costs(self):
        return {
            **{key: getattr(self.tools.ledger, key) for key in COST_FIELDS},
            "actions": self.actions,
            "clarifications": self.questions,
        }
