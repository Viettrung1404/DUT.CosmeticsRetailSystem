import json

from test_pilot import sample

from evaluation import pilot
from scripts import advance, progress


def test_full_simulation(tmp_path, monkeypatch):
    # Sandboxed paths only. Use B2 as a stand-in to exercise aggregation, never reported.
    monkeypatch.setattr(progress, "D", tmp_path)
    monkeypatch.setattr(advance, "ROOT", tmp_path / "local")
    (tmp_path / "local/evaluation").mkdir(parents=True)
    (tmp_path / "local/evaluation/pilot.py").write_text("unit test")
    (tmp_path / "evidence").mkdir()
    (tmp_path / "evidence/hardware-20261221-144915.json").write_text(
        json.dumps({"results": {"H4": {"rows_s": 10}}})
    )
    (tmp_path / "test").write_text("test")
    for i in range(7):
        progress.update(f"P{i:02}", "DONE", "GO", "unit test", "test")
    rows = [sample(i) for i in range(150)]
    monkeypatch.setattr(pilot, "validate", lambda _: rows)
    base = pilot.evaluate(rows, ("B0", "B1", "B2"))
    for v in base.values():
        v["B3"] = v["B2"].copy()
        v["B4"] = v["B2"].copy()
    monkeypatch.setattr(pilot, "evaluate", lambda _: base)
    advance.run(dict(rows=rows, used=[10] * 6))
    assert json.loads((tmp_path / "STATE.json").read_bytes())["next"] == "STOP"
    progress.check(progress.read())
    assert list(tmp_path.glob("experiments/*/curve.svg"))
    assert list(tmp_path.glob("experiments/*/report.md"))


def test_missing_labels_are_blocked():
    import pytest

    with pytest.raises(ValueError, match="Gate 2"):
        pilot.validate([])
