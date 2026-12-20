"""Isolated replay and capture for Gate B. Live dispatch requires an exact-body permit."""

import argparse
import hashlib
import json
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from time import sleep
from typing import Literal
from unittest.mock import patch
from urllib.error import HTTPError

from pydantic import Field, SecretStr, ValidationError

from app import llm_gateway as llm
from app.models import Model, Parsed
from app.slot_wire import (
    NAMED_SKU_PROFILE,
    ROLE_STORE_PROFILE,
    SKU_ROUTER_PROFILE,
    VERSION,
    DescribedSlotWire,
    ObjectPairs,
    ResolvedSlotWire,
    SlotMappingError,
    SlotWire,
    duplicate_paths,
    role_scoped_slots,
    slot_profile,
    slot_request,
    to_domain,
)
from research.dataset import load_manifest
from research.phase3c import pilot_windows, probes, slots_fields, write_json
from research.runner import DEFAULT

MODEL = "openai/gpt-oss-20b"
REVISED = "phase3c-action-contract-v2"
SLOT_EVALUATOR = "gate-b-slot-semantics-v3"
LOW = "slot-wire-v3-low"
LOW_768 = "slot-wire-v3-low-768"
GROUNDED = "slot-wire-v3-low-grounded"
GROUNDED_768 = "slot-wire-v3-low-grounded-768"
RESOLVED = "slot-wire-v3-low-grounded-collections"
CATALOG = "slot-wire-v3-low-catalog-roles"
DESCRIBED = "slot-wire-v3-low-catalog-descriptions"
ACTION_HINT = "slot-wire-v3-low-catalog-descriptions-actions"
BUDGET_SLOTS = "slot-wire-v3-low-catalog-budget-slots-actions"
BUDGET_DIAGNOSTIC = "slot-diagnostic-catalog-budget-slots-actions"
BUDGET_FULL = "strict-slots-catalog-budget-slots-actions"
ROLE_STORE = "slot-wire-v3-low-catalog-role-store-actions"
ROLE_STORE_DIAGNOSTIC = "slot-diagnostic-catalog-role-store-actions"
ROLE_STORE_FULL = "strict-slots-catalog-role-store-actions"
NAMED_SKU = "slot-wire-v3-low-catalog-named-sku-actions"
NAMED_SKU_DIAGNOSTIC = "slot-diagnostic-catalog-named-sku-inclusive-only"
NAMED_SKU_FULL = "strict-slots-catalog-named-sku-actions"
SKU_ROUTER = "slot-wire-v3-low-catalog-sku-router-actions"
SKU_ROUTER_FULL = "strict-slots-catalog-sku-router-actions"
SPLIT_PILOTS = {
    BUDGET_DIAGNOSTIC: BUDGET_FULL,
    ROLE_STORE_DIAGNOSTIC: ROLE_STORE_FULL,
    NAMED_SKU_DIAGNOSTIC: NAMED_SKU_FULL,
}
SOURCE = Path(__file__).resolve().parents[2]
OUT = SOURCE / "docs/ai-agent/03-baseline/3f-baseline-hardening/results"


def strict_slot_plan(
    slot_output=512,
    grounded=False,
    resolved=False,
    catalog_roles=False,
    descriptions=False,
    budget_slots=False,
    role_store=False,
    named_sku=False,
    sku_router=False,
):
    manifest = load_manifest(DEFAULT)
    catalog = tuple(
        (sku, manifest.products[variant.product].role) for sku, variant in manifest.variants.items()
    )
    labels = {"strict": "U04-LT", "inclusive": "U07"}
    tasks = {task.taskId: task for task in manifest.tasks if task.taskId in labels.values()}
    originals = {request.task: request for request, _, _ in probes()}
    for request, schema, expected in plan("revised"):
        if request.task in labels:
            label = tasks[labels[request.task]]
            original = originals[request.task]
            if label.utterance.rstrip(".") != original.input:
                raise ValueError("Budget probe text no longer matches its development label.")
            expected = {
                "intent": label.goal,
                "target": label.target or None,
                "store": label.store,
                "hard": label.hard.model_dump(mode="json", exclude={"description"}),
                "soft": label.soft.model_dump(mode="json", exclude={"description"}),
                "budget": label.budget.model_dump(mode="json", exclude={"description"}),
                "wire_minimize_price": True if label.soft.minimize_price else None,
            }
            schema = (
                DescribedSlotWire if descriptions else ResolvedSlotWire if resolved else SlotWire
            )
            use_role_store = role_store
            if sku_router:
                use_role_store = (
                    slot_profile(SKU_ROUTER_PROFILE, original.input, catalog) == ROLE_STORE_PROFILE
                )
                schema = ResolvedSlotWire
            if use_role_store:
                schema = role_scoped_slots(tuple(sorted({role for _, role in catalog})))
            request = slot_request(
                original.model_copy(update={"max_output": slot_output}),
                catalog=catalog,
                grounded=grounded,
                catalog_roles=catalog_roles,
                descriptions=descriptions,
                budget_slots=budget_slots,
                role_store=use_role_store,
                named_sku=named_sku,
            )
        yield request, schema, expected


