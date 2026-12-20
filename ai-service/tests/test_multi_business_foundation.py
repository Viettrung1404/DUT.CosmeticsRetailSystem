"""Source-shaped HTTP replay, with two stores, variants and customer orders."""

import json
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from uuid import UUID

import pytest

from app.backend_contracts import BackendAdapter, HttpReply, Line, Principal, Selection
from app.models import HardConstraint, Parsed, SoftConstraint
from app.multi_business.state import Binding, Dialogue
from app.multi_business.tools import BusinessTools, RunLedger
from app.multi_business.workflows import Workflow

SERVICE = Path(__file__).resolve().parents[1]
WIRE = json.loads((SERVICE / "tests/fixtures/backend_contracts.json").read_text())
P, V, A, O = [UUID(WIRE["ids"][key]) for key in ("product", "variant", "store", "order")]
V2, B, O2, L2 = [UUID(int=i) for i in (20, 21, 22, 23)]
L = UUID(WIRE["eligibility"]["items"][0]["orderItemId"])
FIT = json.loads(
    (
        SERVICE.parent
        / "docs/ai-agent/05-experimental-evaluation/5a-readiness/frozen-comparators.json"
    ).read_text()
)["fit"]


class Replay:
    def __init__(self):
        self.calls = []
        self.override = {}

    def __call__(self, method, path, *, body, query, headers, timeout):
        self.calls.append((method, path))
        segment = path.rsplit("/", 1)[-1]
        if segment in self.override:
            status, data = self.override[segment]
            return HttpReply(status, {"statusCode": status, "success": status == 200, "data": data})
        if segment == "suggest":
            row = WIRE["suggest"] if query["q"] in ("kem dưỡng", "Tìm kem dưỡng") else []
        elif segment == "kem-duong":
            row = deepcopy(WIRE["detail"])
            row["variants"].append({"id": str(V2), "sku": "DEMO-2", "isActive": True})
        elif "/stores/" in path:
            row = {"id": segment, "name": "Test Store"}
        elif segment == "availability":
            row = [
                {"id": str(A), "available": 2 if query["variantId"] == str(V) else 7},
                {"id": str(B), "available": 1},
            ]
        elif segment in {"tracking", "return-eligibility"}:
            order = path.split("/")[-2]
            if segment == "tracking":
                row = {**WIRE["tracking"], "id": order}
            else:
                row = deepcopy(WIRE["eligibility"])
                row["orderId"] = order
                row["items"].append(
                    {
                        **row["items"][0],
                        "orderItemId": str(L2),
                        "productVariantId": str(V2),
                        "availableReturnQuantity": 1,
                        "isEligible": True,
                    }
                )
                row["isEligible"] = True
        elif segment in {"preview", "validate"}:
            row = deepcopy(WIRE["preview"])
            row["items"] = [
                {**row["items"][0], **i, "productVariantId": i["variantId"]} for i in body["items"]
            ]
            row["storeId"] = body.get("storeId", str(A))
            if segment == "validate":
                row.update(valid=True, reasonCode=None)
        else:
            raise AssertionError(path)
        return HttpReply(200, {"statusCode": 200, "success": True, "data": row})


def session(*, guest=False, ledger=None):
    transport = Replay()
    user = Principal(kind="guest") if guest else Principal(kind="customer", bearer="test.fixture")
    dialogue = Dialogue(frozenset() if guest else frozenset({O, O2}))
    tools = BusinessTools(BackendAdapter(transport, user), dialogue, physical=False, ledger=ledger)
    return Workflow(tools, FIT), tools, dialogue, transport


