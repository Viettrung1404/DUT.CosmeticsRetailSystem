"""M12 real-model chat against the repository's isolated NestJS contract backend."""

import argparse
import json
from dataclasses import asdict
from http.cookiejar import CookieJar
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from time import monotonic, perf_counter_ns
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener

from app.multi_business.tools import RunLedger
from research.multi_business.baselines.g import StepError
from research.multi_business.baselines.g_model import ModelFailure
from research.multi_business.baselines.g_plan import compile_plan
from research.multi_business.claims import Reply
from research.multi_business.m11.catalog import VolumeTools
from research.multi_business.m11.planner import CASES
from research.multi_business.m12.catalog import AgentG
from research.multi_business.m12.intent import Planner, continuation
from research.multi_business.m12.run import ACCOUNT, STOPS, VERSION, verify_release
from research.multi_business.m12.transport import (
    CHECKPOINT,
    Journal,
    Stop,
    Transport,
    verified_account,
)
from research.multi_business.pilot.presentation import sentence
from scripts.multi_business.chat_server import Handler, Hub
from scripts.multi_business.chat_session import QUESTIONS, Chat, TurnPort

QUESTIONS_M12 = {
    **QUESTIONS,
    "line_size": "Bạn muốn kiểm tra dòng có dung tích bao nhiêu ml?",
    "store": "Bạn muốn tra ở cửa hàng nào?",
}
DEMO = dict(zip(("discovery", "purchase", "after_sale"), CASES["contract_demo"], strict=True))


def render(claim, plan):
    predicate = claim["predicate"]
    if predicate == "line_return_eligible":
        label = "đủ điều kiện trả" if claim["value"] else "chưa đủ điều kiện trả"
        return f"Dòng {plan.query} {plan.size} ml {label}."
    if predicate == "coupon_accepted" and not claim["value"]:
        return f"Mã {claim['coupon_code']} chưa được chấp nhận."
    if predicate == "order_status" and claim["value"] not in {"SHIPPING", "DELIVERED"}:
        return f"Đơn {plan.order} có trạng thái {claim['value']}."
    return sentence(claim, plan.model_dump(exclude_none=True))


class Conversation:
    def __init__(self, adapter, labels, fit, transport, permitted, ident):
        original = Chat.create(adapter, labels, fit, "g", True)
        self.tools = VolumeTools(adapter, original.tools.dialogue, physical=True)
        self.labels, self.fit, self.transport, self.permitted, self.ident = (
            labels,
            fit,
            transport,
            permitted,
            ident,
        )
        self.lock, self.turns = Lock(), 0
        self.state, self.question, self.agent = None, None, None
        self.thread = []
        self.created = 0
        self.last_details = None

    def turn(self, message):
        self.turns += 1
        if message not in self.permitted:
            return {"status": "error", "answer": "Kênh thử chỉ nhận câu thử đã đăng ký."}, {}
        self.thread.append(message)
        start = perf_counter_ns()
        deadline = monotonic() + 170
        self.tools.ledger = RunLedger(max_calls=48, max_attempts=80)
        prior = set(self.tools.observations)
        planner = Planner(self.transport, self.ident, "chat", self.permitted, deadline, max_calls=2)
        if not self.agent or monotonic() - self.created > 30:
            self.agent = AgentG(
                TurnPort(self.tools, self.fit), planner, self.labels, "customer-test", deadline
            )
            self.created = monotonic()
        self.agent.deadline, self.agent.retry_used = deadline, False
        error = None
        reply = None
        plans = []
        try:
            plans = planner.infer(
                self.thread, self.state, {k: list(v) for k, v in self.labels.items()}, self.question
            )
            self.state = continuation(plans)
            self.question = None
            messages = []
            claims = []
            for p in plans:
                if p.ask:
                    self.question = p.ask
                    messages.append(QUESTIONS_M12[p.ask])
                    continue
                self.agent.dependencies = {n["name"]: n["depends"] for n in compile_plan(p)}
                resolved = self.agent.evaluate(p)
                claims.extend(resolved)
                messages.extend(render(claim, p) for claim in resolved)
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
                if all(claim["status"] == "known" for claim in claims)
                else "partial",
                "answer": reply.answer,
            }
        except (ModelFailure, StepError, ValueError) as exc:
            error = (
                exc.reason
                if isinstance(exc, StepError)
                else str(exc)
                if isinstance(exc, ModelFailure)
                else "answer_encoding"
            )
            if error == "order_not_available":
                out = {
                    "status": "denied",
                    "answer": "Mình không thể tra đơn này trong phiên hiện tại.",
                }
            elif error == "empty_candidates":
                out = {
                    "status": "not_found",
                    "answer": "Mình chưa tìm thấy sản phẩm này trong catalog.",
                }
            elif error in {"no_unique_visible_volume", "no_unique_order_line"}:
                self.question = (
                    "size" if plans and plans[-1].goals[0] != "tracking" else "line_size"
                )
                out = {"status": "needs_input", "answer": QUESTIONS_M12[self.question]}
            else:
                out = {"status": "error", "answer": "Mình chưa xác nhận được thông tin ở lượt này."}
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