class PilotAction(Model):
    tool: Literal["stock", "preview"]
    target: str = Field(max_length=120)
    basket_key: str = Field(max_length=240)
    coupon: str | None


class SingleAction(Model):
    actions: tuple[PilotAction, ...] = Field(min_length=1, max_length=1)
    final: None


def plan(block):
    if block.startswith(("strict-slots", "slot-diagnostic")):
        planned = list(
            strict_slot_plan(
                768 if block.endswith("-768") else 512,
                any(word in block for word in ("grounded", "resolved", "catalog")),
                "resolved" in block or "catalog" in block,
                "catalog" in block,
                "descriptions" in block or "budget-slots" in block,
                "budget-slots" in block,
                "role-store" in block or "named-sku" in block,
                "named-sku" in block,
                "sku-router" in block,
            )
        )
        if block == NAMED_SKU_DIAGNOSTIC:
            return [item for item in planned if item[0].task == "inclusive"]
        return (
            planned
            if block.startswith("strict-slots")
            else [item for item in planned if issubclass(item[1], SlotWire)]
        )
    original = list(probes())
    if block in {"diagnostic", "controls"}:
        failures = {"strict", "tool", "quote"}
        return [item for item in original if (item[0].task in failures) == (block == "diagnostic")]
    revised = []
    for request, schema, expected in original:
        if request.task in {"tool", "quote"}:
            request = request.model_copy(
                update={
                    "system": (
                        request.system
                        + " Return the JSON object with actions (an array of one action) and final "
                        "(null). Each action uses tool, target, basket_key and coupon. For stock, set target "
                        "to the SKU and basket_key to an empty string. For preview, set target to an empty "
                        "string and basket_key to the canonical basket key. Set coupon to null."
                    )
                }
            )
            schema = SingleAction
        else:
            request = request.model_copy(
                update={
                    "system": (
                        request.system
                        + " Return only one JSON object. The required top-level fields "
                        "are intent, hard and soft. The hard and soft objects each require a non-empty "
                        "description. If a budget is stated, use budget with description, op and amount. "
                        "Write amounts and quantities as JSON integers. Use the schema field op for the "
                        "budget operator. Omit unstated optional fields."
                    )
                }
            )
        revised.append((request, schema, expected))
    return revised


def capability(revision):
    low_revisions = {
        LOW,
        LOW_768,
        GROUNDED,
        GROUNDED_768,
        RESOLVED,
        CATALOG,
        DESCRIBED,
        ACTION_HINT,
        BUDGET_SLOTS,
        ROLE_STORE,
        NAMED_SKU,
        SKU_ROUTER,
    }
    return llm.Capability(
        provider="groq",
        model=MODEL,
        revision=revision,
        structured="schema",
        slot_contract=VERSION if revision in low_revisions | {VERSION} else "legacy",
        slot_reasoning_effort="low" if revision in low_revisions else None,
        slot_prompt_revision=(
            SKU_ROUTER_PROFILE
            if revision == SKU_ROUTER
            else NAMED_SKU_PROFILE
            if revision == NAMED_SKU
            else ROLE_STORE_PROFILE
            if revision == ROLE_STORE
            else "catalog-budget-slots"
            if revision == BUDGET_SLOTS
            else "catalog-descriptions"
            if revision in {DESCRIBED, ACTION_HINT}
            else "catalog-roles"
            if revision == CATALOG
            else "grounded-collections"
            if revision == RESOLVED
            else "grounded"
            if revision in {GROUNDED, GROUNDED_768}
            else "legacy"
        ),
        baseline_action_hint=revision
        in {ACTION_HINT, BUDGET_SLOTS, ROLE_STORE, NAMED_SKU, SKU_ROUTER},
        context_limit=16384,
        output_limit=768 if revision in {LOW_768, GROUNDED_768} else 512,
    )


