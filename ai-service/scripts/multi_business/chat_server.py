"""Loopback chat for the read-only GlowUp test fixture. No external model calls."""

import argparse
import json
import subprocess
from datetime import UTC, datetime, timedelta
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from secrets import token_urlsafe
from threading import Lock
from time import monotonic

from app.backend_contracts import BackendAdapter, Principal
from app.backend_test_transport import LoopbackTestTransport, TestAuthorization
from research.multi_business.pilot.session import FIXTURES, load
from research.multi_business.pilot.world import World, uid
from scripts.multi_business.chat_session import MAX_TURNS, Chat

ROOT = Path(__file__).resolve().parents[3]
BACKEND = ROOT / "backend/test/live-contract"
PAGE = Path(__file__).with_name("chat.html")
MAX_BODY = 4096
SESSION_SECONDS = 900
MAX_SESSIONS = 24


def contract_command(*args):
    return subprocess.check_output(
        ["node", str(BACKEND / "run.cjs"), *args],
        cwd=ROOT,
        text=True,
        stderr=subprocess.DEVNULL,
        timeout=30,
    ).strip()


def contract_identity():
    health = contract_command("health")
    identity = next((json.loads(line) for line in health.splitlines() if line.startswith("{")), {})
    expected = {
        "project": "glowup-live-contract",
        "db": "glowup_readiness_test",
        "role": "glowup_test",
        "schema": "readiness_ai_contract_v1",
        "endpoint": "127.0.0.1:55434",
        "dockerAndTcpIdentityMatch": True,
    }
    if any(identity.get(key) != value for key, value in expected.items()):
        raise ValueError("No verified isolated contract database")
    return identity


def contract_adapter():
    contract_identity()
    fixtures = json.loads(
        subprocess.check_output(
            ["node", "-p", "JSON.stringify(require('./backend/test/live-contract/fixtures.cjs'))"],
            cwd=ROOT,
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=15,
        )
    )
    # Token stdout is captured privately and never serialized to logs or browser.
    principal = Principal(kind="customer", bearer=contract_command("token", "a"))
    wire = LoopbackTestTransport(
        TestAuthorization(
            origin="http://127.0.0.1:3101",
            approval_reference="GlowUp M09 isolated test integration",
            expires_at=datetime.now(UTC) + timedelta(minutes=15),
        )
    )
    labels = {
        "stores": {"A": fixtures["stores"]["east"]["id"], "B": fixtures["stores"]["west"]["id"]},
        "orders": {"CONTRACT-ORDER-A": fixtures["orders"]["a"]["id"]},
    }
    return BackendAdapter(wire, principal, timeout=2), labels


def snapshot_adapter():
    _, fixture = load()
    labels = {
        "stores": {label: uid(value) for label, value in fixture["stores"].items()},
        "orders": {label: uid(value["id"]) for label, value in fixture["orders"].items()},
    }
    return BackendAdapter(
        World(fixture), Principal(kind="customer", bearer="fixture.synthetic")
    ), labels


