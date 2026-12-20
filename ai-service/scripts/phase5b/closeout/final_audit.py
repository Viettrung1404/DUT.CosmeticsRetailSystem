"""Read-only Phase 5B validation and lineage screening. No policy dispatch."""

import argparse
import importlib
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

from research.dataset import Manifest
from research.phase5_inputs import near_duplicate, shingles, text_key
from scripts.phase5b.closeout.annotations import review
from scripts.phase5b.closeout.audit import inspect
from scripts.phase5b.closeout.review import OUT, PRIVATE, REPO, build_packet, read, require, write
from scripts.phase5b.closeout.setup import ref
from scripts.phase5b.escrow import verify_snapshot
from scripts.phase5b.reference import evaluate_world

FINAL = OUT / "finalization"
TOOLS = REPO / "ai-service/scripts/phase5b"


def corpus(lock):
    # The historical entrypoint uses sibling imports when run as a script.
    sys.path.insert(0, str(TOOLS))
    try:
        return importlib.import_module("benchmark").prior_corpus(lock)
    finally:
        sys.path.pop(0)


def intent(task):
    return (
        task.goal,
        tuple(sorted((text_key(role), n) for role, n in task.hard.roles.items())),
        task.hard.units,
        len(task.hard.required),
        bool(task.hard.avoid),
        bool(task.hard.coupon),
        task.budget.op if task.budget else None,
    )


def tokens(value):
    return set(text_key(re.sub(r"\b[\w-]*\d[\w-]*\b", " ", value)))


def witnesses(data, task):
    report = evaluate_world(data, task, 1)
    return {
        tuple(sorted((item.sku, item.quantity) for item in data.baskets[key].items))
        for key in report["feasible_d"]
    }


def screen(data, prior, historical_text, recorded, sample):
    """Transparent flags for human follow-up, never a case filter or independence proof."""
    by_task = {t.taskId: t.familyId for t in data.tasks}
    findings = defaultdict(set)

    def add(task, category, other):
        findings[by_task[task]].add((category, other))

    def relate(left, right, category):
        add(left, category, right)
        if right in by_task:
            add(right, category, left)

    for row in recorded["protocol_contract_recurrence"]:
        for other in row["history"]:
            relate(row["task"], other, "shared_template_lineage")
    for left, right in recorded["held_out_protocol_equivalent_pairs"]:
        relate(left, right, "structural_similarity")
    for row in recorded["historical_eligible_price_rank_matches"]:
        for other in row["history"]:
            relate(row["task"], other, "structural_similarity")

    intent_index, witness_index = defaultdict(dict), defaultdict(set)
    text_index = {(name, text_key(text)) for name, text in historical_text}
    for fixture in (*prior, data):
        for task in fixture.tasks:
            intent_index[intent(task)][task.taskId] = tokens(task.utterance)
            for witness in witnesses(fixture, task):
                witness_index[witness].add(task.taskId)
    text_index.update((t.taskId, text_key(t.utterance)) for t in data.tasks)
    gram_index = [(label, words, shingles(words)) for label, words in sorted(text_index)]
    for task in data.tasks:
        label, words, content = task.taskId, text_key(task.utterance), tokens(task.utterance)
        for other, prior_words, prior_grams in gram_index:
            if other == label:
                continue
            if words == prior_words:
                relate(label, other, "exact_duplicate")
            elif near_duplicate(shingles(words), prior_grams):
                relate(label, other, "lexical_near_duplicate")
        for other, prior_words in intent_index[intent(task)].items():
            overlap = len(content & prior_words)
            if other != label and overlap >= 6 and 4 * overlap >= 3 * len(content | prior_words):
                relate(label, other, "semantic_similarity_screen")
        for witness in witnesses(data, task):
            for other in witness_index[witness] - {label}:
                relate(label, other, "witness_recurrence")

    metadata = read(OUT / "lineage.json")["families"]
    from scripts.phase5b.escrow import canonical, digest

    authored = {f"b5-{s['id']}-r1": s for s in read(OUT / "scenarios.json")}
    for task in data.tasks:
        lineage = metadata[task.familyId]
        spec = authored.get(task.taskId)
        if (
            not spec
            or task.provenance not in lineage["lineage"]
            or digest(canonical(spec)) != lineage["scenario_spec_sha256"]
        ):
            add(task.taskId, "unresolved_provenance", "authored scenario linkage")
    rows = {
        family: {
            "review_id": sample.get(family),
            "provenance": meta["lineage"],
            "generator_revision": meta["generator_revision"],
            "task_id": meta["representative"],
            "stratum": meta["stratum"],
            "findings": [
                {"category": kind, "related": other} for kind, other in sorted(findings[family])
            ],
        }
        for family, meta in metadata.items()
    }
    return rows, sorted(set(sample) | {f for f, row in rows.items() if row["findings"]})


