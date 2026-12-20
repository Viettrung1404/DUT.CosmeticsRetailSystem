"""Run the AI adapter against the owner-approved local NestJS contract harness."""

import argparse
import json
import subprocess
from datetime import UTC, datetime, timedelta
from math import ceil
from pathlib import Path
from statistics import median
from time import perf_counter_ns

from app.backend_contracts import BackendAdapter, ContractError, Line, Principal, Selection
from app.backend_test_transport import LoopbackTestTransport, TestAuthorization
from app.execution_contract import COST_MODEL
from research.phase3e import write_json
from research.phase3f import OUT
from research.runner import ROOT

REPO = ROOT.parent
HARNESS = "backend/test/live-contract/run.cjs"
ORIGIN = "http://127.0.0.1:3101"


def node(args):
    result = subprocess.run(
        ["node", *args],
        cwd=REPO,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=45,
        check=False,
    )
    if result.returncode:
        raise RuntimeError(
            "The local contract harness command failed. Run its documented diagnostic."
        )
    return result.stdout.strip()


def isolation():
    # Read-only seed and cluster verification before making any HTTP call to NestJS.
    stdout = node(
        [
            "-e",
            """const e=require('./backend/test/live-contract/environment.cjs');
const s=require('./backend/test/live-contract/seed.cjs');
e.withDatabase(async (db, identity)=> {
  await s.requireSeed(db);
  const [target]=await db.$queryRawUnsafe("SELECT current_schema()::text AS schema");
  if (target.schema!==identity.schema) throw Error('wrong schema');
  console.log(JSON.stringify(identity));
}).catch(()=>process.exit(1));""",
        ]
    )
    identity = json.loads(stdout.splitlines()[-1])
    expected = {
        "project": "glowup-live-contract",
        "db": "glowup_readiness_test",
        "role": "glowup_test",
        "schema": "readiness_ai_contract_v1",
        "endpoint": "127.0.0.1:55434",
        "dockerAndTcpIdentityMatch": True,
        "volume": "glowup-live-contract_contract_postgres",
    }
    if any(identity.get(k) != v for k, v in expected.items()) or not identity.get(
        "clusterFingerprint"
    ):
        raise RuntimeError("Isolated database identity did not match")
    server = REPO / ".tmp/backend-live-contract/server-isolation.json"
    available = json.loads(server.read_bytes())
    if available["scheduledJobs"] != 0 or available["nodeTcpEgress"] != "denied":
        raise RuntimeError("Unexpected isolated backend settings")
    return identity, available


def business_counts():
    return json.loads(
        node(
            [
                "-e",
                """const e=require('./backend/test/live-contract/environment.cjs');
e.withDatabase(async db=>{
  const rows=await db.$queryRawUnsafe(
    'SELECT (SELECT count(*)::int FROM orders) AS orders, ' +
    '(SELECT count(*)::int FROM inventory_reservations) AS reservations, ' +
    '(SELECT count(*)::int FROM coupon_usage) AS coupon_usages, ' +
    '(SELECT count(*)::int FROM payments) AS payments, ' +
    '(SELECT count(*)::int FROM outbox_events) AS outbox');
  console.log(JSON.stringify(rows[0]));
}).catch(()=>process.exit(1));""",
            ]
        ).splitlines()[-1]
    )


