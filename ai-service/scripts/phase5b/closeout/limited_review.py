"""Import one actual human review and check documented reference reconciliation."""

import argparse
from collections import defaultdict
from pathlib import Path
from typing import Literal

from research.dataset import Manifest
from research.oracle import enumerate_domain
from scripts.phase5b.closeout.annotations import Closed, Hash, Note, Reviewer, load_export, review
from scripts.phase5b.closeout.final_audit import FINAL
from scripts.phase5b.closeout.review import OUT, PRIVATE, canonical, read, require, sha, write
from scripts.phase5b.reference import evaluate_world, evidence_state

RELATIONSHIP = Literal["project_owner", "benchmark_author", "team_member", "external_reviewer"]
CATEGORY = Literal[
    "annotation_error",
    "ambiguous_utterance",
    "invalid_fixture",
    "reference_checker_defect",
    "oracle_limitation",
    "unresolved_semantic_disagreement",
]


class Declaration(Closed):
    reviewer_id: Reviewer
    relationship: list[RELATIONSHIP]
    export_sha256: Hash
    reviewed_without_gold_or_outcomes: Literal[True]
    disclosure: Note


class Resolution(Closed):
    classification: CATEGORY
    disposition: Literal["retain_reference", "revision_required", "unresolved"]
    evidence: Note
    rationale: Note


class Reconciliation(Closed):
    report_sha256: Hash
    responsible_id: Reviewer
    case_checks: dict[str, Note]
    decisions: dict[str, Resolution]


class LineageDecision(Closed):
    known_provenance: Note
    paraphrase_or_duplicate: Note
    structural_overlap: Note
    semantic_intent: Note
    evidence: Note
    disposition: Literal["accepted", "revision_required", "unresolved"]


class HumanLineage(Closed):
    automated_lineage_sha256: Hash
    reviewer_id: Reviewer
    family_decisions: dict[str, LineageDecision]


def checksum(path):
    return sha(path.read_bytes())