def run_audit():
    baseline = inspect()
    lock = verify_snapshot(OUT / "offline-candidate-v2.zip")
    historical = subprocess.run(
        [
            sys.executable,
            "-IB",
            "-c",
            "import runpy,sys; sys.path[:0]=sys.argv[1:3]; script=sys.argv.pop(); del sys.argv[1:]; runpy.run_path(script, run_name='__main__')",
            str(TOOLS),
            str(REPO / "ai-service"),
            str(TOOLS / "benchmark.py"),
        ],
        cwd=REPO / "ai-service",
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    require(historical.returncode == 0, f"Historical validator failed: {historical.stderr}")
    result = json.loads(historical.stdout)
    packet, mapping = build_packet(
        bytes.fromhex(read(PRIVATE / "review-mapping-v2.json")["aliases_secret"])
    )
    require(
        packet == review() and mapping == read(PRIVATE / "review-mapping-v2.json"),
        "Review projection drift",
    )
    data = Manifest.model_validate(read(OUT / "held-out-draft.json"))
    prior, texts, _, coverage = corpus(lock)
    provenance = read(OUT / "lineage.json")
    require(
        coverage == {k: provenance["leakage_coverage"][k] for k in coverage},
        "Historical corpus inventory changed",
    )
    sample = {row["family_id"]: key for key, row in mapping["review_to_source"].items()}
    rows, scope = screen(data, prior, texts, provenance["leakage_result"], sample)
    lineage = {
        "version": "phase5b-automated-lineage-v1",
        "benchmark_sha256": baseline["benchmark_source_sha256"],
        "historical_inventory": provenance["leakage_coverage"],
        "historical_result": provenance["leakage_result"],
        "scopes": {
            "semantic_similarity_screen": "Same structured intent signature and >= 6 matched content words with Jaccard >= .75; no inference of identity from a flag.",
            "witness_recurrence": "Identical SKU/quantity multiset of a feasible T1 basket, within declared finite D.",
            "shared_template_lineage": "Known protocol mechanism recurrence. All families share a synthetic generator; that alone does not establish case duplication or independence.",
        },
        "families": rows,
        "human_follow_up_required": scope,
        "review_packet_sha256": packet["review_sha256"],
        "human_decisions": None,
    }
    validation = {
        **baseline,
        "tasks": len(data.tasks),
        "historical_validator": result,
        "runtime_data": ref(OUT / "held-out-draft.json"),
        "historical_benchmark_manifest": ref(OUT / "benchmark-manifest.json"),
        "review_packet_reproduced": True,
        "review_sample_distribution": {k: len(v) for k, v in mapping["sample_by_stratum"].items()},
    }
    return validation, lineage


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=FINAL)
    destination = parser.parse_args().output
    validation, lineage = run_audit()
    destination.mkdir(parents=True, exist_ok=True)
    write(destination / "automated-validation.json", validation)
    write(destination / "automated-lineage.json", lineage)
    print(validation["counts"], "human lineage scope", len(lineage["human_follow_up_required"]))


if __name__ == "__main__":
    main()
