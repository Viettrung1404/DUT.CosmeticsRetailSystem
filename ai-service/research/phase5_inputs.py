"""Validate the registered Phase 5 inputs before dispatching offline work."""

import json
import re
import unicodedata
from hashlib import sha256
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.execution_contract import COST_MODEL
from app.models import Id, Model
from research.evaluation import METRIC_VERSION
from research.oracle import ORACLE_VERSION
from research.phase3b import digest
from research.phase5_lock import PHASE5, check, verify_file
from research.runner import validate_gold

Hash = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Arms = ("H", "E-adaptive", "E-static", "A", "F")
BLOCKS = {
    ("verification", 14): "confirmatory",
    ("verification", 7): "sensitivity",
    ("verification", 10): "sensitivity",
    ("verification", 100): "diagnostic",
    ("routing", 14): "exploratory",
    ("ablation", 14): "exploratory",
    ("live", 14): "blocked",
}
MAX_OFFLINE_ROWS = 100_000


class Ref(Model):
    path: Id
    sha256: Hash


class Block(Model):
    kind: Literal["verification", "routing", "ablation", "live"]
    cap: Annotated[int, Field(strict=True, gt=0)]
    classification: Literal["confirmatory", "sensitivity", "diagnostic", "exploratory", "blocked"]
    endpoint: Literal["simulated_adapter_attempts", "measured_physical_hops"]
    arms: tuple[Id, ...]


class Thresholds(Model):
    practical_attempts: Annotated[float, Field(gt=0, le=28)]
    task_success_margin: Annotated[float, Field(gt=0, lt=1)]
    coverage_margin: Annotated[float, Field(gt=0, lt=1)]
    max_family_false_verified_risk: Annotated[float, Field(gt=0, lt=1)]
    observed_false_verified_max: Literal[0]
    observed_auth_privacy_max: Literal[0]


class Protocol(Model):
    version: Literal["phase5-rq4-v1"]
    status: Literal["proposed", "approved"]
    scoring: tuple[Id, Id]
    cost_model: Id
    primary: tuple[Literal["H"], Literal["E-adaptive"]]
    secondary: tuple[Literal["E-static"], Literal["E-adaptive"]]
    bootstrap_seed: Literal[31]
    bootstrap_draws: Literal[10_000]
    repetitions: Literal[1]
    final_verification: Literal[True]
    thresholds: Thresholds
    blocks: tuple[Block, ...]


class Configuration(Model):
    version: Literal["phase5-execution-v1"]
    mode: Literal["development-smoke", "formal"]
    candidate: Hash
    protocol: Ref
    dataset: Ref | None
    blocks: tuple[tuple[Id, int], ...]


class Admission(Model):
    config: Hash
    candidate: Hash
    protocol: Hash
    dataset: Hash
    approval_record: Ref
    minimum_families: Annotated[int, Field(strict=True, ge=2)]
    maximum_rows: Annotated[int, Field(strict=True, gt=0, le=MAX_OFFLINE_ROWS)]
    claim: Literal["estimation", "confirmatory"]


class Family(Model):
    lineage: tuple[Id, ...] = Field(min_length=1)
    stratum: Id
    representative: Id


class IndependentDataset(Model):
    version: Literal["phase5-independent-v1"]
    split: Literal["held-out"]
    data: Ref
    dataset_card: Ref
    lineage_review: Ref
    families: dict[Id, Family]


def load_json_bytes(raw):
    def unique(items):
        obj = {}
        for key, value in items:
            check(key not in obj, f"duplicate JSON key: {key}")
            obj[key] = value
        return obj

    def invalid(value):
        raise ValueError(f"invalid JSON constant: {value}")

    return json.loads(raw, object_pairs_hook=unique, parse_constant=invalid)


def parse(path, schema):
    return schema.model_validate(load_json_bytes(path.read_bytes()))


def parse_pinned(ref, schema):
    raw = pinned(ref).read_bytes()
    check(sha256(raw).hexdigest() == ref.sha256, "artifact changed while opening")
    return schema.model_validate(load_json_bytes(raw))


def pinned(ref):
    return verify_file(ref.model_dump())


def admit(config, config_hash, protocol):
    check(
        config.dataset is not None and protocol.status == "approved",
        "formal mode requires an approved protocol and independent dataset reference",
    )
    expected = (config_hash, config.candidate, config.protocol.sha256, config.dataset.sha256)
    registry = load_json_bytes((PHASE5 / "formal-admissions.json").read_bytes())
    matches = []
    for item in registry:
        entry = Admission.model_validate(item)
        if (entry.config, entry.candidate, entry.protocol, entry.dataset) == expected:
            matches.append(entry)
    check(len(matches) == 1, "formal execution has no matching repository approval")
    pinned(matches[0].approval_record)
    return matches[0]


