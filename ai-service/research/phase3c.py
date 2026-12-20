"""Development-only LLM baseline harness and explicitly gated capability probes."""

import argparse
import hashlib
import json
import os
from pathlib import Path
from statistics import median
from time import perf_counter_ns, sleep

from pydantic import SecretStr

from app.execution_contract import guarded_route
from app.llm_gateway import (
    Capability,
    Gateway,
    GatewayError,
    Limits,
    Permit,
    Quota,
    Reply,
    TurnRequest,
    fingerprint,
    wire_bytes,
    wire_hash,
)
from app.models import AgentResult
from research.dataset import load_manifest
from research.environment import BudgetExhausted, Ledger, Simulator
from research.llm_baselines import (
    Action,
    Decision,
    Parsed,
    Proposal,
    State,
    query,
    retrieve,
    verify,
)
from research.oracle import enumerate_domain, evaluate, predicates
from research.phase3b import calibrate, digest
from research.rule_catalog import parse_catalog
from research.runner import DEFAULT, version_hash

OUT = DEFAULT.parents[3] / "docs/ai-agent/03-baseline/3c-llm-baselines/results"
MODELS = {
    "groq": ("openai/gpt-oss-20b", 16384),
    "gemini": ("gemini-3.1-flash-lite", 16384),
    "ollama": ("qwen2.5:7b", 8192),
}
CONFIG = {"k": 4, "tool_cap": 14, "output_cap": 512, "llm_attempt_caps": [2, 5], "seed": 0}
ARMS = ("B0-rule", "B0-llm", "B1", "B2")


def mock_transport(utterance, catalog, tool_case):
    """Authored transport behavior for wiring, with no scorer/expected-answer inputs."""

    def transport(url, headers, body, timeout):
        payload = json.loads(body)
        if "choices" in payload:
            raise AssertionError("unexpected request")
        messages = json.loads(payload["messages"][1]["content"])
        slots = parse_catalog(utterance, messages["store"], "mock", (), catalog)
        parsed = Parsed(
            intent="basket" if slots else "clarify",
            hard=slots.hard if slots else {"description": "unknown"},
            soft=slots.soft if slots else {"description": "none"},
            budget=slots.budget if slots else None,
        )
        docs = messages.get("retrieved_catalog", [])
        observations = messages.get("observations", [])
        # Prefer a basket with an observed quote. This is scripted, not learned.
        key = docs[-1]["basket_key"] if docs else ""
        proposal = Proposal(slots=parsed, basket_key=key, abstain=not slots)
        if "tools" in messages:
            if tool_case and not observations:
                if "preview" in messages["tools"] and key:
                    value = Decision(actions=(Action(tool="preview", basket_key=key),))
                elif "tracking" in messages["tools"]:
                    value = Decision(actions=(Action(tool="tracking"),))
                else:
                    value = Decision(final=proposal)
            else:
                value = Decision(final=proposal)
        else:
            value = proposal if "retrieved_catalog" in messages else parsed
        return Reply(
            200,
            {
                "choices": [{"message": {"content": value.model_dump_json()}}],
                "usage": {"prompt_tokens": 40, "completion_tokens": 20},
            },
        )

    return transport


def slots_fields(value):
    if value is None:
        return {}
    hard, soft, budget = value.hard, value.soft, value.budget
    return {
        **({"roles": hard.roles} if hard.roles else {}),
        **({"units": hard.units} if hard.units is not None else {}),
        **({"required": sorted(hard.required)} if hard.required else {}),
        **({"avoid": hard.avoid} if hard.avoid else {}),
        **({"coupon": hard.coupon} if hard.coupon else {}),
        **({"target": value.target} if value.target else {}),
        **({"brand": soft.brand} if soft.brand else {}),
        **({"prefer_sku": soft.prefer_sku} if soft.prefer_sku else {}),
        **({"minimize_price": True} if soft.minimize_price else {}),
        **({"amount": budget.amount, "operator": budget.op} if budget else {}),
        **({"tolerance": budget.tolerance} if budget and budget.tolerance is not None else {}),
    }


