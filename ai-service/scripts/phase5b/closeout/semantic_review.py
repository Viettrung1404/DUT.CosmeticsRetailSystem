"""Build the reference view and validate assisted human records without running policies."""

import argparse
from collections import Counter
from pathlib import Path
from typing import Literal

from research.dataset import Manifest
from research.oracle import enumerate_domain
from scripts.phase5b.closeout.annotations import review
from scripts.phase5b.closeout.final_audit import FINAL
from scripts.phase5b.closeout.limited_review import (
    RELATIONSHIP,
    Closed,
    Hash,
    Note,
    Resolution,
    Reviewer,
    checksum,
)
from scripts.phase5b.closeout.review import (
    OUT,
    PRIVATE,
    canonical,
    check_integrity,
    read,
    require,
    sha,
    write,
)
from scripts.phase5b.reference import evaluate_world, evidence_state, validate_annotation

PAGE = FINAL / "semantic-review"
DATA = PAGE / "reference-data.js"
VERSION = "phase5b-semantic-review-v1"
FORM_FIELDS = (
    "intent",
    "constraints",
    "budget",
    "terminal",
    "plausibility",
    "ambiguity",
    "diversity",
    "lineage",
)
ASSISTED_AMENDMENT = FINAL / "protocol-amendment-v2.json"


class Judgment(Closed):
    decision: Literal["agree", "change", "disagree", "unsure"]
    note: Note | None


class ReviewExport(Closed):
    schema_version: Literal["phase5b-semantic-review-v1"]
    review_sha256: Hash
    reference_sha256: Hash
    reviewer_id: Reviewer
    relationship: RELATIONSHIP
    disclosure: Note | None
    reference_visible: Literal[True]
    records: dict[str, dict[str, Judgment]]


class ReconciliationExport(Closed):
    schema_version: Literal["phase5b-semantic-reconciliation-v1"]
    export_sha256: Hash
    responsible_id: Reviewer
    decisions: dict[str, Resolution]


def reference_record(data, task, author, spec, item, lineage):
    facts = [evaluate_world(data, task, stage) for stage in (0, 1)]
    validate_annotation(data, task, facts, spec)
    require(facts == author["world_facts"], f"Author fact drift: {task.taskId}")
    for stage, world in enumerate(facts):
        states, optimum = enumerate_domain(data, task, stage=stage)
        require(
            states == {key: row["state"] for key, row in world["baskets"].items()}
            and optimum == set(world["acceptable"]),
            f"Finite oracle drift: {task.taskId}/{stage}",
        )
    entities = {old: opaque for opaque, old in item["entities"].items()}
    baskets = {old: opaque for opaque, old in item["baskets"].items()}
    hard, soft = task.hard, task.soft
    stages = []
    for world in facts:
        stages.append(
            {
                "feasible_d": [baskets[x] for x in world["feasible_d"]],
                "feasible_c": [baskets[x] for x in world["feasible_c"]],
                "optimal_c": [baskets[x] for x in world["acceptable"]],
                "states_d": dict(Counter(row["state"] for row in world["baskets"].values())),
                "states_c": dict(
                    Counter(world["baskets"][key]["state"] for key in task.candidates)
                ),
                "baskets": {
                    baskets[key]: {
                        "state": row["state"],
                        "quote": row["quote_vnd"],
                        "reasons": [
                            [
                                predicate.partition("/")[0],
                                entities.get(predicate.partition("/")[2]),
                                state,
                            ]
                            for predicate, state in row["predicates"].items()
                            if state != "SATISFIED"
                        ],
                    }
                    for key, row in world["baskets"].items()
                },
            }
        )
    t1 = data.worlds[task.snapshots[1]]
    return {
        "goal": task.goal,
        "target": entities.get(task.target),
        "hard": {
            "roles": hard.roles,
            "units": hard.units,
            "required": [entities[k] for k in hard.required],
            "avoid": hard.avoid,
            "coupon": entities.get(hard.coupon),
        },
        "soft": {
            "brand": entities.get(soft.brand),
            "prefer_sku": entities.get(soft.prefer_sku),
            "minimize_price": soft.minimize_price,
        },
        "budget": task.budget.model_dump(mode="json") if task.budget else None,
        "missing_slots": task.answer_gold.split(",") if task.goal == "clarify" else [],
        "terminal": "protocol_denial" if task.protocol else task.expected,
        "protocol_code": str(task.protocol.expected) if task.protocol else None,
        "certificate_scope": author["certificate_scope"],
        "event": task.event.kind,
        "label_state": evidence_state(data, t1, task.target, hard.avoid)
        if task.goal in {"label", "absence"}
        else None,
        "t1_cap": task.t1_remaining_cap,
        "stages": stages,
        "lineage_flags": dict(Counter(row["category"] for row in lineage["findings"])),
    }


