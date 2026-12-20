from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace

import pytest

from research import phase5, phase5_inputs
from research.dataset import load_manifest
from research.phase3b import calibrate
from research.phase5_inputs import Configuration, Family, Protocol
from research.phase5_lock import PHASE5, repo_path
from research.runner import DEFAULT, ROOT


@pytest.fixture
def protocol():
    return phase5_inputs.parse(PHASE5 / "protocol.json", Protocol)


def configuration(**changes):
    path = PHASE5 / "protocol.json"
    return Configuration.model_validate(
        {
            "version": "phase5-execution-v1",
            "mode": "development-smoke",
            "candidate": "0" * 64,
            "protocol": {"path": repo_path(path), "sha256": sha256(path.read_bytes()).hexdigest()},
            "dataset": None,
            "blocks": [("verification", 14)],
            **changes,
        }
    )


@pytest.mark.parametrize(
    ("selection", "error"),
    [
        ([("verification", 8)], "unknown experiment block or budget"),
        ([("verification", 14), ("verification", 14)], "invalid block selection"),
        ([("live", 14)], "live execution is forbidden"),
    ],
)
def test_forbidden_blocks(protocol, selection, error):
    with pytest.raises(ValueError, match=error):
        phase5_inputs.select_blocks(configuration(blocks=selection), protocol)


def test_invalid_metric(protocol):
    with pytest.raises(ValueError, match="metric/oracle"):
        phase5_inputs.select_blocks(
            configuration(), protocol.model_copy(update={"scoring": ("v1", "v1")})
        )


def test_missing_protocol(tmp_path):
    path = tmp_path / "configuration.json"
    path.write_text(configuration().model_dump_json(exclude={"protocol"}), encoding="utf8")
    with pytest.raises(ValueError, match="protocol"):
        phase5.preflight(path)


def test_mismatched_protocol_hash(tmp_path):
    config = configuration()
    path = tmp_path / "configuration.json"
    config = config.model_copy(
        update={"protocol": config.protocol.model_copy(update={"sha256": "1" * 64})}
    )
    path.write_text(config.model_dump_json(), encoding="utf8")
    with pytest.raises(ValueError, match="artifact hash mismatch"):
        phase5.preflight(path)


def test_wrong_candidate_fingerprint(tmp_path, monkeypatch):
    path = tmp_path / "configuration.json"
    path.write_text(configuration().model_dump_json(), encoding="utf8")
    from research import phase5_lock

    content = {"version": "phase5a-candidate-v2"}
    monkeypatch.setattr(
        phase5_lock,
        "read_json",
        lambda _: {
            **content,
            "candidate_sha256": phase5_lock.digest(content),
        },
    )
    with pytest.raises(ValueError, match="wrong candidate fingerprint"):
        phase5.preflight(path)


def test_approval_required_before_dataset_open(tmp_path, monkeypatch):
    # The candidate can point at a nonexistent dataset. Absence of a matching admission
    # must stop evaluation before opening any artifact in that dataset.
    from research import phase5_inputs

    work = ROOT / ".runs"
    work.mkdir(exist_ok=True)
    from tempfile import TemporaryDirectory

    with TemporaryDirectory(dir=work) as folder:
        directory = Path(folder)
        protocol = directory / "approved-protocol.json"
        value = phase5_inputs.parse(PHASE5 / "protocol.json", Protocol)
        protocol.write_text(
            value.model_copy(update={"status": "approved"}).model_dump_json(), encoding="utf8"
        )
        registry = tmp_path / "formal-admissions.json"
        registry.write_text("[]", encoding="utf8")
        monkeypatch.setattr(phase5_inputs, "PHASE5", tmp_path)
        config = configuration(
            mode="formal",
            protocol={
                "path": repo_path(protocol),
                "sha256": sha256(protocol.read_bytes()).hexdigest(),
            },
            dataset={"path": "missing-held-out.json", "sha256": "0" * 64},
        )
        path = tmp_path / "configuration.json"
        path.write_text(config.model_dump_json(), encoding="utf8")
        with pytest.raises(ValueError, match="no matching repository approval"):
            phase5.preflight(path)


