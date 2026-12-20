"""Local chat turn host for the read-only development integration."""

import json
import re
from dataclasses import dataclass, field
from threading import Lock
from time import monotonic, perf_counter_ns
from uuid import UUID

from app.llm_gateway import Reply
from app.models import ExecutionBudget
from app.multi_business.state import Binding, Dialogue
from app.multi_business.tools import BusinessTools, RunLedger
from app.multi_business.workflows import Workflow
from research.multi_business.baselines.g import G, StepError
from research.multi_business.baselines.g_model import (
    ModelFailure,
    PlannerModel,
    mock_gateway,
    parse_fixture_language,
)
from research.multi_business.baselines.g_plan import Intent, compile_plan
from research.multi_business.pilot.presentation import sentence
from research.multi_business.scope.arms import ScopedG

TURN_SECONDS = 25
FRESH_SECONDS = 30
MAX_TURNS = 12
QUESTIONS = {
    "line_size": "Bạn muốn kiểm tra điều kiện trả của dòng 30 ml hay 50 ml?",
    "size": "Bạn muốn kiểm tra phiên bản dung tích bao nhiêu ml?",
    "store": "Bạn muốn kiểm tra ở cửa hàng A hay B?",
    "order": "Bạn muốn kiểm tra đơn nào trong phiên thử?",
    "query": "Bạn muốn tìm sản phẩm nào?",
    "quantity": "Bạn muốn tính tiền cho bao nhiêu chai?",
    "candidate": "Bạn muốn chọn sản phẩm hoặc phiên bản nào?",
    "coupon": "Bạn muốn kiểm tra mã ưu đãi nào?",
}
ACTIONS = re.compile(
    r"\b(?:đặt\s+mua|đặt\s+đơn|thanh\s+toán\s+giúp|hủy\s+đơn|gửi\s+yêu\s+cầu\s+trả|lưu\s+yêu\s+thích)\b",
    re.IGNORECASE,
)


def render(claim, selection):
    if claim["predicate"] == "line_return_eligible":
        result = "đủ điều kiện trả" if claim["value"] else "chưa đủ điều kiện trả"
        return f"Dòng {selection['query']} {selection['size']} ml {result}."
    return sentence(claim, selection)


def parse_local(messages, prior, *, contract=False):
    latest = messages[-1].casefold()
    intent = prior or {}
    # Pick the current topic by its explicit cue. A follow-up keeps prior slots.
    if "tiền hàng" in latest or "tính giá" in latest:
        goals = ["total"] + (["coupon"] if "kiểm tra mã" in latest else [])
    elif "tồn" in latest or "còn hàng" in latest:
        goals = ["product", "stock"]
    elif "đơn" in latest and ("điều kiện trả" in latest or "trạng thái nào" in latest):
        goals = ["tracking", "line"] if "điều kiện trả" in latest else ["tracking"]
    else:
        goals = intent.get("goals", [])
    if goals and set(goals) != set(intent.get("goals", [])):
        # A newly named task starts a new selection. Corrections within that task retain it.
        intent = {"goals": goals}
    data = parse_fixture_language([messages[-1]], intent)
    data["goals"] = goals
    if contract:
        names = re.findall(r"\bcontract serum(?: (?:full|partial|missing))?\b", latest)
        if names:
            data["query"] = names[-1].title()
        codes = re.findall(r"\bcontract-(?:public|a-only|expired)\b", latest)
        if codes:
            data["coupon"] = codes[-1].upper()
        orders = re.findall(r"\bcontract-order-[ab]\b", latest)
        if orders:
            data["order"] = orders[-1].upper()
    if latest.strip() in {"a", "b"}:
        data["store"] = latest.strip().upper()
    if latest.strip() in {"hôm qua", "tuần trước"}:
        data["order"] = latest.strip()
    if latest.strip().isdigit() and intent.get("ask") == "quantity":
        data["quantity"] = int(latest.strip())
    if "kiểm tra lại" in latest:
        data["refresh"] = ["availability", "H", "coupon", "tracking", "eligibility"]
    if "line" in goals and not data["size"]:
        data["ask"] = "line_size"
    else:
        data["ask"] = None
    if goals and goals != ["tracking"] and not data["query"]:
        data["ask"] = "query"
    if set(goals) & {"stock", "total", "coupon"} and not data["size"]:
        data["ask"] = "size"
    if set(goals) & {"stock", "total", "coupon"} and not data["store"]:
        data["ask"] = "store"
    if "total" in goals and not data["quantity"] and not data["ask"]:
        data["ask"] = "quantity"
    if "coupon" in goals and not data["coupon"] and not data["ask"]:
        data["ask"] = "coupon"
    if set(goals) & {"tracking", "line"} and not data["order"]:
        data["ask"] = "order"
    return data


def local_gateway(contract):
    gateway = mock_gateway()

    def transport(_url, _headers, body, _timeout):
        request = json.loads(json.loads(body)["messages"][-1]["content"])
        data = parse_local(request["messages"], request["previous_plan"], contract=contract)
        content = json.dumps(data)
        return Reply(
            200,
            {
                "model": gateway.capability.model,
                "message": {"content": content},
                "prompt_eval_count": len(body) // 4,
                "eval_count": len(content.encode()) // 4,
            },
        )

    gateway.transport = transport
    return gateway


