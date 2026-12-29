import time

import pytest

from annotation.server import Pilot, checked, gate, rules
from evaluation.pilot import (
    CLASSES,
    bins,
    bootstrap,
    evaluate,
    folds,
    neural,
    score,
    truth,
)
from scripts import progress


def sample(i):
    r = dict(
        id=str(i),
        group=["skin", "hair", "makeup"][i % 3],
        product=str(i % 30),
        family=str(i % 30),
        text=("🌿 thơm nhẹ" if i % 2 else "mùi nồng") + " mẫu " + str(i),
        blind=False,
        kind="product",
        seconds=12,
        mixed=[],
    )
    r["tags"] = rules(r)
    return r


def test_unicode():
    r = sample(1)
    t = r["tags"][0]
    assert r["text"][t["start"] : t["end"]] == "thơm nhẹ"
    with pytest.raises(ValueError):
        checked(r, [dict(t, end=999)])


def test_resume(tmp_path):
    path = tmp_path / "test.json"
    p = Pilot(
        [
            {
                k: v
                for k, v in sample(i).items()
                if k in ("id", "group", "family", "product", "text")
            }
            for i in range(3)
        ],
        path,
        True,
    )
    p.act(dict(op="start"))
    p.act(dict(op="record", kind="product", id="0", tags=sample(0)["tags"]))
    p = Pilot(p.rows, path, True)
    assert p.current()["id"] == "1" and p.last is None
    p.act(dict(op="start"))
    assert p.act(dict(op="undo"))["count"] == 0
    p.s["used"][0] = 899.9
    p.last = time.monotonic() - 1
    assert not p.act(dict(op="pulse"))["active"]
    assert p.s["used"][0] == 900


def test_gate():
    r = [sample(i) for i in range(150)]
    assert not gate(r)["passed"]
    a = r + [dict(x, blind=True) for x in r[:18]]
    assert gate(a)["passed"]
    assert not gate([dict(x, seconds=21) for x in a])["passed"]


def test_f1():
    a = ("price", "pos")
    b = ("scent", "neg")
    s = score([{a, b}], [{b}], [{a, b}])
    assert s["pair"] == pytest.approx(2 / 3) and s["aspect"] == 0.5
    assert s["sentiment"] == pytest.approx(2 / 3)


def test_split():
    r = [sample(i) for i in range(90)]
    for train, test in folds(r):
        assert not {r[i]["product"] for i in train} & {r[i]["product"] for i in test}
    with pytest.raises(ValueError):
        list(folds(r + r[:1]))
    m = evaluate(r, ("B0", "B1", "B2"))["1.0"]
    assert m["B2"]["pair"] > 0.8 and m["B1"]["pair"] == 1
    assert bootstrap(r, m["B1"], m["B1"]) == [0.0, 0.0]


def test_blind_and_limit(tmp_path):
    p = Pilot([sample(i) for i in range(20)], tmp_path / "s", True)
    p.s["rows"] = [sample(i) for i in range(20)]
    p.act(dict(op="next"))
    s = p.act(dict(op="start"))
    assert s["session"] == 6 and s["suggestions"] == [] and s["remaining"] == 2
    p.s["used"] = [900] * 6
    assert not p.act(dict(op="pulse"))["active"]


def test_evidence(tmp_path, monkeypatch):
    monkeypatch.setattr(progress, "D", tmp_path)
    (tmp_path / "x").write_text("known")
    progress.update("P00", "DONE", "GO", "ok", "x")
    events = progress.read()
    progress.check(events)
    progress.render(events)
    (tmp_path / "x").write_text("changed")
    with pytest.raises(ValueError):
        progress.check(events)


def test_encoder():
    rows = [sample(i) for i in range(8)]
    y = bins([truth(r) for r in rows], CLASSES)
    for adapter in [False, True]:
        a, peak = neural([r["text"] for r in rows], ["thơm nhẹ"], y, adapter)
        assert a.shape == (1, len(CLASSES)) and (a >= 0).all() and (a <= 1).all()
