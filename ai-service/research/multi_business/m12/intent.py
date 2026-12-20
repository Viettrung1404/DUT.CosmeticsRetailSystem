"""Constrained intent extraction and deterministic entity/slot reconciliation."""

import json
import re
import unicodedata
from datetime import UTC, datetime
from time import monotonic
from typing import Literal

from pydantic import BaseModel, ConfigDict, ValidationError

from app.llm_gateway import SENSITIVE
from research.multi_business.baselines.g_model import ModelFailure
from research.multi_business.baselines.g_plan import Intent
from research.multi_business.m12.transport import MODEL, Stop

Goal = Literal["product", "stock", "total", "coupon", "tracking", "line"]


class Slots(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    goals: list[Goal]
    query: str | None
    size: int | None
    store: str | None
    quantity: int | None
    coupon: str | None
    budget: int | None
    order: str | None
    clear_coupon: bool


SCHEMA = {
    "type": "object",
    "properties": {
        "goals": {
            "type": "array",
            "items": {
                "type": "string",
                "enum": ["product", "stock", "total", "coupon", "tracking", "line"],
            },
        },
        **{k: {"type": ["string", "null"]} for k in ("query", "store", "coupon", "order")},
        **{k: {"type": ["integer", "null"]} for k in ("size", "quantity", "budget")},
        "clear_coupon": {"type": "boolean"},
    },
    "required": list(Slots.model_fields),
    "additionalProperties": False,
}
SYSTEM = """Extract shopping intent from Vietnamese (with/without accents). JSON only.
goals: product=identify; stock=explicit inventory question; total=merchandise quote or comparison to budget; coupon=verdict on validity only if explicitly asked, applying a code is not a request for the verdict; tracking=order delivery; line=return eligibility for a line.
Do not add stock merely because a shop or quantity is mentioned. Do not add product merely because a name is mentioned; it belongs in query.
query is the COMPLETE catalog name or complete product type, preserve accents. Keep every meaningful word in a product type, omit packaging, volume and locations. size in ml, quantity is count, budget in VND. 'nửa triệu' = 500000. Map Vietnamese number words to integers, including a short answer to questioned_slot. Keep prior goals and slots unless the customer replaces them. Null means unspecified. clear_coupon true only when removing the code.
Store/order use the customer-facing alias from labels when matched; if an explicit unknown order is mentioned retain its text. Never emit IDs or inferred inventory. For unspecified size, null. A reply to a question only updates that slot. Reuse the same product/size if only the order changes."""
QUESTION_PRIORITY = (
    ("order", {"tracking", "line"}),
    ("line_size", {"line"}),
    ("query", {"product", "stock", "total", "coupon", "line"}),
    ("size", {"stock", "total", "coupon"}),
    ("store", {"stock", "total", "coupon"}),
    ("quantity", {"total", "coupon"}),
    ("coupon", {"coupon"}),
)
GROUPS = ({"product", "stock"}, {"total", "coupon"}, {"tracking", "line"})


def fold(value):
    normalized = unicodedata.normalize("NFKD", value.casefold()).replace("đ", "d")
    return " ".join(
        re.findall(r"\w+", "".join(ch for ch in normalized if not unicodedata.combining(ch)))
    )


def alias(value, choices):
    if not value:
        return None
    matched = [s for s in choices if fold(s) == fold(value)]
    return matched[0] if len(matched) == 1 else value


UNITS = dict(
    zip(
        ("khong", "mot", "hai", "ba", "bon", "nam", "sau", "bay", "tam", "chin"),
        range(10),
        strict=True,
    )
)
UNITS.update(tu=4, lam=5, mot=1)
WORD = "|".join(UNITS)
NUMBER = re.compile(
    rf"\b(\d+|(?:{WORD}) muoi(?: (?:{WORD}))?|muoi(?: (?:{WORD}))?|{WORD})\s*(ml|mi li lit|mililit)\b"
)
PACKAGING = {"mon", "dong", "chai", "lo", "hu", "tuyp"}
STOCK_WORDS = re.compile(
    r"\b(con|ton kho|ton may|so luong con|co hang|co may lo|co may chai|may lo|may chai|co san)\b"
)
PRODUCT_REFERENCE = re.compile(
    r"\b(?:mon|dong|san pham)\s+(.+?)(?=\s+(?:trong|cua|gui tra|co duoc|da|o don)\b|$)"
)
ORDER_REFERENCE = re.compile(r"\b(?:don|kien)\s+([a-z0-9]+(?:-[a-z0-9]+)+)\b", re.IGNORECASE)
QUOTE_WORDS = re.compile(
    r"\b(tien hang|tien san pham|bao gia|tong tien|muc chi|ngan sach|vua vi|bao nhieu tien)\b"
)
COUPON_CHECK = re.compile(r"\b(thu|kiem tra|dung duoc|hop le|chap nhan|dung sao)\b")
CODE = re.compile(r"\b(?:ma\s+|ap\s+|dung\s+)([a-z0-9]+(?:-[a-z0-9]+)+|[a-z]+[0-9]+)\b")
QUANTITY = re.compile(rf"\b(\d+|{WORD})\s+(chai|lo|hu|tuyp|hop)\b")
MONEY = re.compile(
    rf"\b(nua|\d+(?:[.,]\d{{3}})*|(?:{WORD}) tram(?: (?:{WORD}) muoi)?(?: (?:{WORD}))?|(?:{WORD}) muoi(?: (?:{WORD}))?|muoi(?: (?:{WORD}))?|{WORD})\s*(nghin|ngan|trieu|dong|k)\b"
)


def number_value(value):
    if value == "nua":
        return 0.5
    if value[0].isdigit():
        return int(value.replace(".", "").replace(",", ""))
    words = value.split()
    if len(words) > 1 and words[1] == "tram":
        return 100 * UNITS[words[0]] + (number_value(" ".join(words[2:])) if len(words) > 2 else 0)
    if words[0] == "muoi":
        return 10 + (UNITS[words[1]] if len(words) > 1 else 0)
    if len(words) > 1 and words[1] == "muoi":
        return 10 * UNITS[words[0]] + (UNITS[words[2]] if len(words) > 2 else 0)
    return UNITS[words[0]]


def explicit_volume(text):
    hits = list(NUMBER.finditer(fold(text)))
    return number_value(hits[0][1]) if len(hits) == 1 else None


def product_name(value):
    if not value:
        return None
    parts = re.findall(r"\w+", value)
    if volume := NUMBER.search(fold(value)):
        count = len(fold(value)[: volume.start()].split())
        parts = parts[:count]
    while parts and fold(parts[0]) in PACKAGING:
        parts = parts[1:]
    while parts and fold(parts[-1]) in PACKAGING | {"ban", "size", "dung", "tich"}:
        parts = parts[:-1]
    return " ".join(parts).strip() or None


def reconcile(raw, previous, labels, *, message=""):
    previous = previous or {}
    latest = raw.model_dump()
    goals = set(latest["goals"] or previous.get("goals", []))
    utterance = fold(message)
    if QUOTE_WORDS.search(utterance):
        goals.add("total")
    if (
        "coupon" in goals
        and not COUPON_CHECK.search(utterance)
        and "coupon" not in previous.get("goals", [])
    ):
        goals.discard("coupon")
    if not goals:
        raise Stop("no_supported_goal")
    if goals & {"total", "coupon"} and "stock" in goals and not STOCK_WORDS.search(fold(message)):
        goals.discard("stock")
    if "stock" in goals:
        goals.add("product")
    elif goals & {"total", "coupon", "line", "tracking"}:
        # A product slot grounds the quote/line. A separate lookup goal is
        # necessary only when a stock chain also needs a product claim.
        goals.discard("product")
    prior_goals = set(previous.get("goals", []))
    # Carry the current selection only when a requested chain continues.
    if prior_goals and not any(prior_goals & group and goals & group for group in GROUPS):
        previous = {}
    data = {
        key: latest[key] if latest[key] is not None else previous.get(key)
        for key in ("query", "size", "store", "quantity", "coupon", "budget", "order")
    }
    for key in ("query", "coupon", "order", "store"):
        if data[key] is not None:
            data[key] = data[key].strip() or None
    if goals & {"tracking", "line"}:
        ref = ORDER_REFERENCE.search(value_without_accents(message))
        if ref:
            data["order"] = ref[1]
    data["order"] = alias(data["order"], labels["orders"])
    data["store"] = alias(data["store"], labels["stores"])
    data["query"] = product_name(data["query"])
    if not data["query"]:
        data["query"] = previous.get("query")
    if not data["query"] and (reference := PRODUCT_REFERENCE.search(fold(message))):
        data["query"] = product_name(reference[1])
    if (volume := explicit_volume(message)) is not None:
        data["size"] = volume
    if goals & {"total", "coupon"}:
        if quantity := QUANTITY.search(utterance):
            data["quantity"] = number_value(quantity[1])
        if QUOTE_WORDS.search(utterance) and (
            money := MONEY.search(value_without_accents(message))
        ):
            multiplier = {"nghin": 1000, "ngan": 1000, "trieu": 1000000, "dong": 1, "k": 1000}
            data["budget"] = int(number_value(money[1]) * multiplier[money[2]])
        if code := CODE.search(value_without_accents(message)):
            data["coupon"] = code[1].upper()
    if data["order"] and data["order"] not in labels["orders"] and goals & {"tracking", "line"}:
        raise Stop("order_not_available")
    if (
        data["store"]
        and data["store"] not in labels["stores"]
        and goals & {"stock", "total", "coupon"}
    ):
        data["store"] = None
    if raw.clear_coupon:
        data["coupon"] = None
    if data["coupon"]:
        data["coupon"] = data["coupon"].upper()
        if "total" in goals and re.search(r"\bma\b", utterance) and COUPON_CHECK.search(utterance):
            goals.add("coupon")
    plans = []
    for group in GROUPS:
        requested = [
            k
            for k in ("product", "stock", "total", "coupon", "tracking", "line")
            if k in goals & group
        ]
        if not requested:
            continue
        asked = next(
            (
                key
                for key, wanted in QUESTION_PRIORITY
                if set(requested) & wanted and data["size" if key == "line_size" else key] is None
            ),
            None,
        )
        try:
            plan = Intent.model_validate({**data, "goals": requested, "ask": asked})
        except ValidationError:
            raise Stop("invalid_domain_slots", recoverable=True) from None
        plans.append(plan)
    return plans


def value_without_accents(value):
    return "".join(
        ch
        for ch in unicodedata.normalize("NFKD", value.casefold()).replace("đ", "d")
        if not unicodedata.combining(ch)
    )


def build_request(message, previous, labels, question, failure, repair):
    state = {"turn": message, "active": previous or {}, "labels": labels}
    if question:
        state["questioned_slot"] = question
    if failure:
        state["last_tool_error"] = failure
    prompt = (
        SYSTEM
        if not repair
        else SYSTEM
        + "\nThe prior reply could not be used. Re-extract the slots; use null for unknowns."
    )
    return {
        "model": MODEL,
        "temperature": 0,
        "reasoning_effort": "low",
        "max_completion_tokens": 850 if repair else 650,
        "messages": [
            {"role": "system", "content": prompt},
            {
                "role": "user",
                "content": json.dumps(state, ensure_ascii=False, separators=(",", ":")),
            },
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "glowup_intent", "strict": True, "schema": SCHEMA},
        },
    }