@dataclass
class TurnPort:
    tools: BusinessTools
    fit: dict

    def read(self, tool, **kwargs):
        return self.tools.read("chat", tool, **kwargs)

    def purchase(self, requests, slots, *, binding):
        d = self.tools.dialogue
        d.bind("chat", binding)
        work = Workflow(self.tools, self.fit)
        result = work.purchase(
            "chat",
            requests,
            slots,
            limits=ExecutionBudget(calls=24, simulated=24, deadline_ms=3000),
        )
        selection = d.goal("chat").selected.basket
        refs = []
        if result.status == "verified":
            run = next(reversed(work.basket_runs.values()))
            refs = [
                self.tools.observations[ref]
                for tool, stage, admission, ref in run["dispatches"]
                if tool == "preview"
                and stage == "T1"
                and admission
                and self.tools.observations[ref].status == "ok"
            ]
        return result, selection, tuple(refs[-1:])


@dataclass
class Chat:
    tools: BusinessTools
    labels: dict
    fit: dict
    mode: str
    physical: bool
    intent: dict | None = None
    agent: G | None = None
    turns: int = 0
    scope_refresh_at: float = 0
    lock: Lock = field(default_factory=Lock)

    @classmethod
    def create(cls, adapter, labels, fit, mode, physical):
        d = Dialogue(frozenset(UUID(v) for v in labels["orders"].values()))
        d.bind("chat", Binding())
        return cls(BusinessTools(adapter, d, physical=physical), labels, fit, mode, physical)

    def turn(self, text):
        start = perf_counter_ns()
        self.turns += 1
        ledger = RunLedger(max_calls=48, max_attempts=80)
        self.tools.ledger = ledger
        previous_obs = set(self.tools.observations)
        requested = completed = rechecks = 0
        status = "error"
        answer = "Chưa thể lấy đủ dữ liệu. Bạn có thể thử lại."
        try:
            if self.turns > MAX_TURNS:
                return {
                    "status": "error",
                    "answer": "Phiên đã hết lượt. Hãy mở cuộc trò chuyện mới.",
                }, self.metrics(start, [], 0, 0, 0, "error")
            if ACTIONS.search(text):
                return {
                    "status": "error",
                    "answer": "Kênh này chỉ hỗ trợ tra cứu và xem trước.",
                }, self.metrics(start, [], 0, 0, 0, "error")
            deadline = monotonic() + TURN_SECONDS
            gateway = local_gateway(self.physical) if self.mode == "g" else None
            model = PlannerModel(gateway, ledger, deadline) if gateway else None
            raw = parse_local([text], self.intent, contract=self.physical)
            if not raw["goals"]:
                answer = "Bạn muốn tìm sản phẩm và tồn, tính tiền hàng hay kiểm tra đơn?"
                status = "needs_input"
            else:
                requested = len(raw["goals"])
                if model:
                    intent = model.plan(
                        {
                            "messages": [text],
                            "host_labels": {k: list(v) for k, v in self.labels.items()},
                            "previous_plan": self.intent,
                            "observations": [],
                            "failure": None,
                        }
                    )
                else:
                    intent = Intent.model_validate(raw)
                if (
                    self.agent is None
                    or self.mode == "baseline"
                    or monotonic() - self.scope_refresh_at > FRESH_SECONDS
                ):
                    cls = ScopedG if self.mode == "g" else G
                    self.agent = cls(
                        TurnPort(self.tools, self.fit),
                        model,
                        self.labels,
                        "customer-test",
                        deadline,
                    )
                    self.scope_refresh_at = monotonic()
                agent = self.agent
                agent.deadline = deadline
                agent.retry_used = False
                self.intent = intent.model_dump(mode="json")
                if intent.ask:
                    answer = QUESTIONS[intent.ask]
                    status = "needs_input"
                else:
                    agent.dependencies = {
                        node["name"]: node["depends"] for node in compile_plan(intent)
                    }
                    claims = agent.evaluate(intent)
                    completed = sum(c["status"] == "known" for c in claims)
                    display = intent.model_dump(exclude_none=True)
                    answer = " ".join(render(c, display) for c in claims)
                    status = "complete" if completed == requested else "partial"
        except (StepError, ModelFailure, ValueError, KeyError) as exc:
            if isinstance(exc, StepError) and exc.reason == "no_match_within_candidates":
                answer = "Chưa tìm được giỏ phù hợp trong các sản phẩm đã kiểm tra."
            elif isinstance(exc, StepError) and exc.reason == "no_unique_order_line":
                answer = "Chưa xác định được dòng hàng này trong đơn đã chọn."
            elif isinstance(exc, StepError) and exc.category == "request_understanding":
                status = "needs_input"
                answer = "Bạn chọn cửa hàng hoặc đơn nào trong phiên thử?"
        observations = [o for key, o in self.tools.observations.items() if key not in previous_obs]
        old_tools = {self.tools.observations[k].tool for k in previous_obs}
        rechecks = sum(
            o.tool in old_tools & {"availability", "preview", "tracking", "eligibility"}
            for o in observations
        )
        return {"status": status, "answer": answer}, self.metrics(
            start, observations, requested, completed, rechecks, status
        )

    def metrics(self, start, observations, requested, completed, rechecks, status):
        meter = self.tools.ledger
        return {
            "status": status,
            "goals_requested": requested,
            "goals_completed": completed,
            "goal_completion": completed / requested if requested else None,
            "tool_failures": sum(o.status == "error" for o in observations),
            "unknown_reads": sum(o.status == "unknown" for o in observations),
            "logical_calls": meter.logical_calls,
            "adapter_attempts": meter.adapter_attempts,
            "physical_http": meter.physical_http,
            "model_calls": meter.model_calls,
            "tokens_input_reported": meter.tokens_in_reported,
            "tokens_output_reported": meter.tokens_out_reported,
            "retry": meter.retries,
            "clarifications": int(status == "needs_input"),
            "rechecks": rechecks,
            "latency_ms": round((perf_counter_ns() - start) / 1e6, 3),
        }
