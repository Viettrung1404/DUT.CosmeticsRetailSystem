"""Audit the existing benchmark as data. This module has no policy dispatch entrypoint."""

import argparse
from pathlib import Path

from scripts.phase5b.closeout.review import (
    OUT,
    PACK,
    PRIVATE,
    REPO,
    check_integrity,
    read,
    require,
    sha,
    write,
)
from scripts.phase5b.escrow import CANDIDATE, PARENT, verify_snapshot
from scripts.phase5b.reference import evaluate_world


def inspect():
    from research.dataset import Manifest
    from research.gate_b_freeze import LOCK as freeze_path
    from research.oracle import enumerate_domain
    from research.phase5_lock import inventory

    integrity = check_integrity()
    archive = OUT / "offline-candidate-v2.zip"
    escrow_receipt = read(OUT / "offline-candidate-v2.json")
    require(sha(archive.read_bytes()) == escrow_receipt["zip_sha256"], "Snapshot digest mismatch")
    locked = verify_snapshot(archive)
    require(
        len(locked["sources"]) == 71
        and len(locked["artifacts"]) == 34
        and len(integrity["entrypoints"]) == 20,
        "Unexpected lock inventory",
    )
    current = inventory()
    drift = sorted(
        k
        for k in current.keys() | locked["sources"].keys()
        if current.get(k) != locked["sources"].get(k)
    )
    require(read(REPO / PARENT / "formal-admissions.json") == [], "Formal registry opened")
    freeze = read(freeze_path)
    handoff = read(REPO / PARENT / "gate-b-freeze-handoff.json")
    require(
        freeze["freeze_sha256"]
        == handoff["gate_b_freeze"]["freeze_sha256"]
        == "f88c9eaad85c47642ee36fb23c58bb4030e8b3bbcd73e865b038825bbe3ba4ed"
        and sha(freeze_path.read_bytes()) == handoff["gate_b_freeze"]["sha256"],
        "Gate B freeze drift",
    )
    for path, checksum in freeze["provenance_sha256"].items():
        require(sha((REPO / path).read_bytes()) == checksum, f"Gate B evidence drift: {path}")

    data = Manifest.model_validate(read(OUT / "held-out-draft.json"))
    gold = read(OUT / "gold-annotations.json")
    cases = [task for task in data.tasks if task.goal == "basket"]
    counts = {
        "families": len(data.families),
        "eligible": sum(t.goal != "protocol" for t in data.tasks),
        "controls": sum(t.goal == "protocol" for t in data.tasks),
        "basket": len(cases),
        "feasible_d": sum(bool(gold[t.taskId]["world_facts"][1]["feasible_d"]) for t in cases),
        "feasible_c": sum(bool(gold[t.taskId]["world_facts"][1]["feasible_c"]) for t in cases),
    }
    require(tuple(counts.values()) == (108, 96, 12, 84, 64, 53), "Reference counts differ")
    for task in data.tasks:
        for stage in (0, 1):
            ref = evaluate_world(data, task, stage)
            require(ref == gold[task.taskId]["world_facts"][stage], "Independent reference drift")
            states, witnesses = enumerate_domain(data, task, stage=stage)
            require(
                states == {k: v["state"] for k, v in ref["baskets"].items()}
                and witnesses == set(ref["acceptable"]),
                "Oracle finite-scope mismatch",
            )
    lineage = read(OUT / "lineage.json")["leakage_result"]
    require(
        lineage["protocol_structural_groups"] == 5
        and not lineage["historical_eligible_price_rank_matches"]
        and not lineage["held_out_eligible_price_rank_groups"],
        "Lineage audit changed",
    )
    clarify = {t.taskId: t.answer_gold for t in data.tasks if t.goal == "clarify"}
    require(
        len(clarify) == 5 and all(v in {"role", "budget"} for v in clarify.values()),
        "Clarification annotations differ",
    )
    wide = {t.taskId: len(t.candidates) for t in data.tasks if len(t.candidates) > 4}
    require(len(wide) == 3 and set(wide.values()) == {5}, "Candidate width differs")
    require(all(not t.adaptive_opportunity for t in data.tasks), "Unexpected opportunity labeling")
    review = read(PACK / "blind-review-v2.json")
    reverse = read(PRIVATE / "review-mapping-v2.json")
    require(
        review["review_sha256"] == reverse["review_sha256"] and len(review["records"]) == 27,
        "Review packet scope differs",
    )
    return {
        "BENCHMARK_BUILT": True,
        "AUTOMATED_VALIDATION_PASS": True,
        "ANNOTATION_TOOL_READY": True,
        "HUMAN_REVIEW_COMPLETE": False,
        "BENCHMARK_SEALED": False,
        "FORMAL_EVALUATION_READY": False,
        "policy_runs_on_benchmark": 0,
        "live_requests": 0,
        "benchmark_source_sha256": integrity["benchmark_sha256"],
        "benchmark_runtime_ids_changed": False,
        "offline_candidate_sha256": CANDIDATE,
        "source_paths_verified": 71,
        "artifact_references_verified": 34,
        "benchmark_integrity_entries_verified": 20,
        "checkout_source_drift": drift,
        "gate_b_freeze_sha256": freeze["freeze_sha256"],
        "gate_b_status": "closed_pass_development",
        "integrated_block_l": "blocked",
        "counts": counts,
        "independent_finite_world_checks": 216,
        "protocol_structural_groups": lineage["protocol_structural_groups"],
        "clarification_gold_missing_slots": clarify,
        "declared_c_above_retrieval_k": wide,
        "block_v_uses_full_declared_c": True,
        "adaptive_opportunity": "unannotated; false is an evaluator/trace compatibility placeholder",
        "review": {
            "sha256": review["review_sha256"],
            "cases": 27,
            "selection_seed": reverse["selection_seed"],
        },
        "agreement": None,
        "adjudication": None,
        "human_lineage_review": None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    report = inspect()
    if args.output:
        write(args.output, report)
    print(report["counts"], len(report["checkout_source_drift"]), "checkout drift paths")


if __name__ == "__main__":
    main()