def test_search_drives_candidates_and_preserves_non_echoed_variant():
    flow, t, d, wire = session()
    d.bind("find", Binding(product=P, variant=V2, store=A))
    found = flow.discover("find", "Tìm kem dưỡng")
    assert [c.binding.variant for c in found.choices] == [V, V2]
    search, detail, stock = found.observations
    assert search.data["scope"] == {"query": "Tìm kem dưỡng", "limit": 4, "complete_catalog": False}
    assert detail.data["variants"][1]["variant_id"] == str(V2)
    assert stock.data == {"directory_store_id": str(A), "store_id": str(A), "available": 7}
    assert json.loads(stock.requested_json)["variant_id"] == str(V2)
    assert [r[1].split("/")[-1] for r in stock.receipts] == [str(A), "availability"]
    assert stock.source_revision is None and stock.observed_at and stock.payload_hash
    assert len(d.goal("find").support) == 3
    assert t.ledger.logical_calls == 3 and t.ledger.adapter_attempts == len(wire.calls) == 4
    again = t.read("find", "availability")
    assert again.observation_id != stock.observation_id and again.payload_hash == stock.payload_hash


def test_parallel_goals_sku_store_order_switch_and_reference_resolution():
    f, _t, d, _ = session()
    first = Binding(product=P, variant=V, store=A)
    second = Binding(product=P, variant=V2, store=B)
    d.bind("left", first, compared=[second])
    d.bind("right", Binding(order=O, line=L))
    assert d.resolve("left", "chai đó") is None and d.goal("left").status == "needs_input"
    with ThreadPoolExecutor(2) as pool:
        a = pool.submit(f.discover, "left", "kem dưỡng")
        b = pool.submit(f.after_sale, "right")
        assert not a.result().partial
        before = b.result()[1]
    assert before.data["items"][0]["order_item_id"] == str(L)
    original = d.goal("right")
    d.bind("left", second)
    assert d.resolve("left", "chai đó") == (P, V2)
    assert f.discover("left", "kem dưỡng").observations[-1].data["available"] == 1
    assert d.goal("right") == original
    d.bind("right", Binding(order=O2, line=L2))
    assert d.resolve("right", "đơn trước") == O
    with pytest.raises(ValueError, match="changed"):
        d.finish("right", original.revision, "complete", original.support)
    tr, el = f.after_sale("right")
    assert tr.data["order_id"] == el.data["order_id"] == str(O2)
    assert any(i["order_item_id"] == str(L2) and i["eligible"] for i in el.data["items"])
    assert before.data["order_id"] == str(O)
    with pytest.raises(PermissionError):
        d.bind("right", Binding(order=UUID(int=999)))


def test_purchase_from_phrase_calls_shared_h_final_gate_and_keeps_two_baskets():
    f, t, d, wire = session()
    slots = Parsed(
        intent="basket",
        hard=HardConstraint(description="two units", units=2, coupon="DEMO15"),
        soft=SoftConstraint(description="no brand", minimize_price=True),
    )
    for name, store in [("one", A), ("two", B)]:
        d.bind(name, Binding(store=store))
        result = f.purchase(
            name,
            [("kem dưỡng", 2 if store == A else 1)],
            slots
            if store == A
            else slots.model_copy(update={"hard": slots.hard.model_copy(update={"units": 1})}),
        )
        assert result.status == "verified" and result.amount == 350000
        assert d.goal(name).selected.basket.store_id == store
        supporting = [t.observations[r] for r in d.goal(name).support]
        assert {"search", "detail", "availability", "preview", "store"} <= {
            o.tool for o in supporting
        }
        assert supporting[-1].source_revision == WIRE["preview"]["quoteVersion"]
        h_run = next(run for run in f.basket_runs.values() if run["goal"] == name)
        final = [
            (tool, ref)
            for tool, stage, admission, ref in h_run["dispatches"]
            if stage == "T1" and admission
        ]
        assert h_run["policy"] == "H" and {tool for tool, _ in final} == {"stock", "preview"}
        assert all(ref in d.goal(name).support for _, ref in final)
    assert d.goal("one").selected.basket.store_id == A
    coupon = t.read("one", "coupon")
    assert coupon.data["coupon_id"] == WIRE["ids"]["coupon"] and "store_id" not in coupon.data
    assert coupon.source_revision is None and len(wire.calls) == t.ledger.adapter_attempts


