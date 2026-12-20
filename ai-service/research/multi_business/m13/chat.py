"""M13 real-model conversations through the existing loopback chat endpoint."""

import json
from dataclasses import asdict
from http.server import ThreadingHTTPServer
from threading import Thread
from time import monotonic, perf_counter_ns

from app.multi_business.tools import RunLedger
from research.multi_business.baselines.g import StepError
from research.multi_business.baselines.g_model import ModelFailure
from research.multi_business.baselines.g_plan import compile_plan
from research.multi_business.claims import Reply
from research.multi_business.m12.cases import TEST_CASES, assess
from research.multi_business.m12.chat import (
    DEMO,
    QUESTIONS_M12,
    ChatHub,
    Conversation,
    conversation,
    render,
)
from research.multi_business.m12.run import STOPS
from research.multi_business.m13.cases import FRESH, assess_fresh
from research.multi_business.m13.context import Context, ContextPlanner
from research.multi_business.m13.evidence import ContextG
from research.multi_business.m13.run import VERSIONS, available, has_attempts
from scripts.multi_business.chat_server import Handler, Hub
from scripts.multi_business.chat_session import TurnPort


class ContextConversation(Conversation):
    def __init__(self, adapter, labels, fit, transport, permitted, ident):
        super().__init__(adapter, labels, fit, transport, permitted, ident)
        self.state = Context()

    def turn(self, message):
        if message not in self.permitted:
            return {"status": "error", "answer": "Kênh thử chỉ nhận câu thử đã đăng ký."}, {}
        self.thread.append(message)
        start = perf_counter_ns()
        deadline = monotonic() + 170
        self.tools.ledger = RunLedger(max_calls=48, max_attempts=80)
        prior = set(self.tools.observations)
        planner = ContextPlanner(
            self.transport,
            self.ident,
            "chat",
            self.permitted,
            deadline,
            max_calls=2,
            context=self.state,
        )
        if self.agent is None or monotonic() - self.created > 30:
            self.agent = ContextG(
                TurnPort(self.tools, self.fit), planner, self.labels, "customer-test", deadline
            )
            self.created = monotonic()
        self.agent.deadline, self.agent.retry_used = deadline, False
        claims, messages, plans = [], [], []
        self.question, question = None, self.question
        error, reply = None, None
        try:
            plans = planner.infer(
                self.thread,
                {k: list(v) for k, v in self.labels.items()},
                question,
                observations=[self.observation_view(o) for o in self.tools.observations.values()],
            )
            for plan in plans:
                if plan.ask:
                    self.question = plan.ask
                    messages.append(QUESTIONS_M12[plan.ask])
                    continue
                self.agent.dependencies = {n["name"]: n["depends"] for n in compile_plan(plan)}
                resolved = self.agent.evaluate(plan)
                claims.extend(resolved)
                messages.extend(render(claim, plan) for claim in resolved)
            reply = Reply.model_validate(
                {
                    "schema_version": "glowup-claims-v1",
                    "claims": claims,
                    "answer": " ".join(messages),
                }
            )
            out = {
                "status": "needs_input"
                if self.question
                else "complete"
                if claims and all(claim["status"] == "known" for claim in claims)
                else "partial",
                "answer": reply.answer,
            }
        except (ModelFailure, StepError, ValueError) as exc:
            error = (
                exc.reason
                if isinstance(exc, StepError)
                else (str(exc) if isinstance(exc, ModelFailure) else "answer_encoding")
            )
            out = self.failure(error, plans)
        meter = self.tools.ledger
        metrics = {
            "logical_calls": meter.logical_calls,
            "adapter_attempts": meter.adapter_attempts,
            "physical_backend_http": meter.physical_http,
            "latency_ms": (perf_counter_ns() - start) / 1e6,
        }
        self.last_details = {
            "response": out,
            "reply": reply.model_dump(mode="json") if reply else None,
            "reason": error,
            "metrics": metrics,
            "plans": [p.model_dump(mode="json") for p in plans],
            "contexts": planner.contexts,
            "tools": [asdict(o) for k, o in self.tools.observations.items() if k not in prior],
        }
        return out, metrics

    @staticmethod
    def observation_view(observation):
        return {
            "tool": observation.tool,
            "status": observation.status,
            "data": json.loads(observation.projection_json),
        }

    def failure(self, reason, plans):
        if reason == "order_not_available":
            return {
                "status": "denied",
                "answer": "Mình không thể tra đơn này trong phiên hiện tại.",
            }
        if reason == "empty_candidates":
            return {
                "status": "not_found",
                "answer": "Mình chưa tìm thấy sản phẩm này trong catalog.",
            }
        if reason in {"no_unique_visible_volume", "no_unique_order_line"}:
            self.question = "line_size" if plans and "line" in plans[-1].goals else "size"
            return {"status": "needs_input", "answer": QUESTIONS_M12[self.question]}
        return {"status": "error", "answer": "Mình chưa xác nhận được thông tin ở lượt này."}


class ContextHub(ChatHub):
    def session(self, key):
        key, _ = Hub.session(self, key)
        if key is None:
            return None, None
        with self.lock:
            stamp, obj = self.sessions[key]
            if not isinstance(obj, ContextConversation):
                obj = ContextConversation(
                    *self.shared, self.fit, self.transport, self.permitted, self.stage
                )
                self.sessions[key] = (stamp, obj)
        return key, obj


def live(stage, journal, transport):
    definitions = {"legacy": TEST_CASES, "fresh": FRESH}
    cases = (
        DEMO
        if stage == "demo"
        else {name: case["messages"] for name, case in definitions[stage].items()}
    )
    hub = ContextHub(transport, cases, stage)
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.hub = hub
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            for name, texts in cases.items():
                ident = f"{VERSIONS['regression']}/{stage}/{name}"
                if not available(journal, ident):
                    continue
                turns = conversation(server, texts, ident)
                stop = next((turn["reason"] for turn in turns if turn["reason"] in STOPS), None)
                if stop and not has_attempts(journal, ident):
                    print(
                        json.dumps({"id": ident, "state": "not_started", "reason": stop}),
                        flush=True,
                    )
                    return
                verdict = (
                    assess_fresh(FRESH[name], turns)
                    if stage == "fresh"
                    else assess(name, turns, new=stage == "legacy")
                )
                journal.case(ident, {"phase": stage, "name": name, "turns": turns, **verdict})
                print(json.dumps({"id": ident, **verdict}), flush=True)
                if stop:
                    return
        finally:
            server.shutdown()
            worker.join()
