"""Bounded structured model interface for G. Local mock and admitted provider share the schema."""

import json
import re
from time import monotonic

from app.llm_gateway import (
    Capability,
    Gateway,
    GatewayError,
    Limits,
    Quota,
    Reply,
    TurnRequest,
    wire_bytes,
)
from research.multi_business.baselines.g_plan import Intent

MODEL_CALLS = 4
INPUT_CAP = 6000
OUTPUT_CAP = 500
TIMEOUT_SECONDS = 30
SYSTEM = (
    "Understand raw Vietnamese retail conversation and return the current goal and input slots in the schema. "
    "Preserve previous slots unless explicitly changed. Goals are product (name), stock, total (merchandise "
    "and optional budget comparison), coupon, tracking, line (return eligibility). Use Vietnamese product search "
    "terms and explicitly requested volume, store label, order label, quantity, budget in integer VND and coupon. "
    "Use only the authenticated labels supplied by the host. Ask one narrowly scoped question when needed, "
    "especially line_size when the requested order has a line goal but the user has not supplied the volume. "
    "Given a failed action, use projected observations to correct the plan or clarify. "
    "If the latest message reports a source change, include the affected tool names in refresh. "
    "Runtime resolves product and variant via search and detail, availability by variant and store, and uses H "
    "for basket quote. Never invent IDs, stock or prices."
)


class ModelFailure(Exception):
    pass


class PlannerModel:
    def __init__(self, gateway, ledger, deadline):
        self.gateway, self.ledger, self.deadline = gateway, ledger, deadline
        self.contexts = []

    def plan(self, context):
        if self.ledger.model_calls >= MODEL_CALLS:
            raise ModelFailure("model_budget_exhausted")

        def request_for(data):
            return TurnRequest(
                task="glowup-g-plan-v1",
                system=SYSTEM,
                input=json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                max_output=OUTPUT_CAP,
                data_class="synthetic_public",
            )

        visible = {**context, "observations": []}
        for observation in reversed(context["observations"]):
            candidate = {**visible, "observations": [observation, *visible["observations"]]}
            if (
                len(wire_bytes(self.gateway.capability, request_for(candidate), Intent)) + 128
                <= INPUT_CAP
            ):
                visible = candidate
        request = request_for(visible)
        self.contexts.append(visible)

        def charge(tokens_in, tokens_out, retry):
            if tokens_in > INPUT_CAP or monotonic() >= self.deadline:
                raise ModelFailure("model_input_or_deadline_cap")
            self.ledger.model_attempt(tokens_in, tokens_out, retry)

        try:
            reply = self.gateway.call(
                request,
                Intent,
                max_attempts=1,
                before_attempt=charge,
                usage_observer=self.ledger.model_usage,
                remaining_seconds=lambda: self.deadline - monotonic(),
            )
        except GatewayError as e:
            raise ModelFailure(str(e)) from None
        return Intent.model_validate(reply.value)


def parse_fixture_language(messages, previous):
    """Mock-only parser for this vocabulary. It receives just the same public model input."""
    text = " ".join(messages).casefold()
    prior = previous or {}
    goals = list(prior.get("goals", ()))
    if "tồn" in text:
        goals = ["product", "stock"]
    elif "tiền hàng" in text:
        goals = ["total"] + (["coupon"] if "mã dùng được" in text else [])
    elif "đơn" in text and "điều kiện trả" in text:
        goals = ["tracking", "line"]
    size = re.findall(r"(\d+)\s*ml", text)
    stores = re.findall(r"(?:cửa hàng\s+|\bở\s+|\btại\s+)([ab])\b", text)
    orders = re.findall(r"đơn\s+(hôm qua|tuần trước)", text)
    counts = re.findall(r"\b(một|hai|\d+)\s+chai", text)
    budgets = re.findall(r"ngân sách\s+(?:lên\s+)?([\d.]+)\s*đồng", text)
    coupons = re.findall(r"\b(demo\d+)\b", text)
    latest = messages[-1].casefold()
    return {
        "goals": goals,
        "query": "kem dưỡng" if "kem dưỡng" in text else prior.get("query"),
        "size": int(size[-1]) if size else prior.get("size"),
        "store": stores[-1].upper() if stores else prior.get("store"),
        "order": orders[-1] if orders else prior.get("order"),
        "quantity": {"một": 1, "hai": 2}.get(
            counts[-1], int(counts[-1]) if counts[-1].isdigit() else None
        )
        if counts
        else prior.get("quantity"),
        "budget": int(budgets[-1].replace(".", "")) if budgets else prior.get("budget"),
        "coupon": coupons[-1].upper() if coupons else prior.get("coupon"),
        "ask": "line_size" if "line" in goals and not size and not prior.get("size") else None,
        "refresh": ["H"] if "giá vừa thay đổi" in latest else [],
    }


def mock_gateway():
    """Fixtures drive the wire response through Gateway with no external connection."""

    def transport(_url, _headers, body, _timeout):
        request = json.loads(body)
        public = json.loads(request["messages"][-1]["content"])
        data = parse_fixture_language(public["messages"], public["previous_plan"])
        return Reply(
            200,
            {
                "model": "fixture-vietnamese-v1",
                "message": {"content": json.dumps(data)},
                "prompt_eval_count": len(body) // 4,
                "eval_count": len(json.dumps(data).encode()) // 4,
            },
        )

    return Gateway(
        Capability(
            provider="ollama",
            model="fixture-vietnamese-v1",
            revision="m04-1",
            structured="schema",
            context_limit=16000,
            output_limit=OUTPUT_CAP,
        ),
        Quota(
            Limits(
                attempts=MODEL_CALLS,
                rpm=60,
                tpm=32000,
                input_tpm=28000,
                output_tpm=4000,
                tokens=MODEL_CALLS * (INPUT_CAP + OUTPUT_CAP),
                timeout=TIMEOUT_SECONDS,
                retries=0,
            )
        ),
        mode="mock",
        transport=transport,
    )