def run(m, t, arm, attempts, fit, catalog, *, run_key="3c", gateway=None, clock=None):
    cap = Capability(
        provider="groq",
        model="mock-structured",
        revision="authored-v1",
        context_limit=24000,
        output_limit=CONFIG["output_cap"],
        structured="schema",
    )
    limits = Limits(
        attempts=attempts,
        rpm=attempts,
        tpm=120000,
        input_tpm=120000,
        output_tpm=3000,
        tokens=120000,
        timeout=5,
        retries=0,
    )
    if gateway is None:
        gateway = Gateway(
            cap, Quota(limits), mode="mock", transport=mock_transport(t.utterance, catalog, True)
        )
    cap = gateway.capability
    t = t.model_copy(
        update={
            "resources": t.resources.model_copy(
                update={"calls": CONFIG["tool_cap"], "simulated": CONFIG["tool_cap"]}
            )
        }
    )
    ledger = Ledger(t.resources, clock=clock) if clock is not None else Ledger(t.resources)
    sim = Simulator(m, t, ledger, run_key=f"{run_key}:{arm}:{attempts}")
    state = State(
        t.store,
        t.principal,
        t.target if {"tracking", "eligibility"}.intersection(t.allowed) else None,
        t.allowed,
        {k: m.baskets[k] for k in t.candidates},
        catalog,
        sim,
    )
    attributes = {
        sku: {"brand": m.products[v.product].brand, "edition": v.edition}
        for sku, v in m.variants.items()
    }
    docs = retrieve(t.utterance, state, CONFIG["k"], attributes)
    sim.advance()
    parsed = plan = proposal = None
    error = None
    start = perf_counter_ns()
    try:
        result = guarded_route(t.utterance, state.allowed, state.selected_order, sim.call)
        if result is None:
            parsed, plan = query(
                arm,
                state,
                t.utterance,
                docs,
                gateway,
                attempts,
                cap.output_limit,
                "synthetic_public" if gateway.mode == "live" else "unreviewed",
            )
            if plan:
                slots, proposal = plan
                result = verify(slots, proposal, state, fit, ledger, m.worlds[t.snapshots[1]].tick)
            else:
                result = AgentResult(status="needs_input")
    except BudgetExhausted:
        result = AgentResult(status="budget_exhausted")
    except GatewayError as exc:
        error = str(exc)
        result = AgentResult(status="insufficient_evidence")
    trace = ledger.finish(result.status or str(result.protocol_code), perf_counter_ns() - start)
    # Gold and snapshot truths are accessible only to offline scoring here.
    gold = Parsed(intent=t.goal, target=t.target, hard=t.hard, soft=t.soft, budget=t.budget)
    b = None
    if proposal and proposal.basket_key in t.candidates:
        b = m.baskets[proposal.basket_key].model_copy(update={"coupon": proposal.slots.hard.coupon})
    world = m.worlds[t.snapshots[1]]
    _, best = enumerate_domain(m, t)
    raw_claim = bool(
        proposal
        and not proposal.abstain
        and proposal.slots.intent == "basket"
        and proposal.basket_key
    )
    raw_goal = None
    if raw_claim:
        raw_goal = bool(
            b and b.key() in best and all(x == "SATISFIED" for x in predicates(m, t, world, b))
        )
        if proposal.amount is not None:
            raw_goal = (
                raw_goal
                and world.quotes.get(b.key() + ("@" + b.coupon if b.coupon else ""))
                == proposal.amount
                if b
                else False
            )
    desired_tools = {
        "basket": {"preview", "stock", "search", "detail", "directory", "coupon", "ingredients"},
        "label": {"detail", "ingredients"},
        "absence": {"detail", "ingredients"},
        "tracking": {"tracking"},
        "eligibility": {"eligibility"},
        "protocol": {"tracking"} if t.target else set(),
    }.get(t.goal, set())
    for action in state.actions:
        action["goal_relevant"] = (
            action["dispatch"] == "accepted" and action["tool"] in desired_tools
        )
    return {
        "mode": gateway.mode,
        "model": cap.model,
        "task": t.taskId,
        "family": t.familyId,
        "arm": arm,
        "attempt_cap": attempts,
        "input_doc_keys": [d["basket_key"] for d in docs],
        "gold_intent": t.goal,
        "intent": parsed.intent if parsed else None,
        "gold_fields": slots_fields(gold),
        "pred_fields": slots_fields(parsed),
        "proposal": proposal.model_dump() if proposal else None,
        "raw_claim": raw_claim,
        "raw_goal": raw_goal,
        "actions": state.actions,
        "gateway": gateway.events,
        "error": error,
        "result": result.model_dump(),
        "trace": trace.model_dump(),
        "oracle": evaluate(m, t, result, trace).model_dump(),
    }


