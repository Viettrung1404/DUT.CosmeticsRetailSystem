"""Acceptance checks for the local chat and its test-only backend option."""

import argparse
import json
from contextlib import contextmanager, redirect_stdout
from http.cookiejar import CookieJar
from io import StringIO
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

from app.backend_contracts import BackendAdapter, Principal
from scripts.multi_business.chat_server import contract_identity, make_server
from scripts.multi_business.chat_session import Chat


@contextmanager
def server_for(*, physical=False, mode="g"):
    with make_server(0, physical=physical, mode=mode) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join(timeout=2)


class Client:
    def __init__(self, server):
        self.base = f"http://127.0.0.1:{server.server_port}"
        self.jar = CookieJar()
        self.client = build_opener(HTTPCookieProcessor(self.jar))

    def send(self, text, headers=None):
        options = {"Content-Type": "application/json", "X-GlowUp-Chat": "1", **(headers or {})}
        data = json.dumps({"message": text}).encode()
        with self.client.open(
            Request(self.base + "/chat", data=data, headers=options), timeout=30
        ) as response:
            reply = json.load(response)
        assert set(reply) == {"status", "answer"}
        return reply

    def session(self, server):
        key = next(c.value for c in self.jar if c.name == f"glowup_chat_{server.server_port}")
        return server.hub.sessions[key][1]


def check(physical):
    report = {"backend": "nest_test" if physical else "snapshot", "language": "mock"}
    if physical:
        report["identity_verified"] = contract_identity()["dockerAndTcpIdentityMatch"]
    log = StringIO()
    with redirect_stdout(log), server_for(physical=physical) as server:
        with Client(server).client.open(
            f"http://127.0.0.1:{server.server_port}/", timeout=3
        ) as home:
            assert "Trợ lý GlowUp" in home.read().decode()
        client = Client(server)
        try:
            client.send("Xin chào", headers={"Origin": "https://example.invalid"})
        except HTTPError as exc:
            assert exc.code == 403
        else:
            raise AssertionError("foreign browser origin accepted")
        product = "Contract Serum Full" if physical else "kem dưỡng"
        counts = (10, 5) if physical else (8, 6)
        a = client.send(f"Tồn {product} 30 ml tại cửa hàng A?")
        b = client.send("Đổi sang 50 ml.")
        chat = client.session(server)
        stock = [o for o in chat.tools.observations.values() if o.tool == "availability"]
        detail = [
            o
            for o in chat.tools.observations.values()
            if o.tool == "detail" and o.data.get("variants")
        ]
        requests = [json.loads(o.requested_json) for o in stock]
        assert len(stock) == 2 and len(detail) == 1
        assert [o.data["available"] for o in stock] == list(counts)
        assert requests[0]["variant_id"] != requests[1]["variant_id"]
        assert (
            requests[0]["product_id"] == requests[1]["product_id"] == detail[0].data["product_id"]
        )
        assert all(
            o.data["store_id"] == r["store_id"] for o, r in zip(stock, requests, strict=True)
        )
        assert a["status"] == b["status"] == "complete"
        report["changed_variant"] = {
            "counts": list(counts),
            "same_product": True,
            "different_variant": True,
            "detail_reads": 1,
        }
        coupon = "CONTRACT-PUBLIC" if physical else "DEMO15"
        amount = 90000 if physical else 320000
        initial = 80000 if physical else 300000
        raised = 120000 if physical else 500000
        purchase = client.send(
            f"Tính tiền hàng một chai {product} 30 ml ở A với mã {coupon}, kiểm tra mã, ngân sách {initial} đồng."
        )
        higher = client.send(f"Nâng ngân sách lên {raised} đồng. Giữ nguyên giỏ.")
        quotes = [
            o for o in chat.tools.observations.values() if o.tool == "preview" and o.status == "ok"
        ]
        c = [o for o in chat.tools.observations.values() if o.tool == "coupon" and o.status == "ok"]
        assert purchase["status"] == higher["status"] == "complete"
        assert "Vượt ngân sách" in purchase["answer"] and "Trong ngân sách" in higher["answer"]
        assert (
            quotes[-1].data["amount"] == amount
            and quotes[-1].source_revision
            and c[-1].data["valid"]
        )
        assert quotes[-1].data["items"][0]["variant_id"] == requests[0]["variant_id"]
        assert len(quotes) == 1
        report["same_selection"] = {
            "merchandise_total_vnd": amount,
            "coupon_accepted": True,
            "quote_reads": 1,
        }
        label = "CONTRACT-ORDER-A" if physical else "hôm qua"
        clarify = client.send(
            f"Đơn {label} ở trạng thái nào và dòng {product} có đủ điều kiện trả không?"
        )
        answered = client.send("30 ml")
        after = next(o for o in chat.tools.observations.values() if o.tool == "eligibility")
        tracking = next(o for o in chat.tools.observations.values() if o.tool == "tracking")
        assert clarify["status"] == "needs_input" and answered["status"] == "complete"
        line = next(i for i in after.data["items"] if i["variant_id"] == requests[0]["variant_id"])
        assert line["order_item_id"] and tracking.data["order_id"] == after.data["order_id"]
        report["authorized_order"] = {
            "clarification": True,
            "order_match": True,
            "line_match": True,
            "eligible": line["eligible"],
        }
        if physical:
            before = set(chat.tools.observations)
            refused = client.send(
                f"Đơn CONTRACT-ORDER-B ở trạng thái nào và dòng {product} 30 ml đủ điều kiện trả không?"
            )
            assert refused["status"] == "needs_input"
            assert all(
                o.tool not in {"tracking", "eligibility"}
                for k, o in chat.tools.observations.items()
                if k not in before
            )
            report["unauthorized_order_never_dispatched"] = True
        else:
            newer = client.send("Vẫn đơn đó, kiểm dòng 50 ml.")
            assert newer["status"] == "complete"
            assert sum(o.tool == "eligibility" for o in chat.tools.observations.values()) == 1
            report["same_order_line_change_reused"] = True
        fresh = Client(server)
        missing = fresh.send(
            "Tồn Contract Serum Partial 30 ml tại cửa hàng A?"
            if physical
            else "Tồn kem dưỡng 30 ml tại cửa hàng B?"
        )
        assert missing["status"] == "partial" and "Chưa xác nhận" in missing["answer"]
        unread = fresh.send("Đặt mua giúp tôi.")
        assert unread["status"] == "error"
        report["unknown_vs_zero_preserved"] = True
    events = [json.loads(line) for line in log.getvalue().splitlines()]
    assert len(events) >= 7 and all(e["event"] == "chat_turn" for e in events)
    assert all(
        not ({"authorization", "message", "answer", "order_id", "cookie"} & set(e)) for e in events
    )
    report["operational_metrics"] = events
    report["physical_http"] = sum(e["physical_http"] for e in events)
    assert bool(report["physical_http"]) == physical
    return report