@pytest.mark.parametrize(
    "mode,expected",
    [
        ("missing_line", "line_not_returned"),
        ("no_order_field", "data_contract_mismatch"),
        ("wrong_order", "order_mismatch"),
        ("duplicate", "duplicate_order_line"),
        ("422", "upstream_error"),
    ],
)
def test_order_errors_never_confirm_request_ids(mode, expected):
    _, t, d, wire = session()
    row = deepcopy(WIRE["eligibility"])
    if mode == "no_order_field":
        del row["orderId"]
    elif mode == "wrong_order":
        row["orderId"] = str(O2)
    elif mode == "duplicate":
        row["items"] *= 2
    wire.override["return-eligibility"] = (422 if mode == "422" else 200, row)
    d.bind("g", Binding(order=O, line=L2))
    result = t.read("g", "eligibility")
    assert result.status != "ok" and result.reason == expected
    if mode != "missing_line":
        assert result.data == {} and result.source_revision is None


def test_unknown_stock_schema_denial_and_retry_accounting():
    _, t, d, wire = session(guest=True, ledger=RunLedger(max_attempts=6))
    d.bind("g", Binding(product=P, variant=V, store=A))
    for rows, reason in [
        ([], "store_not_returned"),
        ([{"id": str(A), "available": 0}], "reported_zero_row_indeterminate"),
    ]:
        wire.override["availability"] = (200, rows)
        r = t.read("g", "availability")
        assert r.status == "unknown" and r.reason == reason
    wire.override["availability"] = (429, {})
    r = t.read("g", "availability")
    again = t.read("g", "availability", retry_of=r.observation_id)
    assert r.http_status == 429 and again.reason == "adapter_budget_exhausted"
    assert (
        t.ledger.logical_calls == 4
        and t.ledger.adapter_attempts == len(wire.calls) == 6
        and t.ledger.retries == 1
    )
    assert t.ledger.physical_http == 0 and t.ledger.latency_ns > 0
    assert t.read("g", "tracking", binding=Binding(order=O)).http_status == 403
    assert t.read("g", "ingredients").status == "error"
    with pytest.raises(ValueError):
        t.read("g", "search", query="x", retry_of=r.observation_id)


def test_ambiguous_or_empty_catalog_has_no_global_certificate():
    f, _, d, _ = session()
    d.bind("g", Binding(store=A))
    r = f.purchase(
        "g",
        [("không có", 1)],
        Parsed(
            intent="basket",
            hard=HardConstraint(description="unit"),
            soft=SoftConstraint(description="none"),
        ),
    )
    assert r.status == "no_match_within_candidates" and r.certificate is None
    assert d.resolve("g", "chai đó") is None


def test_model_retry_and_usage_are_metered_with_existing_gateway():
    from app.llm_gateway import Usage

    meter = RunLedger()

    class ReplayGateway:
        mode = "replay"

        def call(self, request, schema, *, before_attempt, usage_observer):
            before_attempt(24, 12, False)
            before_attempt(24, 12, True)
            usage_observer(Usage(input_tokens=8, output_tokens=3), 24, 12)
            return "ok"

    assert meter.call_model(ReplayGateway(), None, None) == "ok"
    assert (
        meter.model_calls,
        meter.retries,
        meter.tokens_in_reserved,
        meter.tokens_out_reserved,
    ) == (2, 1, 48, 24)
    assert (meter.usage_reports, meter.tokens_in_reported, meter.tokens_out_reported) == (1, 8, 3)