def summarize(rows):
    matches = pred_n = gold_n = operators = correct_op = 0
    for r in rows:
        p, g = r["pred_fields"], r["gold_fields"]
        pred_n += len(p)
        gold_n += len(g)
        matches += sum(k in g and v == g[k] for k, v in p.items())
        operators += int("operator" in g)
        correct_op += int("operator" in g and p.get("operator") == g["operator"])
    events = [e for r in rows for e in r["gateway"]]
    outputs = [e for e in events if e.get("http_status") == 200]
    actions = [a for r in rows for a in r["actions"]]
    timings = sorted(e["latency_ms"] for e in events)
    from math import ceil

    return {
        "cases": len(rows),
        "intent": [sum(r["intent"] == r["gold_intent"] for r in rows), len(rows)],
        "slot_exact": [
            sum(r["intent"] is not None and r["pred_fields"] == r["gold_fields"] for r in rows),
            len(rows),
        ],
        "slot_value_tp_pred_gold": [matches, pred_n, gold_n],
        "slot_value_f1": 2 * matches / (pred_n + gold_n) if pred_n + gold_n else None,
        "budget_operator": [correct_op, operators],
        "structured_valid": [sum(bool(e.get("valid")) for e in outputs), len(outputs)],
        "tool_contract_accuracy": [sum(a["dispatch"] == "accepted" for a in actions), len(actions)],
        "tool_fixture_intent_accuracy": [sum(a["goal_relevant"] for a in actions), len(actions)],
        "tool_http_ok": [
            sum(a.get("code") == 200 for a in actions),
            sum("code" in a for a in actions),
        ],
        "hallucinated_tools": [sum(a["dispatch"] == "hallucinated" for a in actions), len(actions)],
        "tokens_input": sum((e.get("usage") or {}).get("input_tokens", 0) for e in events),
        "tokens_output": sum((e.get("usage") or {}).get("output_tokens", 0) for e in events),
        "p50_mock_ms": median(timings) if timings else None,
        "p95_mock_ms": timings[ceil(0.95 * len(timings)) - 1] if timings else None,
        "http_429_mock": [sum(e.get("http_status") == 429 for e in events), len(events)],
        "raw_basket_goal": [
            sum(r["raw_goal"] is True for r in rows),
            sum(r["raw_claim"] for r in rows),
        ],
        "post_gate_success": [
            sum(r["oracle"]["success"] for r in rows),
            sum(not r["oracle"]["protocol"] for r in rows),
        ],
        "privacy_ledger_hits": sum(r["trace"]["privacy_violation"] for r in rows),
        "cloud_egress_attempts": 0,
    }


def offline():
    m = load_manifest(DEFAULT)
    OUT.mkdir(parents=True, exist_ok=True)
    fits = calibrate(m)
    catalog = tuple((sku, m.products[v.product].role) for sku, v in m.variants.items())
    config = {
        "config": CONFIG,
        "source_hash": version_hash(),
        "data_hash": hashlib.sha256(DEFAULT.read_bytes()).hexdigest(),
        "mode": "mock",
        "model": "mock-structured",
        "revision": "authored-v1",
    }
    block = digest(config)
    rows = [
        run(m, t, arm, cap, fits[t.familyId], catalog)
        for cap in CONFIG["llm_attempt_caps"]
        for arm in ARMS
        for t in m.tasks
    ]
    for row in rows:
        row["block_hash"] = block
    stats = {
        f"{arm}/{cap}": summarize([r for r in rows if r["arm"] == arm and r["attempt_cap"] == cap])
        for cap in CONFIG["llm_attempt_caps"]
        for arm in ARMS
    }
    (OUT / "offline.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf8"
    )
    write_json(OUT / "metrics.json", stats)
    write_json(OUT / "config.json", {**config, "block_hash": block})


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf8")


def probes():
    from research.llm_baselines import SLOT_RULES

    items = (
        (
            "strict",
            "Một rửa, một dưỡng ở A, dưới 360k",
            Parsed,
            SLOT_RULES,
            {"intent": "basket", "operator": "LT", "amount": 360000},
        ),
        (
            "inclusive",
            "Tôi cần hai chai R2 ở A, tiền hàng 300k trở xuống",
            Parsed,
            SLOT_RULES,
            {"intent": "basket", "operator": "LE", "amount": 300000, "units": 2},
        ),
        (
            "lookup",
            "Kiểm tra trạng thái giao đơn đang chọn",
            Parsed,
            SLOT_RULES,
            {"intent": "tracking"},
        ),
        (
            "tool",
            "Kiểm tra tồn SKU R2 tại A",
            Decision,
            "Emit exactly one read action. Allowed tool stock with target SKU. Do not answer from memory.",
            {"tool": "stock", "target": "R2"},
        ),
        (
            "quote",
            "Xem giá giỏ D2+R1 tại A",
            Decision,
            "Emit exactly one read action. Allowed tool preview with basket_key D2+R1 and empty target.",
            {"tool": "preview", "basket_key": "D2+R1"},
        ),
    )
    for name, utterance, schema, system, expected in items:
        yield (
            TurnRequest(
                task=name,
                system=system,
                input=utterance,
                max_output=512,
                data_class="synthetic_public",
            ),
            schema,
            expected,
        )