def compare(records, mapping, data, gold, cases):
    tasks = {t.taskId: t for t in data.tasks}
    summary = defaultdict(lambda: {"matches": 0, "compared": 0})
    differences, case_facts, manual_predicates = {}, {}, []
    for r in records:
        item = mapping[r.review_id]
        entities, baskets = item["entities"], item["baskets"]
        task = tasks[item["task_id"]]
        author = gold[task.taskId]
        t1 = data.worlds[task.snapshots[1]]
        finite = evaluate_world(data, task, 1)
        states, optimal = enumerate_domain(data, task, stage=1)
        require(
            finite == author["world_facts"][1]
            and states == {k: row["state"] for k, row in finite["baskets"].items()}
            and optimal == set(finite["acceptable"]),
            f"Reference validation mismatch for {r.review_id}",
        )
        evidence = {
            "utterance": cases[r.review_id]["task"]["utterance"],
            "author_rationale": author["author_rationale"],
            "author_answer_key": task.answer_gold,
            "author_required_evidence": author["terminal_evidence"],
            "author_authorization_privacy": author["authorization_and_privacy"],
            "reviewer_required_evidence": r.required_evidence,
            "reviewer_authorization_privacy": r.authorization_privacy,
            "reviewer_notes": r.notes,
            "independent_finite_t1": finite,
            "oracle_finite_t1": {"states": states, "optimal_c": sorted(optimal)},
            "source_facts_t1": {
                "directory": t1.directory,
                "faults": [f.model_dump(mode="json") for f in t1.faults],
                "protocol_owner": data.orders[task.target].owner
                if task.target in data.orders
                else None,
                "principal": task.principal,
                "store": task.store,
                "t1_remaining_cap": task.t1_remaining_cap,
            },
        }
        case_facts[r.review_id] = evidence

        def field(name, human, reference, metric=None, *, review_id=r.review_id):
            slot = summary[metric or name]
            slot["compared"] += 1
            slot["matches"] += human == reference
            if human != reference:
                differences[f"{review_id}/{name}"] = {
                    "review_id": review_id,
                    "field": name,
                    "human_finding": human,
                    "reference_annotation": reference,
                    "factual_evidence": f"case_facts/{review_id}",
                    "classification": "unresolved_semantic_disagreement",
                    "proposed_resolution": "Open. Verify against utterance, scope and factual evidence; record a human disposition.",
                }

        def entity(key, aliases=entities):
            return aliases.get(key, key)

        hard = {
            "roles": {row.name.strip().casefold(): row.quantity for row in r.hard.roles},
            "units": r.hard.units,
            "required": sorted(entity(k) for k in r.hard.required_skus),
            "avoid": r.hard.avoid.casefold() if r.hard.avoid else None,
            "coupon": entity(r.hard.coupon),
        }
        expected_hard = {
            "roles": {role.casefold(): count for role, count in task.hard.roles.items()},
            "units": task.hard.units,
            "required": sorted(task.hard.required),
            "avoid": task.hard.avoid.casefold() if task.hard.avoid else None,
            "coupon": task.hard.coupon,
        }
        field("hard_slots", hard, expected_hard)
        field("goal", r.goal, task.goal)
        field("target", entity(r.target), task.target or None)
        field("store_scope", entity(r.hard.store), task.store if task.goal == "basket" else None)
        field("soft_brand", entity(r.soft.brand), task.soft.brand)
        field("soft_sku", entity(r.soft.prefer_sku), task.soft.prefer_sku)
        field("minimize_price", r.soft.minimize_price, task.soft.minimize_price)
        field(
            "budget_operator",
            r.budget.operator if r.budget else None,
            task.budget.op if task.budget else None,
        )
        field(
            "budget_amount",
            r.budget.amount if r.budget else None,
            task.budget.amount if task.budget else None,
        )
        field(
            "budget_tolerance",
            r.budget.tolerance if r.budget else None,
            task.budget.tolerance if task.budget else None,
        )
        field(
            "missing_slots",
            sorted(r.missing_slots),
            sorted(task.answer_gold.split(",")) if task.goal == "clarify" else [],
        )
        field(
            "expected_terminal",
            r.reference_status,
            "protocol_denial" if task.protocol else task.expected,
        )
        field(
            "protocol_code", r.protocol_code, str(task.protocol.expected) if task.protocol else None
        )
        field("certificate_scope", r.certificate_scope, author["certificate_scope"])
        field("feasible_d", sorted(baskets[k] for k in r.feasible_d), finite["feasible_d"])
        field("feasible_c", sorted(baskets[k] for k in r.feasible_c), finite["feasible_c"])
        field("optimal_c", sorted(baskets[k] for k in r.optimal_c), finite["acceptable"])
        for index, predicate in enumerate(r.predicates):
            state = None
            if predicate.basket:
                name = predicate.predicate
                ref_predicates = finite["baskets"][baskets[predicate.basket]]["predicates"]
                state = ref_predicates.get(
                    f"{name}/{entity(predicate.sku)}" if predicate.sku else name
                )
            elif (
                predicate.predicate == "ingredient"
                and task.goal in {"label", "absence"}
                and entity(predicate.sku) in (None, task.target)
            ):
                state = evidence_state(data, t1, task.target, task.hard.avoid)
            if state is None:
                manual_predicates.append(
                    {
                        "review_id": r.review_id,
                        "predicate": predicate.model_dump(),
                        "reason": "No matching canonical finite-domain predicate; review evidence manually.",
                    }
                )
            else:
                field(
                    f"predicate_{index}", predicate.state, state, f"predicate/{predicate.predicate}"
                )
    return {
        "descriptive_human_to_reference": {
            key: {**counts, "raw_agreement": counts["matches"] / counts["compared"]}
            for key, counts in sorted(summary.items())
        },
        "inter_rater_reliability": "not_applicable",
        "cohens_kappa": "not_applicable",
        "discrepancies": differences,
        "case_facts": case_facts,
        "manual_predicate_checks": manual_predicates,
    }