def continuation(plans):
    return {
        **plans[-1].model_dump(exclude={"ask", "refresh"}, exclude_none=True),
        "goals": [g for p in plans for g in p.goals],
    }


class Planner:
    def __init__(self, transport, case, stage, permitted, deadline, *, max_calls=5):
        self.transport, self.case, self.stage, self.allowed = (
            transport,
            case,
            stage,
            frozenset(permitted),
        )
        self.deadline, self.max_calls = deadline, max_calls
        self.contexts = []
        self.spend = 0
        self.sent = set()

    def infer(self, messages, previous, labels, question=None, failure=None):
        if not messages or any(x not in self.allowed for x in messages):
            raise ModelFailure("unapproved_synthetic_dialogue")
        # The current turn and structured selections convey history. The initial
        # text is needed only after a failed first turn without usable slots.
        turn = messages[-1]
        if not previous and len(messages) > 1:
            turn = messages[0] + "\n" + turn
        previous = {
            k: v
            for k, v in (previous or {}).items()
            if k not in {"ask", "refresh"} and v is not None
        }
        for repair in (False, True):
            if self.spend >= self.max_calls or monotonic() >= self.deadline:
                raise ModelFailure("planner_call_budget")
            request = build_request(turn, previous, labels, question, failure, repair)
            wire = json.dumps(request, ensure_ascii=False, sort_keys=True)
            if wire in self.sent:
                raise ModelFailure("repeated_plan_request")
            self.sent.add(wire)
            self.contexts.append(
                {"at": datetime.now(UTC).isoformat(), "request": request, "repair": repair}
            )
            self.spend += 1
            try:
                raw = self.transport.call(
                    request, case=self.case, stage=self.stage, deadline=self.deadline
                )
                slots = Slots.model_validate_json(raw)
                self.contexts[-1]["decoded"] = {
                    k: v
                    for k, v in slots.model_dump().items()
                    if not isinstance(v, str) or (len(v) <= 100 and not SENSITIVE.search(v))
                }
                return reconcile(slots, previous, labels, message=messages[-1])
            except ValidationError as exc:
                # Field paths and validator codes suffice without storing unsanitized completion text.
                self.contexts[-1]["violations"] = [
                    {"field": ".".join(str(v) for v in issue["loc"]), "type": issue["type"]}
                    for issue in exc.errors(
                        include_input=False, include_context=False, include_url=False
                    )
                ]
                error = Stop("invalid_structure", recoverable=True)
            except Stop as exc:
                error = exc
            if not error.recoverable or repair:
                raise ModelFailure(str(error)) from None
        raise AssertionError("unreachable repair loop")

    def plan(self, context):
        prior = context["previous_plan"]
        plans = self.infer(
            context["messages"],
            prior,
            context["host_labels"],
            question=prior.get("ask") if prior else None,
            failure=context["failure"],
        )
        if len(plans) != 1:
            raise ModelFailure("scored_episode_requires_one_chain")
        return plans[0]
