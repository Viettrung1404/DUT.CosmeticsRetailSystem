"""M11 local demo uses the existing HTTP chat and isolated NestJS test transport."""

import argparse
import json
from dataclasses import asdict
from http.cookiejar import CookieJar
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from time import monotonic, perf_counter_ns
from urllib.request import HTTPCookieProcessor, Request, build_opener

from app.multi_business.tools import RunLedger
from research.multi_business.baselines.g import StepError
from research.multi_business.baselines.g_model import ModelFailure
from research.multi_business.baselines.g_plan import compile_plan
from research.multi_business.claims import Reply
from research.multi_business.m11.catalog import VolumeG, VolumeTools
from research.multi_business.m11.planner import CASES, DevelopmentPlanner, offline_gateway
from research.multi_business.m11.provider import (
    BUDGET,
    AdmissionError,
    Checkpoint,
    MeasuredGateway,
    account_settings,
)
from research.multi_business.m11.runner import ROOT, SCHEDULE, cell_id, checkpoint_pin
from scripts.multi_business.chat_server import Handler, Hub
from scripts.multi_business.chat_session import QUESTIONS, Chat, TurnPort, render

STAGES = ("discovery", "purchase", "after_sale")


class ContractChat:
    def __init__(self, adapter, labels, fit, db, mode, account, key):
        base = Chat.create(adapter, labels, fit, "g", True)
        self.tools = VolumeTools(adapter, base.tools.dialogue, physical=True)
        self.labels, self.fit = labels, fit
        self.db, self.mode, self.account, self.key = db, mode, account, key
        self.lock, self.turns, self.texts = Lock(), 0, []
        self.agent, self.plan, self.cached_at = None, None, 0.0

    def turn(self, message):
        start = perf_counter_ns()
        candidate = [*self.texts, message]
        matched = [
            (i, turns)
            for i, turns in enumerate(CASES["contract_demo"])
            if turns[: len(candidate)] == candidate
        ]
        if not matched:
            return {"status": "error", "answer": "Hãy dùng câu thử đã công bố cho demo M11."}, {}
        index, _ = matched[0]
        stage = STAGES[index]
        session = f"chat/{stage}/{len(candidate)}"
        saved = self.db.sessions()
        if saved.get(session):
            row = saved[session]
            self.texts, self.plan = candidate, row["plan"]
            return row["response"], {"reused": True}
        if session in saved:
            return {"status": "error", "answer": "Phiên thử bị gián đoạn, cần kiểm tra ledger."}, {}
        if self.mode == "real" and not all(saved.get(cell_id(*dims)) for dims in SCHEDULE):
            return {"status": "error", "answer": "Đợt pilot chưa có đủ 12 phiên đã lưu."}, {}
        try:
            self.db.start(session)
        except AdmissionError:
            return {"status": "error", "answer": "Phiên thử đang bận hoặc cần kiểm tra ledger."}, {}
        self.turns += 1
        self.tools.ledger = RunLedger(max_calls=48, max_attempts=80)
        prior = set(self.tools.observations)
        gateway = (
            MeasuredGateway(self.account, self.key, self.db, session, "demo")
            if self.mode == "real"
            else offline_gateway()
        )
        deadline = monotonic() + BUDGET["session_seconds"]
        planner = DevelopmentPlanner(gateway, self.tools.ledger, deadline, max_calls=1)
        if self.agent is None or monotonic() - self.cached_at > 30:
            self.agent = VolumeG(
                TurnPort(self.tools, self.fit), planner, self.labels, "customer-test", deadline
            )
            self.cached_at = monotonic()
        self.agent.deadline, self.agent.model, self.agent.retry_used = deadline, planner, False
        reply, reason = None, None
        result = {
            "status": "error",
            "answer": "Chưa hoàn tất lượt tra cứu thử. Xem checkpoint M11.",
        }
        try:
            p = planner.plan(
                {
                    "messages": candidate,
                    "host_labels": {k: list(v) for k, v in self.labels.items()},
                    "previous_plan": self.plan,
                    "observations": list(self.agent.observations.values()),
                    "failure": None,
                }
            )
            self.plan = p.model_dump(mode="json")
            if p.ask:
                result = {"status": "needs_input", "answer": QUESTIONS[p.ask]}
            else:
                self.agent.dependencies = {n["name"]: n["depends"] for n in compile_plan(p)}
                claims = self.agent.evaluate(p, refresh=False)
                answer = " ".join(render(c, p.model_dump(exclude_none=True)) for c in claims)
                reply = Reply.model_validate(
                    {"schema_version": "glowup-claims-v1", "claims": claims, "answer": answer}
                )
                result = {
                    "status": "complete"
                    if all(c["status"] == "known" for c in claims)
                    else "partial",
                    "answer": reply.answer,
                }
        except (ModelFailure, StepError) as exc:
            reason = exc.reason if isinstance(exc, StepError) else str(exc)
        except (KeyError, TypeError, ValueError) as exc:
            reason = type(exc).__name__
        meter = self.tools.ledger
        metrics = {
            "model_attempts_admitted": meter.model_calls,
            "physical_backend_http": meter.physical_http,
            "adapter_attempts": meter.adapter_attempts,
            "logical_calls": meter.logical_calls,
            "latency_ms": (perf_counter_ns() - start) / 1e6,
        }
        row = {
            "stage": stage,
            "mode": self.mode,
            "backend": "isolated_nest_test",
            "messages": candidate,
            "plan": self.plan,
            "terminal_reason": reason,
            "metrics": metrics,
            "response": result,
            "reply": reply.model_dump(mode="json") if reply else None,
            "observations": [
                asdict(v) for k, v in self.tools.observations.items() if k not in prior
            ],
            "model_events": gateway.events,
            "contexts": planner.contexts,
        }
        minute_gate = {"account_minute_budget", "provider_minute_budget", "provider_retry_after"}
        if reason in minute_gate and not any(e.get("dispatched", False) for e in gateway.events):
            self.db.cancel_unstarted(session)
        else:
            self.db.complete(session, row)
            self.texts = candidate
        return result, metrics