def local_errors():
    def timeout(*args, **kwargs):
        raise TimeoutError

    adapter = BackendAdapter(timeout, Principal(kind="guest"), timeout=0.1)
    chat = Chat.create(adapter, {"stores": {}, "orders": {}}, {}, "g", False)
    reply, metrics = chat.turn("Tồn kem dưỡng 30 ml tại cửa hàng A?")
    assert reply["status"] == "error" and metrics["tool_failures"] == 1
    assert next(iter(chat.tools.observations.values())).reason == "timeout"
    with redirect_stdout(StringIO()), server_for(mode="baseline") as server:
        client = Client(server)
        assert client.send("Tồn kem dưỡng 30 ml tại cửa hàng A?")["status"] == "complete"
        assert client.session(server).tools.ledger.model_calls == 0
        server.hub.sessions.clear()
        try:
            client.send("Đổi sang 50 ml.")
        except HTTPError as exc:
            assert exc.code == 409
        else:
            raise AssertionError("expired session reused")
        assert client.send("Tồn kem dưỡng 50 ml tại cửa hàng A?")["status"] == "complete"
    return {
        "fixture_timeout_mapped": True,
        "baseline_rollback_without_model": True,
        "expired_cookie_recovery": True,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contract", action="store_true")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("choose a new output to preserve previous evidence")
    result = {"fixture": check(False), "controls": local_errors()}
    if args.contract:
        result["nest_test"] = check(True)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", encoding="utf8") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(json.dumps({k: v.get("physical_http", 0) for k, v in result.items()}))


if __name__ == "__main__":
    main()
