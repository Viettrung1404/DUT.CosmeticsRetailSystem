import numpy as np
import pytest

from annotation.round2_data import DOC, load, sha
from evaluation.round2_audit import f1, interval, paired, pairs, reliability


def test_repeat_polarity_sets_are_compared_per_shared_aspect():
    def sample(blind, labels):
        return dict(
            blind=blind, id="x", tags=[dict(aspect=a, sent=s) for a, s in labels]
        )

    got = reliability(
        [
            sample(False, [("color", "pos"), ("color", "neg"), ("price", "neu")]),
            sample(True, [("color", "pos"), ("price", "neu"), ("pack", "neu")]),
        ]
    )
    assert got["sent_agreement"] == 0.5 and got["aspect_f1"] == 0.8
    assert got["exact_reviews"] == 0 and got["differing_aspects"] == {"color": 1}


def test_group_bootstrap_pairs():
    y = np.array([[1, 0], [0, 1], [1, 0]])
    p = np.array([[0, 1], [1, 1], [1, 0]])
    assert pairs(y, p).sum(0).tolist() == [2, 2, 1]
    assert f1(pairs(y, p).sum(0)) == pytest.approx(4 / 7)
    d = paired([dict(family="a")] * 3, y, dict(test=p, truth=y))
    assert interval(d["truth"] - d["test"]) == pytest.approx([3 / 7, 3 / 7])


def test_locked_gate3r_report():
    r = load(DOC / "results.json")
    v = load(DOC / "verification.json")
    for path, expected in v["hashes"].items():
        assert sha(DOC / path) == expected
    assert len(v["matches"]) == 7
    assert sum(group["reviews"] for group in v["groups"].values()) == r["extra"] == 60
    assert sum(f["n"] for f in v["folds"]) == r["evaluation"] == 299
    assert (
        max(r["after"][k]["pair"] for k in v["matches"] if k != "context")
        == r["after"][r["control"]]["pair"]
    )
    for k, c in r["decision"]["checks"].items():
        assert c["value"] == r["after"]["context"][k]
        assert c["met"] == (c["value"] >= c["target"])
