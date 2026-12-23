import numpy as np
import pytest

from evaluation.g3_score import decide
from evaluation.resplit_base import grouped
from evaluation.verify_neutral import candidates
from evaluation.verify_pairs import distinct, restrict
from evaluation.verify_pairs_base import DOC, OUT, canon, context, fit, load, read


def test_separate_peaks_and_mask():
    meta = np.array([[0, 0, 0.8, 0, 5, 1], [0, 0, 0.6, 8, 10, 0], [1, 0, 0.9, 0, 9, 1]])
    q = np.tile(
        np.array([[0.85, 0.1, 0.05], [0.1, 0.85, 0.05], [0.5, 0.45, 0.05]]), (3, 1, 1)
    )
    s, sep = distinct(meta, q, 2)
    assert sep[0, 0] == pytest.approx(0.68)
    assert sep[0, 1] == pytest.approx(0.51)
    assert sep[1].sum() == 0
    out = restrict(s >= 0.3, s, sep >= 0.15)
    assert np.flatnonzero(out[0]).tolist() == [0, 1]
    assert np.flatnonzero(out[1]).tolist() == [0]
    assert not restrict(np.zeros_like(s, bool), s, sep > 0.1).any()


def test_neighborhood_boundaries_and_leakage_guard():
    assert canon("KO") == "không"
    data = {
        "lex": np.array(["ko", "hợp", "nhưng", "đẹp", "nhạt"]),
        "spans": np.array([[0, 0, 2], [0, 3, 6], [0, 7, 12], [0, 13, 16], [1, 0, 4]]),
    }
    ctx = context(data)
    assert ctx[1].tolist() == ["không hợp", "không hợp", "nhưng", "đẹp", "nhạt"]
    assert ctx[3][0, 8] and not ctx[3][-1, 8]
    with pytest.raises(ValueError, match="Overlapping"):
        fit(data, ctx, {0: {}}, [0])


def test_neutral_variant_cutoff():
    a = np.array([[0.25, 0.23]])
    out = candidates(a, a, a, 0.25, 0.25, np.array([[False, True]]))
    assert np.allclose(out["three"], a)
    assert out["union"].tolist() == [[0.0, 1.0]]
    assert np.allclose(out["separate"], a)


def test_outer_masks_and_seed_partitions():
    rows = [
        dict(group=["hair", "makeup", "skin"][i % 3], family=str(i // 2))
        for i in range(60)
    ]
    for seed in [42, 137]:
        covered = []
        for tr, te in grouped(rows, seed):
            assert not {rows[k]["family"] for k in tr} & {rows[k]["family"] for k in te}
            covered.extend(te)
        assert sorted(covered) == list(range(60))


def test_immutable_metrics_and_caches():
    report = load(DOC / "results.json")
    assert report["primary"] == "pho_stack"
    primary = report["metrics"][report["primary"]]
    control = report["control"]
    assert report["decision"] == decide(
        primary, report["metrics"][control], report["delta"][control]["ci"]
    )
    with np.load(OUT / "decisions.npz") as saved, np.load(OUT / "neutral.npz") as extra:
        for k, metrics in report["metrics"].items():
            tp, fp, fn = [metrics[f] for f in ["tp", "fp", "fn"]]
            assert tp + fn == 520 and tp + fp == saved[k].sum()
            assert metrics["pair"] == pytest.approx(2 * tp / (2 * tp + fp + fn))
        for k in extra.files:
            if "_neu_" in k:
                for j in [0, 1]:
                    np.testing.assert_array_equal(
                        extra[k][:, j::3], saved[k[:3] + "_stack"][:, j::3]
                    )
    with pytest.raises(AssertionError):
        read("0_0", np.array([-1]), np.array([-2]))