class ContractHub(Hub):
    def __init__(self, mode, db, account, key):
        super().__init__(mode, True)
        self.db, self.account, self.key = db, account, key

    def session(self, key):
        session_key, _ = super().session(key)
        if session_key is None:
            return None, None
        with self.lock:
            stamp, session = self.sessions[session_key]
            if not isinstance(session, ContractChat):
                session = ContractChat(
                    *self.shared, self.fit, self.db, self.mode, self.account, self.key
                )
                self.sessions[session_key] = stamp, session
        return session_key, session


class ChatHandler(Handler):
    def do_GET(self):
        if self.path == "/healthz" and self.origin():
            self.respond(
                200,
                {
                    "status": "ready",
                    "language": self.server.hub.mode,
                    "backend": "isolated_nest_test",
                },
            )
        else:
            super().do_GET()


def make_contract_server(mode, db, account=None, key=None, port=0):
    hub = ContractHub(mode, db, account, key)
    server = ThreadingHTTPServer(("127.0.0.1", port), ChatHandler)
    server.hub = hub
    return server


def check_demo(server):
    url = f"http://127.0.0.1:{server.server_port}/chat"
    results = []
    for turns in CASES["contract_demo"]:
        # New test conversation with its own cookie jar.
        client = build_opener(HTTPCookieProcessor(CookieJar()))
        for text in turns:
            data = json.dumps({"message": text}).encode()
            request = Request(
                url, data=data, headers={"Content-Type": "application/json", "X-GlowUp-Chat": "1"}
            )
            with client.open(request, timeout=35) as response:
                row = json.load(response)
            results.append(row["status"])
            if row["status"] == "error":
                return results
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("mock", "real"), required=True)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--account-evidence", type=Path)
    parser.add_argument("--serve", type=int, metavar="PORT")
    args = parser.parse_args()
    try:
        account, key = (
            account_settings(args.account_evidence, ROOT / "ai-service/.env")
            if args.mode == "real"
            else (None, None)
        )
        db = Checkpoint(args.checkpoint, checkpoint_pin(args.mode), args.mode)
        if args.mode == "real" and not all(db.sessions().get(cell_id(*dims)) for dims in SCHEDULE):
            raise AdmissionError("pilot_incomplete")
        with make_contract_server(args.mode, db, account, key, args.serve or 0) as server:
            if args.serve:
                print(f"GlowUp M11 http://127.0.0.1:{server.server_port}/", flush=True)
                try:
                    server.serve_forever()
                except KeyboardInterrupt:
                    pass
            else:
                worker = Thread(target=server.serve_forever, daemon=True)
                worker.start()
                try:
                    statuses = check_demo(server)
                    print(json.dumps({"mode": args.mode, "statuses": statuses}))
                finally:
                    server.shutdown()
                    worker.join()
                if statuses != ["complete", "complete", "complete", "needs_input", "complete"]:
                    raise SystemExit(2)
    except AdmissionError as exc:
        parser.exit(2, f"{exc}\n")


if __name__ == "__main__":
    main()