def select_blocks(config, protocol):
    check(protocol.scoring == (ORACLE_VERSION, METRIC_VERSION), "invalid metric/oracle version")
    check(protocol.cost_model == COST_MODEL, "invalid cost model")
    registered = {}
    for block in protocol.blocks:
        key = (block.kind, block.cap)
        check(
            key not in registered and BLOCKS.get(key) == block.classification,
            "invalid or duplicate block/budget",
        )
        check(
            block.endpoint
            == ("measured_physical_hops" if block.kind == "live" else "simulated_adapter_attempts"),
            "incompatible cost endpoint",
        )
        if block.kind == "verification":
            check(block.arms == Arms, "verification arm order or pairing changed")
        registered[key] = block
    check(registered.keys() == BLOCKS.keys(), "incomplete protocol block registry")
    check(
        config.blocks and len(config.blocks) == len(set(config.blocks)), "invalid block selection"
    )
    check(all(key in registered for key in config.blocks), "unknown experiment block or budget")
    selected = tuple(registered[key] for key in config.blocks)
    check(all(b.kind != "live" for b in selected), "live execution is forbidden")
    check(
        all(b.kind == "verification" for b in selected),
        "use the Phase 4 development replay for routing and ablation",
    )
    if config.mode == "formal":
        check(("verification", 14) in config.blocks, "formal verification requires primary block")
    return selected


def text_key(value):
    return tuple(re.findall(r"\w+", unicodedata.normalize("NFKC", value).casefold()))


def shingles(tokens):
    return {tokens[i : i + 4] for i in range(len(tokens) - 3)} if len(tokens) >= 8 else set()


def near_duplicate(left, right):
    return bool(left and right) and 5 * len(left & right) >= 4 * len(left | right)


def scenario_key(data, task):
    scenario = task.model_dump(
        mode="json",
        exclude={
            "taskId",
            "familyId",
            "split",
            "utterance",
            "provenance",
            "snapshots",
            "expected",
            "acceptable",
            "answer_gold",
            "adaptive_opportunity",
            "resources",
        },
    )
    order = (
        data.orders.get(task.target)
        if task.goal in ("tracking", "eligibility", "protocol")
        else None
    )
    return digest(
        [
            scenario,
            [data.worlds[s].model_dump(mode="json") for s in task.snapshots],
            order.model_dump(mode="json") if order else None,
        ]
    )


def validate_dataset(data, split, blocks):
    check(
        bool(data.tasks) and {t.familyId for t in data.tasks} == {f.id for f in data.families},
        "empty dataset or unused family",
    )
    check(all(t.split == split for t in data.tasks), "dataset split mismatch")
    check(any(t.goal != "protocol" for t in data.tasks), "no eligible evaluation tasks")
    smallest_cap = min(b.cap for b in blocks)
    for task in data.tasks:
        limits = task.resources
        check(
            not (
                limits.physical_attempts
                or limits.llm_attempts
                or limits.input_tokens
                or limits.output_tokens
            ),
            "offline dataset requested live resource budget",
        )
        check(limits.reserve <= smallest_cap, "final reserve exceeds experimental cap")
        check(
            task.t1_remaining_cap is None or task.t1_remaining_cap <= smallest_cap,
            "T1 override exceeds experimental cap",
        )
    validate_gold(data)


def validate_independence(data, manifest, comparison_data, calibration_families):
    families = manifest.families
    check(set(families) == {f.id for f in data.families}, "incomplete independent family registry")
    seen_lineage = {}
    known_ids = {t.taskId for fixture in comparison_data for t in fixture.tasks}
    known_lineage = set(calibration_families)
    for fixture in comparison_data:
        known_lineage.update(f.id for f in fixture.families)
        known_lineage.update(t.provenance for t in fixture.tasks)
    check(not set(families) & known_lineage, "development or calibration family overlap")
    tasks = {task.taskId: task for task in data.tasks}
    for family, entry in families.items():
        check(len(entry.lineage) == len(set(entry.lineage)), "duplicate lineage key")
        check(
            entry.representative in tasks and tasks[entry.representative].familyId == family,
            "invalid predeclared family representative",
        )
        for lineage in entry.lineage:
            check(lineage not in known_lineage, "development or calibration lineage overlap")
            check(lineage not in seen_lineage, "related scenarios cross held-out families")
            seen_lineage[lineage] = family

    known_text = {text_key(t.utterance) for fixture in comparison_data for t in fixture.tasks}
    prior_shingles = [shingles(text) for text in known_text]
    known_scenarios = {
        scenario_key(fixture, t) for fixture in comparison_data for t in fixture.tasks
    }
    seen_cases, texts, worlds = set(), {}, {}
    for task in data.tasks:
        family = task.familyId
        check(task.taskId not in known_ids, "development or calibration task overlap")
        check(not task.provenance in known_lineage, "development or calibration provenance overlap")
        check(task.provenance in families[family].lineage, "unregistered scenario provenance")
        text, world = text_key(task.utterance), scenario_key(data, task)
        check(
            text and text not in known_text and world not in known_scenarios,
            "development or calibration duplicate",
        )
        check((text, world) not in seen_cases, "duplicate evaluation case")
        check(
            texts.get(text, family) == worlds.get(world, family) == family,
            "duplicate text or scenario crosses families",
        )
        grams = shingles(text)
        check(
            not any(near_duplicate(grams, other) for other in prior_shingles),
            "near duplicate of development or calibration case",
        )
        check(
            not any(
                other_family != family and near_duplicate(grams, shingles(other))
                for other, other_family in texts.items()
            ),
            "near duplicate crosses held-out families",
        )
        seen_cases.add((text, world))
        texts[text] = worlds[world] = family