class ChatHub(Hub):
    def __init__(self, transport, cases, stage):
        super().__init__("real", True)
        self.transport, self.stage = transport, stage
        self.permitted = frozenset(text for parts in cases.values() for text in parts)
        self.scenarios = {parts[0]: name for name, parts in cases.items()}

    def session(self, key):
        key, _ = super().session(key)
        if key is None:
            return None, None
        with self.lock:
            stamp, obj = self.sessions[key]
            if not isinstance(obj, Conversation):
                obj = Conversation(
                    *self.shared, self.fit, self.transport, self.permitted, self.stage
                )
                self.sessions[key] = (stamp, obj)
        return key, obj


class ChatHandler(Handler):
    def do_GET(self):
        if self.path == "/healthz" and self.origin():
            self.respond(
                200, {"status": "ready", "language": "real_m12", "backend": "isolated_nest_test"}
            )
        else:
            super().do_GET()


def make_server(transport, cases, stage, port=0):
    hub = ChatHub(transport, cases, stage)
    server = ThreadingHTTPServer(("127.0.0.1", port), ChatHandler)
    server.hub = hub
    return server


def conversation(server, texts, ident):
    """Exercise the same HTTP entry point and cookie conversation shown by the UI."""
    jar = CookieJar()
    client = build_opener(ProxyHandler({}), HTTPCookieProcessor(jar))
    evidence = []
    for text in texts:
        req = Request(
            f"http://127.0.0.1:{server.server_port}/chat",
            data=json.dumps({"message": text}).encode(),
            headers={"Content-Type": "application/json", "X-GlowUp-Chat": "1"},
        )
        # Pin the scenario on the host, never send case IDs to the planner.
        server.hub.stage = ident
        with client.open(req, timeout=185) as response:
            out = json.load(response)
        key = next(c.value for c in jar if c.name == f"glowup_chat_{server.server_port}")
        _, agent = server.hub.sessions[key]
        evidence.append({"text": text, **agent.last_details})
        if agent.last_details["reason"] in STOPS:
            break
        assert out == evidence[-1]["response"]
    return evidence


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["demo-smoke", "demo", "new"])
    parser.add_argument("--serve", type=int)
    parser.add_argument("--account-evidence", type=Path, default=ACCOUNT)
    args = parser.parse_args()
    if args.stage != "demo-smoke":
        verify_release()
    journal = Journal(CHECKPOINT)
    account, key = verified_account(args.account_evidence)
    from research.multi_business.m12.cases import TEST_CASES, assess

    cases = {k: v["messages"] for k, v in TEST_CASES.items()} if args.stage == "new" else DEMO
    if args.stage == "demo-smoke":
        cases = {"discovery": DEMO["discovery"], "after_sale": DEMO["after_sale"]}
    with make_server(
        Transport(journal, account, key), cases, args.stage, args.serve or 0
    ) as server:
        if args.serve:
            print(f"GlowUp M12 http://127.0.0.1:{server.server_port}", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
            return
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            for name, texts in cases.items():
                ident = f"{VERSION}/{args.stage}/{name}"
                snapshot = journal.snapshot()
                if ident in snapshot["cases"]:
                    continue
                if any(r["scenario"] == ident for r in snapshot["attempts"]):
                    raise Stop("interrupted_case_preserved")
                turns = conversation(server, texts, ident)
                verdict = assess(name, turns, new=args.stage == "new")
                journal.case(ident, {"phase": args.stage, "name": name, "turns": turns, **verdict})
                print(
                    json.dumps(
                        {
                            "id": ident,
                            "pass": verdict["passed"],
                            "codes": [t["reason"] for t in turns],
                            "http": sum(t["metrics"]["physical_backend_http"] for t in turns),
                        }
                    ),
                    flush=True,
                )
                if any(t["reason"] in STOPS for t in turns):
                    break
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
