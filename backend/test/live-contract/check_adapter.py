"""Exercise the existing Phase 3D adapter against the isolated API and loopback faults."""

import json
import subprocess
import sys
import time
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUTPUT = ROOT / ".tmp" / "backend-live-contract"
sys.path.insert(0, str(ROOT / "ai-service"))

from app.backend_contracts import BackendAdapter, ContractError, Line, Principal, Selection
from app.backend_test_transport import LoopbackTestTransport, TestAuthorization


def node(*args):
    return subprocess.check_output(["node", *map(str, args)], cwd=ROOT, text=True).strip()


def transport(origin):
    return LoopbackTestTransport(TestAuthorization(
        origin=origin,
        approval_reference="Owner-authorized GlowUp local contract validation",
        expires_at=datetime.now(UTC) + timedelta(minutes=10),
    ))


def expect_error(call, code, status=None, retry_after=None):
    try:
        call()
    except ContractError as error:
        assert (error.code, error.status, error.retry_after) == (code, status, retry_after)
    else:
        raise AssertionError("Expected ContractError")


def run():
    fixtures = json.loads(node("-p", "JSON.stringify(require('./backend/test/live-contract/fixtures.cjs'))"))
    origin = "http://127.0.0.1:3101"
    bearer_a = node(HERE / "run.cjs", "token", "a")
    bearer_b = node(HERE / "run.cjs", "token", "b")
    results = []
    requests = []
    case = ""

    def timed(wire, kind):
        def send(method, path, **kwargs):
            start = time.perf_counter_ns()
            status = None
            outcome = None
            try:
                response = wire(method, path, **kwargs)
                status = response.status
                return response
            except (OSError, TimeoutError) as error:
                outcome = type(error).__name__
                raise
            finally:
                requests.append({
                    "case": case, "kind": kind, "method": method, "path": path, "status": status,
                    "error": outcome, "elapsedMs": round((time.perf_counter_ns() - start) / 1e6, 2),
                })
        return send

    live = timed(transport(origin), "nest")
    guest = BackendAdapter(live, Principal(kind="guest"))

    def customer(bearer, order):
        return BackendAdapter(live, Principal(kind="customer", bearer=bearer, selected_order=order))

    orders = fixtures["orders"]
    a = customer(bearer_a, orders["a"]["id"])
    b = customer(bearer_b, orders["b"]["id"])
    products = fixtures["products"]
    variants = fixtures["variants"]
    stores = fixtures["stores"]
    coupons = fixtures["coupons"]
    selection = Selection(
        store_id=stores["east"]["id"],
        items=(Line(variant_id=variants["exact"]["id"], quantity=1),),
    )
    private = selection.model_copy(update={"coupon": coupons["privateA"]["code"]})

    def check(name, fn):
        nonlocal case
        case = name
        first = len(requests)
        try:
            assert fn(), "Unexpected adapter projection"
            result = {"passed": True}
        except (AssertionError, ContractError) as error:
            result = {"passed": False, "reason": str(error)}
            if isinstance(error, ContractError):
                result["httpStatus"] = error.status
        results.append({"case": name, **result, "httpAttempts": len(requests) - first})

    check("search", lambda: {str(hit.product_id) for hit in guest.search(fixtures["query"])}
          == {product["id"] for name, product in products.items() if name != "inactive"})
    for name in ("full", "partial", "missing"):
        product = products[name]
        check(f"detail {name}", lambda: guest.detail(product["id"], product["slug"]).ingredient_coverage
              == "partial_or_unknown")
    check("directory", lambda: {str(row.store_id) for row in guest.stores()}
          == {stores["east"]["id"], stores["west"]["id"]})
    for name in ("exact", "zero", "warehouseOnly"):
        variant = variants[name]
        expected = variant["stock"].get("east", 0)
        check(f"inventory {name}", lambda: guest.availability(
            products[variant["product"]]["id"], variant["id"], stores["east"]["id"],
        ).available == expected)
    check("warehouse rejected in directory", lambda: expect_error(
        lambda: guest.store(stores["warehouse"]["id"]), "not_found", 404,
    ) is None)
    check("preview", lambda: a.preview(selection).amount == fixtures["budget"])
    check("preview A private coupon", lambda: a.preview(private).amount == 80000)
    check("guest preview local refusal", lambda: expect_error(
        lambda: guest.preview(selection), "guest_store_preview_unsupported", 401,
    ) is None)
    check("coupon A", lambda: a.coupon(private).valid is True)
    check("coupon B", lambda: b.coupon(private).valid is False)
    check("tracking A", lambda: a.tracking().status == "DELIVERED")
    check("tracking B", lambda: b.tracking().status == "SHIPPING")
    check("return A", lambda: a.return_eligibility().eligible is True)
    check("return B", lambda: b.return_eligibility().eligible is False)

    class Fault(BaseHTTPRequestHandler):
        response = 429

        def do_GET(self):
            if self.response == 0:
                time.sleep(0.4)
                return
            self.send_response(self.response)
            if self.response == 429:
                self.send_header("Retry-After", "3")
            self.end_headers()

        def log_message(self, *_):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Fault) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            fault = BackendAdapter(timed(transport(f"http://127.0.0.1:{server.server_port}"), "fault-server"),
                                   Principal(kind="guest"), timeout=0.2)
            for response, code, status, retry in [(429, "rate_limited", 429, "3"),
                                                  (503, "upstream_error", 503, None),
                                                  (0, "timeout", None, None)]:
                Fault.response = response
                check(f"controlled {code}", lambda: expect_error(fault.stores, code, status, retry) is None)
        finally:
            server.shutdown()
            worker.join()
    report = {
        "capturedAt": datetime.now(UTC).isoformat(),
        "fixture": fixtures["version"],
        "liveHttpAttempts": sum(row["kind"] == "nest" for row in requests),
        "faultHttpAttempts": sum(row["kind"] == "fault-server" for row in requests),
        "passed": sum(result["passed"] for result in results),
        "failed": sum(not result["passed"] for result in results),
        "results": results,
        "requests": requests,
    }
    (OUTPUT / "adapter-evidence.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: report[key] for key in ("liveHttpAttempts", "faultHttpAttempts", "passed", "failed")}))
    for result in results:
        if not result["passed"]:
            print(json.dumps(result))
    return bool(report["failed"])


if __name__ == "__main__":
    sys.exit(run())