class Hub:
    def __init__(self, mode, physical):
        self.mode, self.physical = mode, physical
        self.fit = json.loads((FIXTURES / "h_fit.json").read_text("utf8"))
        self.sessions = {}
        self.lock = Lock()
        self.shared = contract_adapter() if physical else None

    def session(self, key):
        with self.lock:
            now = monotonic()
            self.sessions = {k: v for k, v in self.sessions.items() if now - v[0] < SESSION_SECONDS}
            if key:
                existing = self.sessions.get(key)
                if existing:
                    return key, existing[1]
                return None, None
            if len(self.sessions) >= MAX_SESSIONS:
                return None, None
            key = token_urlsafe(24)
            adapter, labels = self.shared or snapshot_adapter()
            chat = Chat.create(adapter, labels, self.fit, self.mode, self.physical)
            self.sessions[key] = now, chat
            return key, chat


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(7)

    def log_message(self, *_):
        pass

    @property
    def cookie_name(self):
        return f"glowup_chat_{self.server.server_port}"

    def respond(self, status, data, *, page=False, cookie=None):
        payload = data if page else json.dumps(data, ensure_ascii=False).encode()
        try:
            self.send_response(status)
            self.send_header(
                "Content-Type",
                "text/html; charset=utf-8" if page else "application/json; charset=utf-8",
            )
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
            )
            if cookie is not None:
                expiry = "; Max-Age=0" if not cookie else ""
                self.send_header(
                    "Set-Cookie",
                    f"{self.cookie_name}={cookie}; Path=/; HttpOnly; SameSite=Strict{expiry}",
                )
            self.end_headers()
            self.wfile.write(payload)
        except OSError, TimeoutError:
            pass

    def origin(self):
        port = self.server.server_port
        host = self.headers.get("Host", "")
        if host not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
            return None
        return "http://" + host

    def do_GET(self):
        if not self.origin():
            self.respond(403, {"status": "error", "answer": "Yêu cầu không hợp lệ."})
        elif self.path == "/":
            self.respond(200, PAGE.read_bytes(), page=True)
        elif self.path == "/healthz":
            self.respond(
                200,
                {
                    "status": "ready",
                    "backend": "nest_test" if self.server.hub.physical else "snapshot",
                    "language": "mock" if self.server.hub.mode == "g" else "local_rules",
                },
            )
        else:
            self.respond(404, {"status": "error", "answer": "Không tìm thấy."})

    def do_POST(self):
        if self.path != "/chat":
            self.respond(404, {"status": "error", "answer": "Không tìm thấy."})
            return
        origin = self.origin()
        if (
            not origin
            or self.headers.get("Origin", origin) != origin
            or self.headers.get("X-GlowUp-Chat") != "1"
        ):
            self.respond(403, {"status": "error", "answer": "Yêu cầu không hợp lệ."})
            return
        try:
            count = int(self.headers.get("Content-Length", "0"))
            if not 0 < count <= MAX_BODY or self.headers.get_content_type() != "application/json":
                raise ValueError
            data = json.loads(self.rfile.read(count))
            if (
                set(data) != {"message"}
                or not isinstance(data["message"], str)
                or not 0 < len(data["message"].strip()) <= 500
            ):
                raise ValueError
            cookies = SimpleCookie(self.headers.get("Cookie", ""))
        except ValueError, TypeError, TimeoutError, CookieError:
            self.respond(400, {"status": "error", "answer": "Tin nhắn không hợp lệ hoặc quá dài."})
            return
        cookie = cookies.get(self.cookie_name)
        key, chat = self.server.hub.session(cookie.value if cookie else None)
        if chat is None:
            self.respond(
                409,
                {"status": "error", "answer": "Phiên đã hết hạn hoặc máy bận. Hãy gửi lại."},
                cookie="" if cookie else None,
            )
            return
        if not chat.lock.acquire(blocking=False):
            self.respond(409, {"status": "error", "answer": "Đang xử lý tin nhắn trước."})
            return
        try:
            result, metrics = chat.turn(data["message"].strip())
        finally:
            chat.lock.release()
        print(json.dumps({"event": "chat_turn", **metrics}, ensure_ascii=True), flush=True)
        self.respond(200, result, cookie=key if chat.turns < MAX_TURNS else "")


def make_server(port, *, mode="g", physical=False):
    hub = Hub(mode, physical)
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.hub = hub
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--mode", choices=("g", "baseline"), default="g")
    parser.add_argument("--backend", choices=("snapshot", "contract"), default="snapshot")
    args = parser.parse_args()
    try:
        server = make_server(args.port, mode=args.mode, physical=args.backend == "contract")
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        parser.exit(
            2,
            f"Chat startup failed ({type(exc).__name__}); verify local port and isolated backend readiness.\n",
        )
    with server:
        print(f"GlowUp chat on http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