def digest(value):
    return hashlib.sha256(
        json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def requests(cap, block):
    rows = []
    for request, schema, expected in plan(block):
        body = llm.wire(cap, request, schema)
        rows.append(
            {
                "probe": request.task,
                "request_hash": llm.fingerprint(request),
                "wire_hash": llm.wire_hash(cap, request, schema),
                "prompt_hash": digest(body["messages"]),
                "schema_hash": digest(schema.model_json_schema()),
                "config_hash": digest({k: v for k, v in body.items() if k != "messages"}),
                "request_mode": body["response_format"]["type"],
                "strict_schema": body["response_format"]["json_schema"]["strict"],
                "reasoning_effort": body.get("reasoning_effort"),
                "include_reasoning": body.get("include_reasoning"),
                "reserved_tokens": len(llm.wire_bytes(cap, request, schema))
                + 128
                + request.max_output,
                "expected": expected,
            }
        )
    return rows


SECRET = re.compile(r"gsk_[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+", re.IGNORECASE)


def safe_text(value, size=1000):
    if not isinstance(value, str):
        return None
    if len(value) > size or SECRET.search(value) or llm.SENSITIVE.search(value):
        return None
    if re.search(r"<\/?(?:think|reasoning)>", value, re.IGNORECASE):
        return None
    return value


def failed_generation_details(value, schema):
    if not isinstance(value, str):
        return None
    result = {"length": len(value), "json_syntax_valid": None, "json_member_duplicates": None}
    if len(value) > 8192:
        return result
    try:
        parsed = json.loads(value, object_pairs_hook=ObjectPairs)
    except ValueError:
        result["json_syntax_valid"] = False
    else:
        result["json_syntax_valid"] = True
        result["json_member_duplicates"] = bool(list(duplicate_paths(parsed)))
        if schema is not None:
            try:
                schema.model_validate_json(value, strict=True)
            except ValidationError as exc:
                result["schema_errors"] = [
                    {
                        "path": [
                            part if isinstance(part, int) else safe_text(part, 100) or "[redacted]"
                            for part in error["loc"]
                        ],
                        "type": error["type"],
                    }
                    for error in exc.errors(
                        include_url=False, include_context=False, include_input=False
                    )
                ]
            else:
                result["schema_errors"] = []
    return result


def filtered_reply(status, data, *, schema=None):
    choices = data.get("choices") or []
    choice = choices[0] if choices else {}
    error = data.get("error")
    if not isinstance(error, dict):
        error = {}
    usage = data.get("usage") or error.get("usage")
    text = choice.get("message", {}).get("content")
    return {
        "http_status": status,
        "finish_reason": safe_text(choice.get("finish_reason"), 40),
        "observed_model": safe_text(data.get("model"), 100),
        "provider_created": data.get("created") if type(data.get("created")) is int else None,
        "provider_error_code": safe_text(error.get("code"), 100),
        "provider_error_message": safe_text(error.get("message"), 1000),
        "failed_generation_diagnostic": failed_generation_details(
            error.get("failed_generation"), schema
        ),
        "usage": {
            k: v
            for k, v in usage.items()
            if k in {"prompt_tokens", "completion_tokens", "total_tokens"} and type(v) is int
        }
        if isinstance(usage, dict)
        else None,
        "content": safe_text(text, 8192),
    }


def semantic_differences(actual, expected, prefix=""):
    differences = {}
    for name, target in expected.items():
        path = prefix + name
        value = actual.get(name)
        if isinstance(value, dict) and isinstance(target, dict):
            differences.update(semantic_differences(value, target, path + "."))
            for extra in value.keys() - target.keys():
                differences[f"{path}.{extra}"] = {"actual": value[extra], "expected": None}
        elif name not in actual or value != target:
            differences[path] = {"actual": value, "expected": target}
    return differences


def evaluate_content(record, schema, expected):
    content = record["content"]
    assessment = {
        "raw_schema_valid": None,
        "normalized_schema_valid": None,
        "semantic_match": None,
        "parsed_output": None,
        "schema_errors": [],
        "differences": {},
    }
    if content is None or record["finish_reason"] not in {None, "stop"}:
        if issubclass(schema, SlotWire):
            assessment["mapper_valid"] = None
        return assessment
    try:
        repeated = list(duplicate_paths(json.loads(content, object_pairs_hook=ObjectPairs)))
    except ValueError:
        repeated = []
    if repeated:
        assessment.update(raw_schema_valid=False, normalized_schema_valid=False)
        assessment["schema_errors"] = [
            {
                "path": list(path),
                "type": "duplicate_json_member",
                "message": "Duplicate member name",
            }
            for path in repeated
        ]
        if issubclass(schema, SlotWire):
            assessment["mapper_valid"] = None
        return assessment
    try:
        value = schema.model_validate_json(content, strict=True)
    except ValidationError as exc:
        assessment.update(raw_schema_valid=False, normalized_schema_valid=False)
        assessment["schema_errors"] = [
            {"path": list(error["loc"]), "type": error["type"], "message": error["msg"]}
            for error in exc.errors(include_url=False, include_context=False, include_input=False)
        ]
        if issubclass(schema, SlotWire):
            assessment["mapper_valid"] = None
        return assessment
    assessment.update(
        raw_schema_valid=True,
        normalized_schema_valid=True,
        parsed_output=value.model_dump(mode="json"),
    )
    if issubclass(schema, SlotWire):
        try:
            mapped = to_domain(value)
        except SlotMappingError as exc:
            assessment.update(mapper_valid=False, mapper_error=str(exc))
            return assessment
        assessment["mapper_valid"] = True
        parsed = mapped.parsed
        actual = {
            "intent": parsed.intent,
            "target": parsed.target or None,
            "store": mapped.asserted_store,
            "hard": parsed.hard.model_dump(mode="json", exclude={"description"}),
            "soft": parsed.soft.model_dump(mode="json", exclude={"description"}),
            "budget": parsed.budget.model_dump(mode="json", exclude={"description"})
            if parsed.budget
            else None,
            "wire_minimize_price": value.soft.minimize_price,
        }
        assessment["differences"] = semantic_differences(actual, expected)
        assessment["semantic_match"] = not assessment["differences"]
        return assessment
    elif schema is Parsed:
        actual = {"intent": value.intent, **slots_fields(value)}
    else:
        actual = (
            value.actions[0].model_dump() if len(value.actions) == 1 and value.final is None else {}
        )
        # Runtime preview looks up the literal registered key. Extra action arguments
        # can change scope or quote, so the pilot compares them as well.
        expected = {"target": "", "basket_key": "", "coupon": None, **expected}
    assessment["differences"] = {
        name: {"actual": actual.get(name), "expected": target}
        for name, target in expected.items()
        if name not in actual or actual[name] != target
    }
    assessment["semantic_match"] = not assessment["differences"]
    return assessment


def json_body(raw):
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except UnicodeError, ValueError:
        return {}


def capture_opener(records, schema):
    build = llm.build_opener

    def rate_limits(headers):
        if headers is None:
            return {}
        result = {}
        for resource in ("requests", "tokens"):
            for field in ("limit", "remaining", "reset"):
                key = f"x-ratelimit-{field}-{resource}"
                value = headers.get(key, "")
                if re.fullmatch(r"[0-9dhms.]{1,32}", value):
                    result[key] = value
        return result

    def factory(*handlers):
        opener = build(*handlers)
        open_request = opener.open

        def open_with_capture(*args, **kwargs):
            try:
                response = open_request(*args, **kwargs)
            except HTTPError as error:
                records.append(
                    filtered_reply(error.code, json_body(error.read(32768)), schema=schema)
                    | {"rate_limits": rate_limits(error.headers)}
                )
                raise
            read = response.read1
            chunks = bytearray()

            def read_with_capture(size):
                part = read(size)
                if len(chunks) < 1_048_576:
                    chunks.extend(part)
                if not part:
                    records.append(
                        filtered_reply(response.status, json_body(chunks))
                        | {"rate_limits": rate_limits(response.headers)}
                    )
                return part

            response.read1 = read_with_capture
            return response

        opener.open = open_with_capture
        return opener

    return factory


def live(cap, block, permit_path, output):
    permit = llm.Permit.model_validate_json(permit_path.read_bytes())
    original = plan(block)
    hashes = {llm.wire_hash(cap, request, schema) for request, schema, _ in original}
    if permit.approved_wire_hashes != hashes:
        raise SystemExit("Permit must match exactly this block.")
    groups = pilot_windows(cap, original, permit.limits)
    key = SecretStr(os.environ["GROQ_API_KEY"])
    gateway = llm.Gateway(cap, llm.Quota(permit.limits), mode="live", permit=permit, key=key)
    planned = {row["probe"]: row for row in requests(cap, block)}
    rows = []
    for index, group in enumerate(groups):
        if index:
            sleep(61)
        for request, schema, expected in group:
            records = []
            error = None
            started_utc = datetime.now(UTC).isoformat()
            with patch.object(llm, "build_opener", capture_opener(records, schema)):
                try:
                    gateway.call(request, schema)
                except llm.GatewayError as exc:
                    error = str(exc)
            record = records[-1] if records else filtered_reply(None, {})
            rows.append(
                {
                    **planned[request.task],
                    "started_utc": started_utc,
                    "reply": record,
                    "gateway_error": error,
                    **evaluate_content(record, schema, expected),
                }
            )
            if error in {
                "http_401",
                "http_402",
                "http_403",
                "http_429",
                "privacy_blocked",
                "live_preconditions",
                "quota_blocked",
            }:
                break
        else:
            continue
        break
    write_json(
        output,
        {
            "block": block,
            "model": cap.model,
            "revision_label": cap.revision,
            **(
                {"evaluator_version": SLOT_EVALUATOR}
                if block.startswith(("strict-slots", "slot-diagnostic"))
                else {}
            ),
            "recorded_utc": datetime.now(UTC).isoformat(),
            "rows": rows,
            "events": gateway.events,
        },
    )


def replay(path):
    recorded = json.loads(path.read_bytes())
    cap = capability(recorded["revision_label"])
    cases = {
        request.task: (request, schema, expected)
        for request, schema, expected in plan(recorded["block"])
    }
    limits = llm.Limits(
        attempts=5,
        rpm=5,
        tpm=25000,
        input_tpm=25000,
        output_tpm=2560,
        tokens=25000,
        timeout=5,
        retries=0,
    )
    rows = []
    for row in recorded["rows"]:
        request, schema, expected = cases[row["probe"]]
        if llm.wire_hash(cap, request, schema) != row["wire_hash"]:
            raise ValueError("Recorded body differs from replay configuration.")
        reply = row["reply"]
        data = {
            "choices": [
                {"message": {"content": reply["content"]}, "finish_reason": reply["finish_reason"]}
            ],
            "usage": reply["usage"],
            "model": reply["observed_model"],
        }
        recorded_reply = llm.Reply(reply["http_status"], data)
        gateway = llm.Gateway(
            cap,
            llm.Quota(limits),
            mode="replay",
            transport=lambda *_, response=recorded_reply: response,
        )
        error = None
        try:
            gateway.call(request, schema)
        except llm.GatewayError as exc:
            error = str(exc)
        rows.append(
            {
                "probe": request.task,
                "replay_error": error,
                "matches_recorded_gateway_error": row["gateway_error"] == error,
                **evaluate_content(reply, schema, expected),
            }
        )
    return {
        "mode": "offline-replay",
        "source": path.name,
        **(
            {"evaluator_version": SLOT_EVALUATOR}
            if recorded["block"].startswith(("strict-slots", "slot-diagnostic"))
            else {}
        ),
        "physical_http_attempts": 0,
        "rows": rows,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "block", choices=("diagnostic", "controls", "revised", "strict-slots", "slot-diagnostic")
    )
    parser.add_argument("--revision")
    parser.add_argument("--permit", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--replay", type=Path)
    parser.add_argument("--wire-bodies", action="store_true")
    args = parser.parse_args()
    cap = capability(
        args.revision or (VERSION if args.block in {"strict-slots", "slot-diagnostic"} else REVISED)
    )
    if args.replay:
        if args.permit or args.wire_bodies or not args.output or args.output.exists():
            parser.error("Replay requires a new --output and no permit or wire export.")
        write_json(args.output, replay(args.replay))
    elif args.permit:
        if not args.output or args.output.exists():
            parser.error("Provide a new --output path for live evidence.")
        live(cap, args.block, args.permit, args.output)
    else:
        rows = requests(cap, args.block)
        report = {
            "block": args.block,
            "model": cap.model,
            "revision_label": cap.revision,
            "attempts": len(rows),
            "reserved_tokens": sum(row["reserved_tokens"] for row in rows),
            "rows": rows,
        }
        if args.wire_bodies:
            report["bodies"] = {
                request.task: llm.wire_bytes(cap, request, schema).decode()
                for request, schema, _ in plan(args.block)
            }
        if args.output:
            write_json(args.output, report)
        else:
            print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