def import_review(export_path, declaration_path):
    packet = review()
    export = load_export(export_path, packet)
    declaration = Declaration.model_validate(read(declaration_path))
    require(
        declaration.export_sha256 == checksum(export_path)
        and declaration.reviewer_id == export.annotator_id,
        "Human declaration does not bind the original export and reviewer ID",
    )
    require(
        declaration.relationship
        and len(set(declaration.relationship)) == len(declaration.relationship),
        "Declare reviewer relationship(s)",
    )
    require(
        "external_reviewer" not in declaration.relationship or len(declaration.relationship) == 1,
        "External cannot be combined with an internal relationship",
    )
    mapping = read(PRIVATE / "review-mapping-v2.json")
    require(mapping["review_sha256"] == packet["review_sha256"], "Review mapping mismatch")
    data = Manifest.model_validate(read(OUT / "held-out-draft.json"))
    return {
        "version": "phase5b-single-review-comparison-v1",
        "review_sha256": packet["review_sha256"],
        "benchmark_sha256": mapping["benchmark_sha256"],
        "declaration_sha256": checksum(declaration_path),
        "declaration": declaration.model_dump(),
        "potential_reviewer_bias": "Disclose author/owner or team involvement; one human review cannot estimate inter-rater reliability.",
        **compare(
            export.records,
            mapping["review_to_source"],
            data,
            read(OUT / "gold-annotations.json"),
            {case["review_id"]: case for case in packet["records"]},
        ),
    }


def verify_reconciliation(report, record):
    require(
        record.report_sha256 == sha(canonical(report)), "Reconciliation report fingerprint mismatch"
    )
    require(
        set(record.case_checks) == report["case_facts"].keys(),
        "Review all sampled cases against facts and gold",
    )
    require(
        set(record.decisions) == report["discrepancies"].keys(),
        "Reconciliation missing discrepancy decisions or has unknown keys",
    )
    for key, decision in record.decisions.items():
        require(
            decision.disposition == "retain_reference"
            and decision.classification != "unresolved_semantic_disagreement",
            f"Unresolved discrepancy or revision required: {key}",
        )


def verify_lineage(audit, record, audit_sha):
    require(audit_sha == record.automated_lineage_sha256, "Lineage review fingerprint mismatch")
    require(
        set(record.family_decisions) == set(audit["human_follow_up_required"]),
        "Human lineage review missing sampled or flagged families",
    )
    for key, decision in record.family_decisions.items():
        require(
            decision.disposition == "accepted", f"Unresolved lineage or revision required: {key}"
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    compare_args = commands.add_parser("compare")
    compare_args.add_argument("export", type=Path)
    compare_args.add_argument("--declaration", type=Path, required=True)
    compare_args.add_argument("--output", type=Path, required=True)
    compare_args.add_argument("--form", type=Path)
    lineage_args = commands.add_parser("lineage-scope")
    lineage_args.add_argument("--output", type=Path, required=True)
    lineage_args.add_argument("--form", type=Path)
    lineage_args.add_argument(
        "--outside-sample",
        action="store_true",
        help="Only flagged families outside the assisted review sample",
    )
    args = parser.parse_args()
    if args.action == "compare":
        report = import_review(args.export, args.declaration)
        write(args.output, report)
        fingerprint = sha(canonical(report))
        if args.form:
            write(
                args.form,
                {
                    "report_sha256": fingerprint,
                    "responsible_id": None,
                    "case_checks": dict.fromkeys(report["case_facts"]),
                    "decisions": {
                        key: dict.fromkeys(Resolution.model_fields)
                        for key in report["discrepancies"]
                    },
                },
            )
        print("Report fingerprint (canonical JSON)", fingerprint)
    else:
        path = FINAL / "automated-lineage.json"
        audit = read(path)
        families = {
            key: audit["families"][key]
            for key in audit["human_follow_up_required"]
            if not args.outside_sample or not audit["families"][key]["review_id"]
        }
        write(
            args.output,
            {
                "automated_lineage_sha256": checksum(path),
                "families_to_review": families,
            },
        )
        if args.form:
            write(
                args.form,
                {
                    "automated_lineage_sha256": checksum(path),
                    "reviewer_id": None,
                    "family_decisions": {
                        key: dict.fromkeys(LineageDecision.model_fields) for key in families
                    },
                },
            )


if __name__ == "__main__":
    main()