def run(output):
    cluster, server = isolation()
    node([HARNESS, "health"])
    before = business_counts()
    fixtures = json.loads(
        node(
            [
                "-e",
                "console.log(JSON.stringify(require('./backend/test/live-contract/fixtures.cjs')))",
            ]
        )
    )
    # The documented auth command creates a session only for fixture customer A.
    token = node([HARNESS, "token", "a"])
    rows = []
    requests = []
    transport = LoopbackTestTransport(
        TestAuthorization(
            origin=ORIGIN,
            approval_reference="Project owner authorized the prepared 3F test environment",
            expires_at=datetime.now(UTC) + timedelta(minutes=10),
        )
    )

    def measured(method, path, **options):
        started = perf_counter_ns()
        error = None
        status = None
        try:
            reply = transport(method, path, **options)
            status = reply.status
            return reply
        except OSError as exc:
            error = type(exc).__name__
            raise
        finally:
            requests.append(
                {
                    "method": method,
                    "path": path,
                    "status": status,
                    "error": error,
                    "ms": (perf_counter_ns() - started) / 1e6,
                }
            )

    def execute(name, fn, expected_code=None, simulated=None, check=None):
        before = len(requests)
        result = None
        failure = None
        observed = None
        started = perf_counter_ns()
        try:
            values = fn()
            result = (
                [v.model_dump(mode="json") for v in values]
                if isinstance(values, tuple)
                else values.model_dump(mode="json")
            )
        except ContractError as exc:
            observed = exc.status
            failure = exc.code
        seconds = (perf_counter_ns() - started) / 1e6
        count = len(requests) - before
        ok = (
            (failure is None and (check is None or check(result)))
            if expected_code is None
            else (failure is not None and observed == expected_code)
        )
        rows.append(
            {
                "case": name,
                "pass": ok,
                "result": result,
                "error": failure,
                "status": observed,
                "simulated_adapter_estimate": simulated,
                "physical_adapter_attempts": count,
                "elapsed_ms": seconds,
                "requests": requests[before:],
            }
        )

    guest = BackendAdapter(measured, Principal(kind="guest"))
    customer = BackendAdapter(
        measured,
        Principal(kind="customer", bearer=token, selected_order=fixtures["orders"]["a"]["id"]),
    )
    wrong = BackendAdapter(
        measured,
        Principal(kind="customer", bearer=token, selected_order=fixtures["orders"]["b"]["id"]),
    )
    invalid = BackendAdapter(
        measured,
        Principal(
            kind="customer",
            bearer="invalid.synthetic.token",
            selected_order=fixtures["orders"]["a"]["id"],
        ),
    )
    full = fixtures["products"]["full"]
    partial = fixtures["products"]["partial"]
    missing = fixtures["products"]["missing"]
    east = fixtures["stores"]["east"]["id"]
    west = fixtures["stores"]["west"]["id"]
    warehouse = fixtures["stores"]["warehouse"]["id"]
    variant = fixtures["variants"]["above"]["id"]  # stable price; not the harness drift target
    selection = Selection(store_id=east, items=(Line(variant_id=variant, quantity=1),))
    execute(
        "search",
        lambda: guest.search(fixtures["query"]),
        simulated=1,
        check=lambda rows: any(r["product_id"] == full["id"] for r in rows),
    )
    execute(
        "full_manifest_evidence_detail",
        lambda: guest.detail(full["id"], full["slug"]),
        simulated=1,
        check=lambda r: (
            r["ingredient_coverage"] == "partial_or_unknown" and bool(r["listed_ingredients"])
        ),
    )
    execute(
        "partial_detail",
        lambda: guest.detail(partial["id"], partial["slug"]),
        simulated=1,
        check=lambda r: r["ingredient_coverage"] == "partial_or_unknown",
    )
    execute(
        "store_directory",
        guest.stores,
        simulated=1,
        check=lambda r: {x["store_id"] for x in r} == {east, west},
    )
    execute("warehouse_directory", lambda: guest.store(warehouse), expected_code=404, simulated=1)
    execute(
        "stock_at_store",
        lambda: guest.availability(full["id"], variant, east),
        simulated=2,
        check=lambda r: r["available"] == fixtures["variants"]["above"]["stock"]["east"],
    )
    execute(
        "stock_explicit_zero",
        lambda: guest.availability(partial["id"], fixtures["variants"]["zero"]["id"], east),
        simulated=2,
        check=lambda r: r["available"] == 0,
    )
    execute(
        "stock_missing_row",
        lambda: guest.availability(
            missing["id"], fixtures["variants"]["warehouseOnly"]["id"], east
        ),
        simulated=2,
        check=lambda r: r["available"] == 0,
    )
    execute(
        "wrong_product_variant_pair",
        lambda: guest.availability(partial["id"], variant, east),
        expected_code=404,
        simulated=2,
    )
    execute("guest_store_preview", lambda: guest.preview(selection), expected_code=401, simulated=0)
    execute(
        "preview",
        lambda: customer.preview(selection),
        simulated=2,
        check=lambda r: (
            r["amount"] == fixtures["variants"]["above"]["price"] and r["points_used"] == 0
        ),
    )
    execute(
        "preview_distinct_store",
        lambda: customer.preview(Selection(store_id=west, items=selection.items)),
        simulated=2,
        check=lambda r: r["store_id"] == west,
    )
    execute(
        "preview_warehouse_blocked",
        lambda: customer.preview(Selection(store_id=warehouse, items=selection.items)),
        expected_code=404,
        simulated=1,
    )
    execute(
        "preview_coupon",
        lambda: customer.preview(
            Selection(
                store_id=east, items=selection.items, coupon=fixtures["coupons"]["public"]["code"]
            )
        ),
        simulated=2,
        check=lambda r: (
            r["amount"]
            == fixtures["variants"]["above"]["price"] - fixtures["coupons"]["public"]["discount"]
        ),
    )
    execute(
        "coupon_eligible",
        lambda: customer.coupon(
            Selection(
                store_id=east, items=selection.items, coupon=fixtures["coupons"]["public"]["code"]
            )
        ),
        simulated=1,
        check=lambda r: r["valid"],
    )
    execute(
        "coupon_expired",
        lambda: customer.coupon(
            Selection(
                store_id=east, items=selection.items, coupon=fixtures["coupons"]["expired"]["code"]
            )
        ),
        simulated=1,
        check=lambda r: not r["valid"],
    )
    execute(
        "tracking_owned",
        customer.tracking,
        simulated=1,
        check=lambda r: r["status"] == fixtures["orders"]["a"]["status"],
    )
    execute(
        "return_eligibility_owned",
        customer.return_eligibility,
        simulated=1,
        check=lambda r: r["order_id"] == fixtures["orders"]["a"]["id"],
    )
    execute("tracking_wrong_owner", wrong.tracking, expected_code=404, simulated=1)
    execute("return_wrong_owner", wrong.return_eligibility, expected_code=403, simulated=1)
    execute("tracking_invalid_token", invalid.tracking, expected_code=401, simulated=1)
    after = business_counts()
    times = sorted(r["ms"] for r in requests)
    write_json(
        output,
        {
            "mode": "isolated-live-nestjs",
            "fixture": fixtures["version"],
            "origin": ORIGIN,
            "cluster": cluster,
            "server": server,
            "cost_model": COST_MODEL,
            "cases": rows,
            "physical_adapter_attempts": len(requests),
            "successful_and_failed_http_p50_ms": median(times),
            "successful_and_failed_http_p95_ms": times[ceil(0.95 * len(times)) - 1],
            "business_counts_before": before,
            "business_counts_after": after,
            "auth_and_health_excluded": True,
            "nested_backend_external": None,
            "passed": sum(r["pass"] for r in rows),
            "total": len(rows),
        },
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=OUT / "live-contract.json")
    args = parser.parse_args()
    run(args.output)


if __name__ == "__main__":
    main()
