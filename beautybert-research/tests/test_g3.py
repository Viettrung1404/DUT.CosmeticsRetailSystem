import json

import numpy as np
import pytest

from evaluation.g3 import D, diagnose, splits
from evaluation.g3_models import aggregate, nearby
from evaluation.g3_score import LIMITS, choose, decide


def test_progress_requires_evidence_and_preserves_finished_work(tmp_path, monkeypatch):
    import evaluation.g3 as stage

    monkeypatch.setattr(stage, "D", tmp_path)
    evidence = tmp_path / "proof.txt"
    evidence.write_text("done")
    with pytest.raises(ValueError, match="Missing evidence"):
        stage.progress("P11", "DONE")
    assert stage.progress("P11", "DONE", files=["proof.txt"]) == "P12"
    with pytest.raises(ValueError, match="Stage order"):
        stage.progress("P11", "IN_PROGRESS")
    evidence.write_text("drift")
    with pytest.raises(ValueError, match="proof"):
        stage.progress()


def test_context_does_not_cross_reviews_or_adversative():
    owners = np.array([0, 0, 0, 0, 0, 1, 1])
    w = np.array(["đẹp", "quá", "nhưng", "mau", "trôi", "mùi", "nồng"])
    a = nearby(owners, w).toarray()
    np.testing.assert_array_equal(a[:2, :2], np.ones((2, 2)))
    assert not a[:2, 2:].any() and not a[:5, 5:].any()
    direct = np.zeros((7, 42))
    aspect = np.ones((7, 14))
    prob = np.eye(3)[[0, 0, 0, 1, 1, 2, 2]]
    before = aggregate(owners, [0, 1], direct, aspect, prob, nearby(owners, w))
    prob[5:] = 0
    after = aggregate(owners, [0, 1], direct, aspect, prob, nearby(owners, w))
    for x, y in zip(before, after):
        np.testing.assert_array_equal(x[0], y[0])


def test_gate_distinguishes_uncertainty_and_thresholds():
    met = dict(LIMITS)
    assert decide(met, {"pair": 0.72}, [0.001, 0.06])["B"] == "GO"
    assert decide(met, {"pair": 0.72}, [0, 0.06])["B"] == "INCONCLUSIVE"
    assert decide(met, {"pair": 0.721}, [0.001, 0.06])["B"] == "INCONCLUSIVE"
    assert decide(met, {"pair": 0.72}, [0.001, 0.06])["A"] == "GO"
    for k in met:
        failed = decide({**met, k: met[k] - 0.001}, {"pair": 0.6}, [0.02, 0.16])
        assert failed["A"] == "INCONCLUSIVE" and not failed["checks"][k]["met"]


def test_error_decomposition():
    y = np.array([[1, 0, 0, 0, 1, 0, 0, 0, 0]])
    p = np.array([[0, 1, 0, 0, 0, 0, 0, 0, 1]], bool)
    assert diagnose(y, p) == dict(
        missed_aspect=[0, 1, 0],
        missed_with_aspect=[1, 0, 0],
        spurious_aspect=1,
        extra_polarity=1,
    )


def test_selector_separates_model_families_and_never_needs_outer_truth():
    y = np.zeros((6, 42), int)
    y[np.arange(6), np.arange(6)] = 1
    mask = np.ones_like(y, bool)
    scores = {"lex": y * 0.8, "lex_context": y * 0, "layers": y * 0.4, "multi": y * 0}
    v = choose(y, scores, mask)
    assert (
        v["lex_selected"]["source"] == "lex" and v["pho_selected"]["source"] == "layers"
    )
    assert v["lex_selected"]["objective"] == pytest.approx(1)


def test_nested_products():
    rows = [
        dict(
            group=g,
            family=f"{g}-{i}",
            product=f"{g}-{i}",
            text=f"{g} number {i} row {k}",
        )
        for g in ("hair", "skin", "makeup")
        for i in range(12)
        for k in range(2)
    ]
    parts = list(splits(rows))
    assert len(parts) == 12
    for i in range(3):
        _, train, held = parts[4 * i + 3]
        assert set(train).isdisjoint(held)
        for _, a, b in parts[4 * i : 4 * i + 3]:
            assert set(a) | set(b) == set(train)
            assert {rows[j]["family"] for j in a}.isdisjoint(
                {rows[j]["family"] for j in [*b, *held]}
            )


def test_strongest_lexical_and_gate_recomputed():
    def read(k):
        return json.loads((D / k).read_bytes())

    d = read("P13.json")
    ctl = max(
        (k for k in d["metrics"] if k.startswith("lex")),
        key=lambda k: d["metrics"][k]["pair"],
    )
    decision = decide(
        d["metrics"]["pho_selected"], d["metrics"][ctl], d["comparisons"][ctl]
    )
    assert read("decision.json") == dict(control=ctl, **decision)
    for k, v in d["metrics"].items():
        assert v["tp"] + v["fn"] == 520
        assert v["pair"] == pytest.approx(
            2 * v["tp"] / (2 * v["tp"] + v["fp"] + v["fn"])
        )
