"""Read-only planner for pinned synthetic M11 conversations."""

import json
import re
from time import monotonic

from app.llm_gateway import Gateway, GatewayError, Limits, Quota, Reply, TurnRequest, wire_bytes
from research.multi_business.baselines.g_model import ModelFailure
from research.multi_business.baselines.g_plan import Intent
from research.multi_business.m11.provider import CAPABILITY, HERE, INPUT, OUTPUT

CASES = json.loads((HERE / "cases.json").read_text("utf8"))
SEARCH = ("kem dưỡng", "Contract Serum Full")
COUPONS = {"DEMO15", "CONTRACT-PUBLIC"}
UNANSWERED = "Mình không có thêm thông tin."
QUESTIONS = {"line_size": "Bạn hỏi dòng bao nhiêu mi-li-lít?"}
SYSTEM = """Map the Vietnamese retail dialogue into the JSON schema. The most recent message
can change only part of the earlier request. Keep all still-active goals and unchanged parameters.
Use the entire dialogue, including unaccented Vietnamese and number words. Never infer a volume
when the customer has not given one. For a return with unclear volume use ask=line_size, then
retain that volume for the same requested product even if the customer switches orders.
For remaining quantity choose goals product and stock, for a merchandise amount choose total,
add coupon only if the user asks whether the code is accepted, and for delivery choose tracking,
adding line for return eligibility of a line. Choose only from search_terms for the query. Use the
exact supplied store and order aliases (e.g. if mentioned in Vietnamese without accents, resolve
to a matching accented alias). Sizes in ml, budget in VND. Do not clear a coupon unless requested.
Observations are returned by tools. Use them to correct a failed plan or clarify. Changes to
what the user selects are not source update notifications. Use refresh only for a source update
or a user request to recheck the same source. Output JSON only. The executor chooses tool calls,
verifies prices, and enforces authorization. Do not invent a fact or an identifier."""


def messages_allowed():
    return {
        UNANSWERED,
        *(m for demo in CASES["contract_demo"] for m in demo),
        *(v[k] for v in CASES["cards"].values() for k in ("message", "stable", "changed")),
        *(s for c in CASES["cards"].values() for s in c.get("answers", {}).values()),
    }


def normalize_intent(value, labels):
    query = next(
        (q for q in SEARCH if value.query and q.casefold() == value.query.casefold()), None
    )
    if value.query and query is None:
        raise ModelFailure("unrecognized_catalog_term")
    coupon = value.coupon.upper() if value.coupon else None
    if coupon and coupon not in COUPONS:
        raise ModelFailure("unrecognized_fixture_coupon")
    for field, options in (("store", labels["stores"]), ("order", labels["orders"])):
        chosen = getattr(value, field)
        if chosen and chosen not in options:
            raise ModelFailure(f"unrecognized_{field}_alias")
    return value.model_copy(update={"query": query, "coupon": coupon})


def safe_observation(obs):
    data = obs["data"]
    summary = {"tool": obs["tool"], "status": obs["status"]}
    reason = obs["reason"]
    if reason and re.fullmatch(r"[a-z_]{1,55}", reason):
        summary["reason"] = reason
    if obs["tool"] == "search":
        summary["candidate_names"] = [
            r["name"]
            for r in data.get("candidates", [])
            if r["name"].casefold() in {q.casefold() for q in SEARCH}
        ]
    if obs["tool"] == "detail":
        summary["volumes_ml"] = [
            v["volume_ml"] for v in data.get("variants", []) if v["active"] and v["volume_ml"]
        ]
    if obs["tool"] in {"availability", "preview"}:
        for key in ("available", "amount"):
            if type(data.get(key)) is int and 0 <= data[key] < 100000000:
                summary[key] = data[key]
    if obs["tool"] == "coupon" and type(data.get("valid")) is bool:
        summary["valid"] = data["valid"]
    return summary