def build_reference():
    check_integrity()
    packet = review()
    private = read(PRIVATE / "review-mapping-v2.json")
    mapping = private["review_to_source"]
    require(packet["review_sha256"] == private["review_sha256"], "Wrong review mapping")
    lineage = read(FINAL / "automated-lineage.json")
    require(lineage["review_packet_sha256"] == packet["review_sha256"], "Wrong lineage receipt")
    world = Manifest.model_validate(read(OUT / "held-out-draft.json"))
    tasks = {t.taskId: t for t in world.tasks}
    gold = read(OUT / "gold-annotations.json")
    specs = {f"b5-{row['id']}-r1": row for row in read(OUT / "scenarios.json")}
    rows = {}
    for case in packet["records"]:
        review_id = case["review_id"]
        item = mapping[review_id]
        task = tasks[item["task_id"]]
        rows[review_id] = reference_record(
            world,
            task,
            gold[task.taskId],
            specs[task.taskId],
            item,
            lineage["families"][task.familyId],
        )
    body = {
        "version": VERSION,
        "review_sha256": packet["review_sha256"],
        "review_order": list(rows),
        "selection_seed": private["selection_seed"],
        "fields": list(FORM_FIELDS),
        "records": rows,
    }
    return {**body, "reference_sha256": sha(canonical(body))}


def bundle_bytes(reference):
    return b"window.GLOWUP_REFERENCE = " + canonical(reference) + b";\n"


def load_export(path, reference):
    export = ReviewExport.model_validate(read(path))
    require(
        export.review_sha256 == reference["review_sha256"]
        and export.reference_sha256 == reference["reference_sha256"],
        "Review packet or reference fingerprint mismatch",
    )
    require(
        export.records.keys() == set(reference["review_order"]),
        "Review must cover exactly the selected cases",
    )
    for key, fields in export.records.items():
        require(fields.keys() == set(FORM_FIELDS), f"Incomplete review fields: {key}")
        for name, judgment in fields.items():
            require(judgment.decision == "agree" or judgment.note, f"Missing reason: {key}/{name}")
    return export


def discrepancy_report(export, reference):
    return {
        f"{review_id}/{field}": {
            "review_id": review_id,
            "field": field,
            **judgment.model_dump(),
            "reference": reference["records"][review_id],
        }
        for review_id, fields in export.records.items()
        for field, judgment in fields.items()
        if judgment.decision != "agree"
    }


def verify_resolutions(path, export_path, issues):
    record = ReconciliationExport.model_validate(read(path))
    require(
        record.export_sha256 == checksum(export_path), "Reconciliation export fingerprint mismatch"
    )
    require(record.decisions.keys() == issues.keys(), "Missing or unknown discrepancy decisions")
    for key, decision in record.decisions.items():
        require(
            decision.disposition == "retain_reference"
            and decision.classification != "unresolved_semantic_disagreement",
            f"Unresolved disagreement or revised benchmark required: {key}",
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("build-reference")
    inspect = commands.add_parser("inspect-export")
    inspect.add_argument("export", type=Path)
    inspect.add_argument("--output", type=Path, required=True)
    inspect.add_argument("--reconciliation", type=Path)
    args = parser.parse_args()
    reference = build_reference()
    if args.action == "build-reference":
        DATA.parent.mkdir(exist_ok=True)
        DATA.write_bytes(bundle_bytes(reference))
        print(reference["reference_sha256"])
    else:
        export = load_export(args.export, reference)
        issues = discrepancy_report(export, reference)
        if args.reconciliation:
            verify_resolutions(args.reconciliation, args.export, issues)
        write(
            args.output,
            {
                "reviewer_id": export.reviewer_id,
                "relationship": export.relationship,
                "disclosure": export.disclosure,
                "export_sha256": checksum(args.export),
                "reference_sha256": reference["reference_sha256"],
                "discrepancies": issues,
                "reconciliation_validated": args.reconciliation is not None,
                "inter_rater_reliability": "not_applicable",
                "cohens_kappa": "not_applicable",
            },
        )


if __name__ == "__main__":
    main()
