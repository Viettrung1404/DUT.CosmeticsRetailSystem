"""Fixture-only tests. The benchmark is never passed to a policy."""

from copy import deepcopy

import pytest
from build_dataset import materialize
from escrow import validate_member
from lineage import structure
from reference import evaluate_world, validate_annotation

from research.dataset import Manifest
from research.oracle import enumerate_domain
from research.phase3b import project


def fixture():
    return {
        "id": "fixture-only",
        "stratum": "stable",
        "text": "Một sữa rửa mặt ở {store}",
        "products": [
            {"role": "rửa", "brand": "a"},
            {"role": "rửa", "brand": "b"},
            {"role": "dưỡng", "brand": "b"},
        ],
        "baskets": [[[1, 1]], [[2, 1]], [[1, 1], [3, 1]]],
        "quotes": [50, 49, 51],
        "hard": {"roles": {"rửa": 1}},
        "status": "verified",
        "budget": ["LE", 50],
    }


def reference(spec):
    data = Manifest.model_validate(materialize([spec]))
    task = data.tasks[0]
    return data, task, [evaluate_world(data, task, stage) for stage in (0, 1)]


def test_budget_boundary_and_all_equal_witnesses():
    spec = fixture()
    data, task, stages = reference(spec)
    assert set(stages[1]["acceptable"]) == set(task.domain[:2])
    assert enumerate_domain(data, task)[1] == set(stages[1]["acceptable"])
    spec["budget"][0] = "LT"
    _, task, stages = reference(spec)
    assert stages[1]["acceptable"] == [task.domain[1]]


def test_duplicate_structure_survives_renaming_reordering_and_affine_price():
    spec = fixture()
    data, task, _ = reference(spec)
    other = deepcopy(spec)
    other.update(
        id="renamed",
        text="Đổi câu chữ",
        baskets=list(reversed(spec["baskets"])),
        quotes=[price * 3 + 9 for price in reversed(spec["quotes"])],
        budget=["LE", 159],
    )
    other["products"][0]["brand"] = "renamedbrand"
    later, changed, _ = reference(other)
    assert structure(data, task) == structure(later, changed)
    other["budget"][0] = "LT"
    later, changed, _ = reference(other)
    assert structure(data, task) != structure(later, changed)


def test_retrieval_failure_cannot_be_certified_as_infeasible_in_d():
    spec = {**fixture(), "pool": [3], "status": "no_match_within_candidates"}
    data, task, worlds = reference(spec)
    validate_annotation(data, task, worlds, spec)
    with pytest.raises(ValueError, match="incomplete violation certificate"):
        validate_annotation(
            data, task.model_copy(update={"expected": "proven_infeasible_in_domain"}), worlds, spec
        )


def test_key_label_cannot_certify_absence():
    spec = fixture()
    spec.update(
        hard={"avoid": "Fixture X", "units": 1},
        labels=["key", "key-present", "missing"],
        status="insufficient_evidence",
    )
    data, task, worlds = reference(spec)
    assert [worlds[1]["baskets"][k]["state"] for k in task.domain] == [
        "UNKNOWN",
        "VIOLATED",
        "VIOLATED",
    ]
    validate_annotation(data, task, worlds, spec)


def test_projection_omits_future_worlds_and_answer_key():
    spec = {**fixture(), "pool": [1], "event": {"kind": "stock_change", "stock": [0, 8, 0]}}
    data, task, _ = reference(spec)
    slots = project(data, task)
    assert {b.key() for b in slots.candidates} == set(task.candidates)
    assert not slots.complete
    assert not any(
        hasattr(slots, key) for key in ("expected", "answer_gold", "snapshots", "worlds")
    )


@pytest.mark.parametrize(
    "name", ["ai-service/.env", "../outside", "C:/outside", ".aws/credentials"]
)
def test_no_private_paths_in_source_escrow(name):
    with pytest.raises(ValueError, match="unsafe archive member"):
        validate_member(name)