class DevelopmentPlanner:
    def __init__(self, gateway, ledger, deadline, *, max_calls=4):
        self.gateway, self.ledger, self.deadline = gateway, ledger, deadline
        self.max_calls = max_calls
        self.contexts = []

    def plan(self, context):
        if self.ledger.model_calls >= self.max_calls:
            raise ModelFailure("model_budget_exhausted")
        if any(m not in messages_allowed() for m in context["messages"]):
            raise ModelFailure("unapproved_test_dialogue")
        labels = context["host_labels"]
        if (
            set(labels) != {"stores", "orders"}
            or set(labels["stores"]) - {"A", "B"}
            or set(labels["orders"]) - {"hôm qua", "tuần trước", "CONTRACT-ORDER-A"}
        ):
            raise ModelFailure("unapproved_test_aliases")
        prior = context["previous_plan"]
        safe = {
            "messages": context["messages"],
            "host_labels": labels,
            "previous_plan": normalize_intent(Intent.model_validate(prior), labels).model_dump(
                mode="json"
            )
            if prior
            else None,
            "search_terms": SEARCH,
            "observations": [],
            "failure": context["failure"],
        }
        if safe["failure"] and not all(
            isinstance(v, str) and re.fullmatch(r"[a-zA-Z0-9_]{1,55}", v)
            for v in safe["failure"].values()
        ):
            safe["failure"] = {"reason": "execution_failure"}

        def request():
            return TurnRequest(
                task="glowup-m11-plan",
                system=SYSTEM,
                data_class="synthetic_public",
                max_output=OUTPUT,
                input=json.dumps(safe, ensure_ascii=False, separators=(",", ":")),
            )

        for item in reversed(context["observations"]):
            safe["observations"].insert(0, safe_observation(item))
            if len(wire_bytes(CAPABILITY, request(), Intent)) + 128 > INPUT:
                safe["observations"].pop(0)
                break
        self.contexts.append(safe)

        def charge(incoming, outgoing, retry):
            if incoming > INPUT or monotonic() >= self.deadline:
                raise ModelFailure("model_input_or_deadline_cap")
            self.ledger.model_attempt(incoming, outgoing, retry)

        try:
            reply = self.gateway.call(
                request(),
                Intent,
                max_attempts=1,
                before_attempt=charge,
                usage_observer=self.ledger.model_usage,
                remaining_seconds=lambda: self.deadline - monotonic(),
            )
        except GatewayError as exc:
            raise ModelFailure(str(exc)) from None
        return normalize_intent(Intent.model_validate(reply.value), labels)


def fixture_transport(_url, _headers, body, _timeout):
    """Explicit offline transport for wiring controls. Outputs are test vectors, never pilot evidence."""
    payload = json.loads(body)
    messages = json.loads(payload["messages"][-1]["content"])["messages"]
    latest = messages[-1]
    contract = any("CONTRACT" in m.upper() for m in messages)
    query = SEARCH[int(contract)]
    intent = {"query": query, "goals": ["stock", "product"], "store": "A", "size": 30}
    first = messages[0]
    cards = CASES["cards"]
    demo = CASES["contract_demo"]
    if first == cards["D1"]["message"] or first == demo[0][0]:
        if latest in {cards["D1"]["changed"], demo[0][1]}:
            intent["size"] = 50
    elif first == cards["B2"]["message"] or first == demo[1][0]:
        intent.update(
            goals=["total", "coupon"] if contract else ["total"],
            quantity=1,
            coupon="CONTRACT-PUBLIC" if contract else "DEMO15",
        )
        if not contract:
            intent["budget"] = 500000 if latest == cards["B2"]["changed"] else 300000
    elif first == cards["P1"]["message"] or first == demo[2][0]:
        intent = {
            "query": query,
            "goals": ["tracking", "line"],
            "order": "CONTRACT-ORDER-A"
            if contract
            else "tuần trước"
            if latest == cards["P1"]["changed"]
            else "hôm qua",
        }
        intent.update({"size": 30} if len(messages) > 1 else {"ask": "line_size"})
    else:
        raise GatewayError("unregistered_offline_vector")
    return Reply(
        200,
        {
            "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(intent)}}],
            "model": "synthetic-wiring-replies",
        },
    )


def offline_gateway():
    return Gateway(
        CAPABILITY,
        Quota(
            Limits(
                attempts=8,
                rpm=8,
                tpm=80000,
                input_tpm=80000,
                output_tpm=8000,
                tokens=80000,
                timeout=8,
                retries=0,
            )
        ),
        mode="mock",
        transport=fixture_transport,
    )
