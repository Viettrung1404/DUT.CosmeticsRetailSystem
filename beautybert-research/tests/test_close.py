import hashlib
import json

import pytest

from annotation.server import Pilot, closed_pilot, gate
from scripts import progress


def test_archived_session_is_read_only(tmp_path):
    pilot = Pilot([], tmp_path / "session.json", qa=True)
    pilot.closed = True
    pilot.save()
    snapshot = pilot.path.read_bytes()
    view = pilot.act({"op": "read"})
    assert not view["available"] and view["closed"]
    for op in ("next", "record", "start", "undo", "draft", "pulse"):
        with pytest.raises(ValueError):
            pilot.act({"op": op})
    assert snapshot == pilot.path.read_bytes()
    assert not gate(pilot.s["rows"])["passed"]


def test_close_only_applies_to_exact_snapshot(tmp_path):
    record = tmp_path / "archive.json"
    original = b'{"rows":[]}'
    assert not closed_pilot(original, record)
    record.write_text(
        json.dumps(
            dict(
                mode="exploratory", session_sha256=hashlib.sha256(original).hexdigest()
            )
        )
    )
    assert closed_pilot(original, record)
    with pytest.raises(ValueError):
        closed_pilot(original + b" ", record)


def test_archived_pilot_cannot_be_promoted_to_go(tmp_path, monkeypatch):
    monkeypatch.setattr(progress, "D", tmp_path)
    (tmp_path / "proof").write_text("proof")
    for i in range(6):
        progress.update(f"P{i:02}", "DONE", "GO", "synthetic", "proof")
    progress.update("P06", "DONE", "INCONCLUSIVE", "missing repeats", "proof")
    with pytest.raises(ValueError):
        progress.update("P09", "DONE", "GO", "unverified", "proof")
