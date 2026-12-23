import json

import numpy as np
import pytest

from annotation.blind12 import DOC, Blind, choose, report
from evaluation.g3_score import decide
from evaluation.stage3s_diagnostic import single
from evaluation.stage3s_eval import decode, peak_scores
from evaluation.two_stage import candidate_spans, labeled_spans


def test_blind_excludes_prior_ids_and_never_sends_hint(tmp_path):
    data = [
        dict(
            id=str(i),
            group=["makeup", "hair", "skin"][i % 3],
            text="🌿 Mùi nhẹ",
            index=i,
            product=i,
            family=i,
            tags=[dict(start=2, end=9, aspect="scent", sent="neu", implicit=False)],
            blind=False,
            suggestions=["private"],
        )
        for i in range(24)
    ]
    batch = choose(data, {"0", "1", "2"})
    assert len(batch) == 12 and batch == choose(data[::-1], {"0", "1", "2"})
    assert not {v["id"] for v in batch} & {"0", "1", "2"}
    assert all("tags" not in v and "suggestions" not in v for v in batch)
    ref = {v["id"]: v for v in data}
    studio = Blind(batch, ref, tmp_path / "blind.json", True)
    assert studio.act({"op": "read"})["row"] is None
    s = studio.act({"op": "start"})
    for r in batch:
        assert s["row"] == r and not s["suggestions"] and not s["assisted"]
        s = studio.act(
            dict(op="record", kind="product", tags=ref[r["id"]]["tags"], id=r["id"])
        )
    info = report(batch, ref, studio.s)
    assert info["exact_reviews"] == 12 and info["repeat_check"]
    assert not s["active"]
    studio.s["rows"][0]["source"] = "assisted"
    with pytest.raises(ValueError):
        report(batch, ref, studio.s)


def test_predicted_regions_cannot_cross_reviews_or_contrast():
    words = np.array(["màu", "đẹp", "nhưng", "nhạt", "giá"])
    spans = np.array([[0, 0, 3], [0, 4, 7], [0, 8, 13], [0, 14, 18], [1, 0, 3]])
    s = np.zeros((5, 14))
    s[:, 0] = [0.8, 0.7, 0, 0.75, 0.9]
    regions, meta = candidate_spans(spans, words, [0, 1], s)
    assert np.allclose(peak_scores(meta, 2)[:, 0], [0.8, 0.9])
    assert meta[meta[:, 1] == 0, 3:5].tolist() == [[0, 7], [14, 18], [0, 3]]
    assert np.allclose(regions.sum(1), 1)
    with pytest.raises(ValueError):
        labeled_spans(spans[:4], {1: {"tags": [dict(start=0, end=3, sent="pos")]}})


def test_absent_mixed_conditional_and_abstention():
    meta = np.array(
        [
            [0, 0, 0.8, 0, 3, 1],
            [0, 0, 0.7, 5, 8, 0],
            [0, 1, 0.6, 10, 12, 1],
            [0, 2, 0.09, 15, 16, 1],
        ]
    )
    probs = np.tile(
        np.array(
            [[0.9, 0.05, 0.05], [0.01, 0.7, 0.29], [0.3, 0.3, 0.4], [0.1, 0.1, 0.8]]
        ),
        (3, 1, 1),
    )
    cfg = dict(variant="word", negative=1, neutral=1, threshold=0.3)
    mask = np.ones((1, 42), bool)
    p, c, _, _ = decode(meta, probs, mask, cfg)
    assert np.flatnonzero(p).tolist() == [0, 1, 5]
    assert np.flatnonzero(single(p, c)).tolist() == [0, 5]
    assert np.flatnonzero(decode(meta, probs, mask, cfg, 0.6)[0]).tolist() == [0, 1]
    mask[0, :3] = False
    assert np.flatnonzero(decode(meta, probs, mask, cfg)[0]).tolist() == [5]


def test_no_gate_rounding_or_posthoc_replacement():
    d = json.loads((DOC / "results.json").read_bytes())
    chosen = d["metrics"]["two_stage"]
    assert d["control"] == max(
        (k for k in d["metrics"] if k.startswith("lex")),
        key=lambda k: d["metrics"][k]["pair"],
    )
    assert (
        decide(chosen, d["metrics"][d["control"]], d["delta"][d["control"]]["ci"])
        == d["decision"]
    )
    assert not d["decision"]["checks"]["sentiment"]["met"]
    for v in d["metrics"].values():
        assert v["tp"] + v["fn"] == 520
        assert v["pair"] == pytest.approx(
            2 * v["tp"] / (2 * v["tp"] + v["fp"] + v["fn"])
        )