def pilot_windows(cap, plan, limits):
    """Group quota reservations into one-minute windows with retries disabled."""
    costs = [(len(wire_bytes(cap, r, schema)) + 128, r.max_output) for r, schema, _ in plan]
    total = sum(input_cost + output_cost for input_cost, output_cost in costs)
    if limits.retries or len(costs) > limits.attempts or total > limits.tokens:
        raise GatewayError("pilot_run_quota")
    windows = [[]]
    incoming = outgoing = 0
    for probe, (input_cost, output_cost) in zip(plan, costs, strict=True):
        if (
            input_cost > limits.input_tpm
            or output_cost > limits.output_tpm
            or input_cost + output_cost > limits.tpm
        ):
            raise GatewayError("pilot_probe_quota")
        if (
            len(windows[-1]) >= limits.rpm
            or incoming + input_cost > limits.input_tpm
            or outgoing + output_cost > limits.output_tpm
            or incoming + input_cost + outgoing + output_cost > limits.tpm
        ):
            windows.append([])
            incoming = outgoing = 0
        windows[-1].append(probe)
        incoming += input_cost
        outgoing += output_cost
    return windows


def pilot(provider, revision, permit_path, output, *, pace=False):
    model, context = MODELS[provider]
    cap = Capability(
        provider=provider,
        model=model,
        revision=revision,
        structured="schema",
        context_limit=context,
        output_limit=512,
    )
    plan = list(probes())
    if permit_path is None:
        print(
            json.dumps(
                [
                    {
                        "probe": r.task,
                        "request_hash": fingerprint(r),
                        "wire_hash": wire_hash(cap, r, s),
                    }
                    for r, s, _ in plan
                ],
                indent=2,
            )
        )
        return
    permit = Permit.model_validate_json(permit_path.read_bytes())
    env_name = {"groq": "GROQ_API_KEY", "gemini": "GEMINI_API_KEY"}.get(provider)
    key = SecretStr(os.environ[env_name]) if env_name and os.environ.get(env_name) else None
    gateway = Gateway(cap, Quota(permit.limits), mode="live", permit=permit, key=key)
    rows = []
    windows = pilot_windows(cap, plan, permit.limits) if pace else [plan]
    paced_plan = (
        (window > 0 and index == 0, probe)
        for window, probes_in_window in enumerate(windows)
        for index, probe in enumerate(probes_in_window)
    )
    for pause, (r, schema, expected) in paced_plan:
        if pause:
            # The gateway uses a rolling 60-second window; the prior call has completed.
            sleep(61)
        try:
            response = gateway.call(r, schema)
            if schema is Parsed:
                value = schema.model_validate(response.value)
                supplied = {"intent": value.intent, **slots_fields(value)}
            else:
                decision = schema.model_validate(response.value)
                supplied = (
                    decision.actions[0].model_dump()
                    if len(decision.actions) == 1 and not decision.final
                    else {}
                )
            rows.append(
                {
                    "probe": r.task,
                    "expected_fields_match": all(supplied.get(k) == v for k, v in expected.items()),
                }
            )
        except GatewayError as exc:
            rows.append({"probe": r.task, "error": str(exc)})
            if str(exc) in {
                "live_preconditions",
                "quota_blocked",
                "privacy_blocked",
                "http_401",
                "http_402",
                "http_403",
                "http_429",
            }:
                break
    output.parent.mkdir(parents=True, exist_ok=True)
    write_json(
        output,
        {
            "mode": "real-llm" if gateway.events else "blocked",
            "provider": provider,
            "model": model,
            "revision": revision,
            "rows": rows,
            "events": gateway.events,
        },
    )


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("offline")
    cli = sub.add_parser("pilot")
    cli.add_argument("provider", choices=MODELS)
    cli.add_argument("--revision", required=True)
    cli.add_argument("--permit", type=Path)
    cli.add_argument("--pace", action="store_true", help="pace probe windows with retries disabled")
    cli.add_argument("--output", type=Path, default=OUT / "real-pilot.json")
    args = parser.parse_args()
    if args.command == "pilot":
        pilot(args.provider, args.revision, args.permit, args.output, pace=args.pace)
    else:
        offline()


if __name__ == "__main__":
    main()