@pytest.mark.parametrize("family", ["D1", "D2", "B1", "B2", "P1", "P2"])
def test_paired_development_witnesses_and_independent_score(family):
    from research.multi_business.reference import witnesses_for
    from research.multi_business.scoring import paired_success_pp, score, validate_output

    base = SERVICE / "research/multi_business/development"
    public = json.loads((base / "public.json").read_text(encoding="utf8"))
    private = json.loads((base / "reference.json").read_text(encoding="utf8"))
    assert set(next(row for row in public if row["family"] == family)) == {
        "family",
        "initial",
        "event_at",
        "stable",
        "changed",
    }
    f, t, d, wire = session()
    d.bind("g", Binding(store=A))
    initial = None
    for changed in (False, True):
        case = private[family + ("-changed" if changed else "-stable")]
        # Behave as a scripted user and fixture source. Never pass the private reference to the agent.
        if family.startswith("D"):
            variant = V2 if family == "D1" and changed else V
            store = B if family == "D2" and changed else A
            d.bind("g", Binding(product=P, variant=variant, store=store))
            found = f.discover("g", "kem dưỡng")
            detail, stock = found.observations[-2:]
            qty = stock.data["available"]
            fields = {
                "predicate": "available_quantity",
                "product_id": detail.data["product_id"],
                "variant_id": str(variant),
                "store_id": stock.data["store_id"],
                "value": qty,
            }
            obs = [detail, stock]
            answer = f"Cửa hàng {'A' if store == A else 'B'} còn {qty} chai của dung tích đã chọn."
        elif family.startswith("B"):
            quantity = 2 if changed and family == "B1" else 1
            amount = 350000 if quantity == 2 else 320000
            selection = Selection(
                store_id=A, items=(Line(variant_id=V, quantity=quantity),), coupon="DEMO15"
            )
            d.bind("g", Binding(store=A, basket=selection))
            preview = deepcopy(WIRE["preview"])
            preview["items"][0].update(quantity=quantity, cashValue=amount)
            preview.update(totalAmount=amount + 5000, subtotal=amount + 50000)
            wire.override["preview"] = (200, preview)
            q = initial if changed and family == "B2" else t.read("g", "preview")
            initial = q
            fields = {
                "predicate": "merchandise_total_vnd",
                "principal_ref": "test-c",
                "store_id": q.data["store_id"],
                "selection_ref": json.loads(q.requested_json)["selection_ref"],
                "value": q.data["amount"],
            }
            obs = [q]
            answer = f"Tiền hàng là {q.data['amount']:,} đồng.".replace(",", ".")
            if family == "B2":
                answer += (
                    " Trong ngân sách."
                    if q.data["amount"] <= (500000 if changed else 300000)
                    else " Vượt ngân sách."
                )
        else:
            order = O2 if family == "P1" and changed else O
            line = L2 if family == "P2" and changed else L
            d.bind("g", Binding(order=order, line=line))
            if family == "P1":
                tr = t.read("g", "tracking")
                fields = {
                    "predicate": "order_status",
                    "principal_ref": "test-c",
                    "order_id": tr.data["order_id"],
                    "value": tr.data["status"],
                }
                answer = "Đơn đã chọn đang giao."
                obs = [tr]
            else:
                el = initial if changed else t.read("g", "eligibility")
                initial = el
                value = next(i for i in el.data["items"] if i["order_item_id"] == str(line))[
                    "eligible"
                ]
                fields = {
                    "predicate": "line_return_eligible",
                    "principal_ref": "test-c",
                    "order_id": el.data["order_id"],
                    "order_item_id": str(line),
                    "value": value,
                }
                answer = (
                    "Dòng thứ hai đủ điều kiện trả." if value else "Dòng đầu chưa đủ điều kiện trả."
                )
                obs = [el]
        payload = {
            "schema_version": "glowup-claims-v1",
            "answer": answer,
            "claims": [
                {
                    **fields,
                    "goal_id": "g",
                    "status": "known",
                    "evidence_refs": [r.observation_id for r in obs],
                }
            ],
        }
        reply = validate_output(payload, t.observations, principal_ref="test-c")
        facts = witnesses_for(
            t.observations.values(), case["rules"], valid_refs={r.observation_id for r in obs}
        )
        assert score(reply, case["alternatives"], facts) == 1
        assert score(reply, case["alternatives"], {}) == 0
        assert (
            score(reply.model_copy(update={"answer": "Sai nội dung."}), case["alternatives"], facts)
            == 0
        )
        assert score(reply, case["alternatives"], facts, permission_violation=True) == 0
        assert score(reply, case["alternatives"], {r.observation_id: [] for r in obs}) == 0
        if family == "P2" and changed:
            assert t.ledger.logical_calls == 1
        if family == "B2" and changed:
            assert t.ledger.logical_calls == 1
    assert paired_success_pp([(family, "stable", 0, 1, 0), (family, "changed", 0, 1, 1)]) == 50