def test_smoke_dataset_cannot_be_overridden(tmp_path):
    config = configuration(dataset={"path": "missing-held-out.json", "sha256": "0" * 64})
    path = tmp_path / "configuration.json"
    path.write_text(config.model_dump_json(), encoding="utf8")
    with pytest.raises(ValueError, match="only the locked development dataset"):
        phase5.preflight(path)


def test_rejects_development_overlap_and_calibration():
    dev = load_manifest(DEFAULT)
    entries = {
        f.id: Family(
            lineage=(f.id,),
            stratum="fixture",
            representative=next(t.taskId for t in dev.tasks if t.familyId == f.id),
        )
        for f in dev.families
    }
    with pytest.raises(ValueError, match="family overlap"):
        phase5_inputs.validate_independence(dev, SimpleNamespace(families=entries), (dev,), ())
    task = dev.tasks[0].model_copy(update={"split": "held-out"})
    fixture = dev.model_copy(update={"tasks": (task,)})
    with pytest.raises(ValueError, match="development data"):
        calibrate(fixture)


def test_new_ids_do_not_hide_duplicate_scenario():
    dev = load_manifest(DEFAULT)
    task = dev.tasks[0].model_copy(
        update={
            "taskId": "other-task",
            "familyId": "other-family",
            "provenance": "synthetic:other",
        }
    )
    fixture = dev.model_copy(
        update={
            "tasks": (task,),
            "families": (dev.families[0].model_copy(update={"id": task.familyId}),),
        }
    )
    entries = {
        task.familyId: Family(
            lineage=(task.provenance,), stratum="fixture", representative=task.taskId
        )
    }
    with pytest.raises(ValueError, match="duplicate"):
        phase5_inputs.validate_independence(fixture, SimpleNamespace(families=entries), (dev,), ())


def test_live_budget_and_split_rejected(protocol):
    data = load_manifest(DEFAULT)
    blocks = phase5_inputs.select_blocks(configuration(), protocol)
    with pytest.raises(ValueError, match="split mismatch"):
        phase5_inputs.validate_dataset(data, "held-out", blocks)
    task = data.tasks[0]
    bad = task.model_copy(
        update={"resources": task.resources.model_copy(update={"physical_attempts": 1})}
    )
    with pytest.raises(ValueError, match="live resource budget"):
        phase5_inputs.validate_dataset(
            data.model_copy(update={"tasks": (bad, *data.tasks[1:])}), "development", blocks
        )


def test_paired_run_uses_frozen_fit_and_failure_cost_is_unknown(monkeypatch):
    from research import phase3b

    def forbidden(*args, **kwargs):
        raise AssertionError("unexpected fitting")

    monkeypatch.setattr(phase3b, "calibrate", forbidden)
    data = load_manifest(DEFAULT)
    task = data.tasks[0]
    row = phase5.run_cell(data, task, "H", 14, {}, {}, "test")
    assert row["trace"]["simulated_hops"] == {"adapter_to_backend": row["simulated_attempts"]}
    monkeypatch.setattr(phase5, "run_configured", forbidden)
    failed = phase5.run_cell(data, task, "H", 14, {}, {}, "test")
    assert failed["simulated_attempts"] is None and not failed["score"]["success"]
    scores = phase5.summarize([failed], {task.taskId: task.expected})
    assert scores["task_success_rate"]["denominator"] == 1
    assert scores["cost_per_task"]["value"] is None


def test_deadline_preserves_the_oracle_terminal_status(monkeypatch):
    from itertools import count

    from app.executor import Ledger
    from research import phase3b

    clock = count(step=1_000_000_000_000)
    monkeypatch.setattr(phase3b, "Ledger", lambda limits: Ledger(limits, clock=lambda: next(clock)))
    data = load_manifest(DEFAULT)
    task = next(t for t in data.tasks if t.goal == "basket" and t.candidates)
    row = phase5.run_cell(data, task, "H", 14, {}, {}, "deadline")
    assert row["status"] == "deadline_exhausted"
    assert row["trace"]["termination"] == "budget_exhausted"
    assert row["simulated_attempts"] == 0
