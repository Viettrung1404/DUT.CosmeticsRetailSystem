import copy
import json

import numpy as np
import pytest

from annotation.round2 import LIMIT, Followup
from annotation.round2_batch import parse
from annotation.round2_data import private, unique_mask
from evaluation.round2_eval import approved


def demo(tmp_path):
    rows = [
        dict(
            id=str(i),
            index=i,
            group=["skin", "makeup", "hair"][i % 3],
            text="🌿 Mùi\nthơm nhưng giá cao.",
            family=str(i),
            product=str(i),
        )
        for i in range(6)
    ]
    hints = {r["id"]: parse(r["text"], "scent+Mùi thơm|price-giá cao") for r in rows}
    return Followup(rows, tmp_path / "synthetic.json", True, hints)


def test_unicode_and_batch_checks(tmp_path):
    p = demo(tmp_path)
    t = p.hints["0"]["tags"][0]
    assert p.rows[0]["text"][t["start"] : t["end"]] == "Mùi\nthơm"
    with pytest.raises(ValueError):
        parse("thơm thơm", "scent+thơm")
    assert private("liên hệ với mình qua zalo nha")
    assert unique_mask(
        [
            "một câu đánh giá rất dài về son môi",
            "một câu đánh giá rất dài về son mới",
            "khác hẳn",
        ]
    ).tolist() == [True, False, True]


def test_undo_restore_blind_and_verified_only(tmp_path):
    p = demo(tmp_path)
    state = p.act({"op": "start"})
    assert state["count"] == 0 and len(state["suggestions"]) == 2
    p.act(dict(op="record", kind="product", tags=state["suggestions"][:1], id="0"))
    p.act({"op": "undo"})
    p.act({"op": "pause"})
    p = demo(tmp_path)
    assert len(p.act({"op": "start"})["draft"]["tags"]) == 1
    with pytest.raises(ValueError):
        p.act({"op": "next"})
    for i in range(6):
        state = p.act(
            dict(
                op="record",
                kind="product" if i else "skip",
                tags=p.hints[str(i)]["tags"],
                id=str(i),
            )
        )
    assert not state["active"] and state["main"] == 6
    p.act({"op": "next"})
    state = p.act({"op": "start"})
    for i in range(5):
        assert not state["suggestions"] and not state["draft"] and not state["assisted"]
        state = p.act(
            dict(
                op="record",
                kind="product",
                tags=p.hints[state["row"]["id"]]["tags"],
                id=state["row"]["id"],
            )
        )
    assert state["finished"]
    valid, report = approved(p.s, p.rows, p.hints)
    assert (
        len(valid) == 5
        and report["repeat"] == 5
        and report["usable_repeats"] == 5
        and report["pairs"]["neg"] == 5
    )
    tampered = copy.deepcopy(p.s)
    tampered["rows"][-1]["suggestions"] = [{}]
    with pytest.raises(ValueError):
        approved(tampered, p.rows, p.hints)


def test_hard_stop(tmp_path):
    p = demo(tmp_path)
    p.s["used"][0] = LIMIT - 0.01
    p.act({"op": "start"})
    p.last -= 1
    assert p.act({"op": "pulse"})["finished"]
    with pytest.raises(ValueError):
        p.act({"op": "start"})
    assert sum(p.s["used"]) == LIMIT and not p.s["rows"]


def test_rerun_baselines_if_local_scores_available():
    from evaluation.g3 import LOCAL, D, inputs, splits
    from evaluation.round2_eval import METHODS, assess

    if not (LOCAL / "context_0_0.npz").exists():
        pytest.skip("Requires private cache")
    rows, d, y = inputs()
    old = {}
    for name, tr, te in splits(rows):
        with np.load(LOCAL / f"context_{name}.npz") as s:
            old[name] = {m: s[m] for m in METHODS}
    baseline, _, _ = assess(rows, d, y, old)
    record = json.loads((D / "P13.json").read_bytes())
    for m in METHODS:
        assert baseline[m]["pair"] == pytest.approx(record["metrics"][m]["pair"])