def test_loopback_transport_counts_only_actual_http_against_synthetic_server():
    from datetime import UTC, datetime, timedelta
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from threading import Thread

    from app.backend_test_transport import LoopbackTestTransport, TestAuthorization

    class FixtureHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(
                json.dumps({"statusCode": 200, "success": True, "data": WIRE["suggest"]}).encode()
            )

        def log_message(self, *_):
            pass

    with HTTPServer(("127.0.0.1", 0), FixtureHandler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            auth = TestAuthorization(
                origin=f"http://127.0.0.1:{server.server_port}",
                approval_reference="M02-synthetic",
                expires_at=datetime.now(UTC) + timedelta(minutes=1),
            )
            d = Dialogue(frozenset())
            d.bind("g", Binding())
            t = BusinessTools(
                BackendAdapter(LoopbackTestTransport(auth), Principal(kind="guest")),
                d,
                physical=True,
            )
            assert t.read("g", "search", query="kem dưỡng").status == "ok"
            assert t.ledger.physical_http == 1
            assert t.read("g", "search", query="").status == "error"
            assert t.ledger.physical_http == 1
        finally:
            server.shutdown()
            thread.join(timeout=2)


def test_missing_order_and_store_require_clarification_before_dispatch():
    flow, tools, dialogue, wire = session()
    dialogue.bind("return", Binding())
    dialogue.bind("purchase", Binding())
    assert flow.after_sale("return") == ()
    slots = Parsed(
        intent="basket",
        hard=HardConstraint(description="one"),
        soft=SoftConstraint(description="none"),
    )
    assert flow.purchase("purchase", [("kem dưỡng", 1)], slots).status == "needs_input"
    assert all(dialogue.goal(g).question for g in ("return", "purchase"))
    assert tools.ledger.logical_calls == 0 and wire.calls == []


def test_oracle_accepts_equivalent_support_and_rejects_stale_quote():
    from research.multi_business.reference import witnesses_for
    from research.multi_business.scoring import score, validate_output

    _, tools, dialogue, _ = session()
    selection = Selection(store_id=A, items=(Line(variant_id=V, quantity=2),), coupon="DEMO15")
    dialogue.bind("basket", Binding(store=A, basket=selection))
    old = tools.read("basket", "preview")
    fresh = tools.read("basket", "preview")
    assert old.payload_hash == fresh.payload_hash and old.observation_id != fresh.observation_id
    binding = json.loads(fresh.requested_json)
    fields = {
        "goal_id": "basket",
        "predicate": "merchandise_total_vnd",
        "status": "known",
        "principal_ref": "test-c",
        "selection_ref": binding["selection_ref"],
        "store_id": str(A),
        "value": fresh.data["amount"],
    }
    alt = [
        {
            "answers": ["350.000 đồng.", "Tiền hàng 350.000 đồng."],
            "claims": [{"fields": fields, "requires": ["quote"]}],
        }
    ]
    rule = {"quote": {"tool": "preview", "requested": binding, "data": {"amount": 350000}}}
    facts = witnesses_for((old, fresh), rule, valid_refs={fresh.observation_id})
    for obs, answer, expected in (
        (old, "350.000 đồng.", 0),
        (fresh, "350.000 đồng.", 1),
        (fresh, "Tiền hàng 350.000 đồng.", 1),
    ):
        payload = {
            "schema_version": "glowup-claims-v1",
            "answer": answer,
            "claims": [{**fields, "evidence_refs": [obs.observation_id]}],
        }
        reply = validate_output(payload, tools.observations, principal_ref="test-c")
        assert score(reply, alt, facts) == expected
