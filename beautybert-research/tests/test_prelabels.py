import hashlib
import json

import pytest

from annotation.server import Pilot, load_prelabels


def test_suggestion_lifecycle(tmp_path):
    rows = [
        dict(id=str(i), text="🌿 thấm nhanh, thơm nhẹ", group="skin") for i in range(12)
    ]
    tags = [
        dict(start=2, end=12, aspect="absorb", sent="pos", implicit=False),
        dict(start=14, end=22, aspect="scent", sent="pos", implicit=False),
    ]
    hints = {r["id"]: dict(kind="product", tags=tags) for r in rows}
    hints["1"] = dict(kind="service", tags=[])
    p = Pilot(rows, tmp_path / "s.json", True, hints)
    draft = dict(tags=[dict(tags[0], start=7)], kind="product")
    p.s.update(draft=draft, used=[900, 0, 0, 0, 0, 0])
    p.act(dict(op="next"))
    initial = p.act(dict(op="start"))
    assert initial["draft"]["tags"] == draft["tags"] + [tags[1]]
    assert initial["suggestions"] == tags
    assert p.s["draft"] == draft and not p.s["rows"]
    p.act(dict(op="draft", id="0", **draft))
    p.act(dict(op="pause"))
    assert p.act(dict(op="start"))["draft"]["tags"] == draft["tags"]
    service = p.act(dict(op="record", id="0", **draft))
    assert service["suggested_kind"] == "service" and not service["suggestions"]
    assert p.s["rows"][0]["edited"] and p.s["rows"][0]["source"] == "codex-assisted-v1"
    p.act(dict(op="record", id="1", kind="service", tags=[]))
    assert not p.s["rows"][1]["edited"]
    for i in range(2, 10):
        result = p.act(dict(op="record", id=str(i), kind="product", tags=tags))
    assert not result["active"] and result["second_count"] == 10
    assert result["second_edited"] == 1
    p.s.update(session=6, blind=["0"])
    blind = p.act(dict(op="start"))
    assert (
        not blind["assisted"]
        and not blind["suggestions"]
        and blind["suggested_kind"] is None
    )
    p.act(dict(op="record", id="0", **draft))
    assert p.s["rows"][-1]["source"] == "blind"


def test_prelabel_snapshot(tmp_path):
    path = tmp_path / "prelabels.json"
    rows = [dict(id="a", group="hair", text="Mượt")]
    batch = json.dumps(rows).encode()
    info = dict(
        batch=hashlib.sha256(batch).hexdigest(),
        source="codex-assisted-v1",
        items={"a": dict(kind="none", tags=[])},
    )
    path.write_text(json.dumps(info))
    assert load_prelabels(rows, batch, path) == info["items"]
    with pytest.raises(ValueError):
        load_prelabels(rows, b"wrong", path)
    info["items"]["a"]["kind"] = "product"
    path.write_text(json.dumps(info))
    with pytest.raises(ValueError):
        load_prelabels(rows, batch, path)
