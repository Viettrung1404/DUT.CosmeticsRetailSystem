"""Validate independent review exports and prepare agreement/adjudication offline."""

import argparse
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from scripts.phase5b.closeout.review import (
    OUT,
    PACK,
    VERSION,
    canonical,
    check_integrity,
    read,
    require,
    sha,
    write,
)

Id = Annotated[str, StringConstraints(pattern=r"^[A-Z]-[0-9a-f]{12}$")]
Hash = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Reviewer = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{2,47}$")]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
Count = Annotated[int, Field(ge=0, le=1_000_000_000)]
Slot = Literal[
    "role",
    "budget",
    "amount",
    "tolerance",
    "quantity",
    "sku",
    "store",
    "coupon",
    "ingredient",
    "order",
    "authorization",
    "other",
]
Status = Literal[
    "verified",
    "needs_input",
    "insufficient_evidence",
    "no_match_within_candidates",
    "proven_infeasible_in_domain",
    "budget_exhausted",
    "unavailable",
    "protocol_denial",
]
Truth = Literal["SATISFIED", "VIOLATED", "UNKNOWN"]
Goal = Literal["basket", "label", "absence", "tracking", "eligibility", "clarify", "protocol"]


class Closed(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Role(Closed):
    name: Note
    quantity: Annotated[int, Field(gt=0, le=1000)]


class Hard(Closed):
    roles: list[Role]
    units: Annotated[int, Field(gt=0, le=1000)] | None
    required_skus: list[Id]
    avoid: Note | None
    coupon: Id | None
    store: Id | None


class Soft(Closed):
    brand: Id | None
    prefer_sku: Id | None
    minimize_price: bool
    notes: Note | None


class Budget(Closed):
    operator: Literal["LT", "LE", "APPROX", "SOFT"]
    amount: Count
    tolerance: Count | None

    @model_validator(mode="after")
    def valid_tolerance(self):
        require(self.operator == "APPROX" or self.tolerance is None, "Tolerance requires APPROX")
        return self


class Predicate(Closed):
    basket: Id | None
    predicate: Literal[
        "store",
        "roles",
        "units",
        "required",
        "stock",
        "active",
        "ingredient",
        "coupon",
        "budget",
        "source",
        "authorization",
        "other",
    ]
    sku: Id | None
    state: Truth
    evidence: Note


class Annotation(Closed):
    review_id: Id
    goal: Goal
    target: Id | None
    hard: Hard
    soft: Soft
    budget: Budget | None
    missing_slots: list[Slot]
    predicates: list[Predicate]
    feasible_d: list[Id]
    feasible_c: list[Id]
    optimal_c: list[Id]
    reference_status: Status
    protocol_code: Literal["401", "403", "404", "local_refusal", "out_of_scope"] | None
    required_evidence: Note
    certificate_scope: Literal["C", "D"] | None
    authorization_privacy: Note
    notes: Note | None
    reviewed: Literal[True]


class Export(Closed):
    schema_version: Literal["phase5b-annotation-export-v1"]
    review_version: Literal["phase5b-blind-review-v2"]
    review_sha256: Hash
    annotator_id: Reviewer
    records: list[Annotation]


class Decision(Closed):
    outcome: Literal["retain_draft", "revision_required"]
    rationale: Note


class Adjudication(Closed):
    review_sha256: Hash
    export_sha256: list[Hash]
    adjudicator_id: Reviewer
    gold_review: dict[Id, Literal["retain_draft", "revision_required"]]
    decisions: dict[Id, Decision]


class LineageReview(Closed):
    benchmark_sha256: Hash
    reviewer_id: Reviewer
    family_decisions: dict[str, Literal["accepted", "revision_required"]]
    notes: Note


def review():
    packet = read(PACK / "blind-review-v2.json")
    body = {k: v for k, v in packet.items() if k != "review_sha256"}
    require(
        packet["review_version"] == VERSION and sha(canonical(body)) == packet["review_sha256"],
        "Review packet checksum mismatch",
    )
    return packet


def unique(values, name):
    require(len(set(values)) == len(values), f"Duplicate {name}")
    return set(values)


def validate_record(record, case):
    task = case["task"]
    skus = set(case["variants"])
    brands = {p["brand"] for p in case["products"].values()}
    coupons = {k for w in case["worlds"] for k in w["coupon_owner"]}
    coupons |= {k.split("@", 1)[1] for w in case["worlds"] for k in w["quotes"] if "@" in k}
    require(record.review_id == case["review_id"], "Wrong review ID")
    require(
        record.target is None or record.target == task["target"] or record.target in skus,
        "Invalid target reference",
    )
    require(
        record.hard.store is None or record.hard.store in case["store_kinds"], "Invalid store ref"
    )
    require(record.hard.coupon is None or record.hard.coupon in coupons, "Invalid coupon ref")
    require(record.soft.brand is None or record.soft.brand in brands, "Invalid brand ref")
    require(
        record.soft.prefer_sku is None or record.soft.prefer_sku in skus,
        "Invalid preferred SKU ref",
    )
    # Utterances can request an unavailable role. Keep that observation representable.
    unique([r.name.casefold() for r in record.hard.roles], "role")
    require(unique(record.hard.required_skus, "required SKU") <= skus, "Invalid required SKU ref")
    domain, candidates = set(task["domain"]), set(task["candidates"])
    feasible_d = unique(record.feasible_d, "feasible D basket")
    feasible_c = unique(record.feasible_c, "feasible C basket")
    optimal_c = unique(record.optimal_c, "optimal C basket")
    require(
        feasible_d <= domain and feasible_d & candidates == feasible_c and optimal_c <= feasible_c,
        "Inconsistent D/C/optimal witness references",
    )
    unique(record.missing_slots, "missing slot")
    if record.goal == "clarify":
        require(record.missing_slots, "Clarification needs an explicit missing-slot entry")
    seen = unique(
        [(p.basket, p.predicate, p.sku) for p in record.predicates], "predicate reference"
    )
    for basket, _, sku in seen:
        require(
            (basket is None or basket in domain) and (sku is None or sku in skus),
            "Invalid predicate reference",
        )
    require(record.predicates, "At least one predicate review is required")
    if record.goal == "basket":
        require(domain <= {p.basket for p in record.predicates}, "Review every declared basket")
    require(
        (record.reference_status == "protocol_denial") == (record.protocol_code is not None),
        "Protocol status and code must be used together",
    )
    scopes = {"no_match_within_candidates": "C", "proven_infeasible_in_domain": "D"}
    require(
        record.certificate_scope == scopes.get(record.reference_status),
        "Certificate scope does not match terminal category",
    )


def load_export(path, packet):
    export = Export.model_validate(read(path))
    require(export.review_sha256 == packet["review_sha256"], "Wrong review version or fingerprint")
    cases = {case["review_id"]: case for case in packet["records"]}
    require(
        unique([r.review_id for r in export.records], "review record") == cases.keys(),
        "Review export is incomplete or contains unknown cases",
    )
    for record in export.records:
        try:
            validate_record(record, cases[record.review_id])
        except ValueError as exc:
            raise ValueError(f"{record.review_id}: {exc}") from exc
    return export


def pair(paths, packet):
    exports = [load_export(p, packet) for p in paths]
    require(len(exports) == 2, "Supply exactly two independent annotation exports")
    require(
        exports[0].annotator_id.casefold() != exports[1].annotator_id.casefold(),
        "Duplicate annotator ID",
    )
    return exports


def agreement(left, right):
    other = {row.review_id: row for row in right.records}
    rows = [(row, other[row.review_id]) for row in left.records]
    size = len(rows)
    require(size > 0 and size == len(other), "Empty or unpaired annotation records")
    status = sum(a.reference_status == b.reference_status for a, b in rows)
    marginals = {r.reference_status for pair in rows for r in pair}
    expected = (
        sum(
            sum(a.reference_status == s for a, _ in rows)
            * sum(b.reference_status == s for _, b in rows)
            for s in marginals
        )
        / size**2
    )

    def role_key(hard):
        return sorted((r.name.casefold(), r.quantity) for r in hard.roles)

    def hard_fields(row):
        return {
            **row.hard.model_dump(),
            "roles": role_key(row.hard),
            "required_skus": sorted(row.hard.required_skus),
        }

    agreed_hard_fields = {
        key: sum(hard_fields(a)[key] == hard_fields(b)[key] for a, b in rows)
        for key in hard_fields(rows[0][0])
    }
    disagreements = {}
    for a, b in rows:
        checks = {
            "goal": a.goal == b.goal,
            "target": a.target == b.target,
            "reference_status": a.reference_status == b.reference_status,
            "protocol_code": a.protocol_code == b.protocol_code,
            "hard_slots": hard_fields(a) == hard_fields(b),
            "soft_preferences": a.soft == b.soft,
            "budget": a.budget == b.budget,
            "budget_operator": (a.budget.operator if a.budget else None)
            == (b.budget.operator if b.budget else None),
        }
        for field in ("feasible_d", "feasible_c", "optimal_c", "missing_slots"):
            checks[field] = set(getattr(a, field)) == set(getattr(b, field))
        checks["predicate_states"] = {
            (p.basket, p.predicate, p.sku): p.state for p in a.predicates
        } == {(p.basket, p.predicate, p.sku): p.state for p in b.predicates}
        checks["certificate_scope"] = a.certificate_scope == b.certificate_scope
        checks["required_evidence"] = a.required_evidence == b.required_evidence
        checks["authorization_privacy"] = a.authorization_privacy == b.authorization_privacy
        if differences := [key for key, matches in checks.items() if not matches]:
            disagreements[a.review_id] = differences
    return {
        "review_sha256": left.review_sha256,
        "annotators": [left.annotator_id, right.annotator_id],
        "cases": size,
        "reference_status_matches": status,
        "raw_agreement_reference_status": status / size,
        "cohens_kappa_reference_status": (status / size - expected) / (1 - expected)
        if expected < 1
        else None,
        "kappa_note": "Undefined when expected agreement is 1" if expected == 1 else None,
        "hard_exact_matches": sum(hard_fields(a) == hard_fields(b) for a, b in rows),
        "hard_field_matches": agreed_hard_fields,
        "disagreement_counts": {
            k: sum(k in values for values in disagreements.values())
            for k in ("budget_operator", "feasible_d", "feasible_c", "optimal_c", "missing_slots")
        },
        "disagreements": disagreements,
    }


def seal_check(paths, exports, report, adjudication_path, lineage_path):
    evidence = check_integrity()
    adjudication = Adjudication.model_validate(read(adjudication_path))
    require(
        adjudication.review_sha256 == report["review_sha256"]
        and adjudication.export_sha256 == [sha(path.read_bytes()) for path in paths],
        "Adjudication must identify both exact submitted files in order",
    )
    require(
        adjudication.adjudicator_id.casefold() not in {e.annotator_id.casefold() for e in exports},
        "Adjudicator must be independent of annotators",
    )
    require(
        set(adjudication.decisions) == set(report["disagreements"]), "Unresolved adjudication cases"
    )
    require(
        set(adjudication.gold_review) == {row.review_id for row in exports[0].records}
        and all(v == "retain_draft" for v in adjudication.gold_review.values()),
        "Adjudicator must review every case against draft gold, including annotator agreements",
    )
    require(
        all(value.outcome == "retain_draft" for value in adjudication.decisions.values()),
        "Revision needed before seal readiness",
    )
    lineage = LineageReview.model_validate(read(lineage_path))
    expected_families = set(read(OUT / "lineage.json")["families"])
    require(
        lineage.benchmark_sha256 == evidence["benchmark_sha256"]
        and set(lineage.family_decisions) == expected_families
        and all(d == "accepted" for d in lineage.family_decisions.values()),
        "Human lineage review must cover the exact 108 families and resolve all concerns",
    )
    return {
        "seal_readiness": "eligible_for_manual_signoff",
        "sealed": False,
        "benchmark_sha256": lineage.benchmark_sha256,
        "review_sha256": report["review_sha256"],
        "annotation_exports_sha256": adjudication.export_sha256,
        "adjudication_sha256": sha(adjudication_path.read_bytes()),
        "lineage_review_sha256": sha(lineage_path.read_bytes()),
        "formal_admission_created": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("schema")
    check = sub.add_parser("validate")
    check.add_argument("export", type=Path)
    for mode in ("agreement", "seal-check"):
        both = sub.add_parser(mode)
        both.add_argument("exports", type=Path, nargs=2)
        both.add_argument("--output", type=Path)
        if mode == "seal-check":
            both.add_argument("--adjudication", type=Path, required=True)
            both.add_argument("--lineage-review", type=Path, required=True)
    args = parser.parse_args()
    if args.mode == "schema":
        write(PACK / "annotation-export.schema.json", Export.model_json_schema())
        return
    packet = review()
    if args.mode == "validate":
        result = load_export(args.export, packet)
        print(f"Validated {len(result.records)}/{len(packet['records'])} records")
        return
    exports = pair(args.exports, packet)
    report = agreement(*exports)
    report["export_sha256"] = [sha(path.read_bytes()) for path in args.exports]
    if args.mode == "seal-check":
        report = seal_check(args.exports, exports, report, args.adjudication, args.lineage_review)
    if args.output:
        write(args.output, report)
    else:
        print(canonical(report).decode())


if __name__ == "__main__":
    main()
