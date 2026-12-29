import numpy as np
import pytest

from evaluation.context import offsets
from evaluation.evidence import eligible, fit_head, infer_head, pool, targets
from evaluation.p10 import CLASSES, measures, tune


def test_offsets():
    text = "😊 Dưỡng  ẩm, da_mặt!"
    bounds = list(offsets(text, "😊 Dưỡng_ẩm , da_mặt !"))
    assert [text[a:b] for a, b in bounds] == ["😊", "Dưỡng  ẩm", ",", "da_mặt", "!"]
    with pytest.raises(ValueError):
        list(offsets("da mặt", "da tay"))


def test_training_only_and_span_boundaries():
    tags = [dict(start=2, end=8, aspect="feel", sent=s) for s in ["neg", "pos"]]
    train = {2: dict(tags=tags)}
    y = targets([[2, 0, 2], [2, 2, 5], [2, 7, 9], [2, 8, 9]], train)
    assert y.sum(1).tolist() == [0, 2, 2, 0]
    with pytest.raises(KeyError):
        targets([[1, 0, 3]], train)


def test_scope_and_pool():
    ok = eligible(["skin", "makeup", "hair"])
    assert ok[:, CLASSES.index(("color", "pos"))].tolist() == [False, True, False]
    assert ok[:, CLASSES.index(("price", "neu"))].all()
    scores = np.tile(np.array([[0.1], [0.7], [0.3]]), (1, len(CLASSES)))
    assert pool(scores, [1, 0, 1], np.array([1, 0]))[:, 0].tolist() == [0.3, 0.7]


def test_calibration_counts_and_unseen_class():
    y = np.array([[1, 0], [1, 0], [0, 0]])
    s = np.array([[0.51, 0.2], [0.8, 0.3], [0.51, 0.0]])
    f, t = tune(y, s)
    assert f == pytest.approx(0.8)
    assert measures(y, s >= t)["f1"] == f
    x = np.array([[1.0, 0.0], [1.0, 0.0], [0.0, 1.0]])
    fit = fit_head(x, y)
    assert (infer_head(fit, x)[:, 1] == 0).all()
    assert np.allclose(infer_head(fit, x[:1]), infer_head(fit, x)[:1])


def test_export_reload_and_no_label_inference(tmp_path):
    from evaluation.local import export, restore
    from evaluation.polarity import fit, word_scores

    rng = np.random.default_rng(42)
    features = {
        "spans": np.array([[i, 0, 3] for i in range(6)]),
        "word6": rng.normal(size=(6, 5)).astype("float32"),
        "word9": rng.normal(size=(6, 5)).astype("float32"),
        "lex": np.array(["mềm", "khô", "mùi", "rẻ", "đắt", "lạ"]),
    }
    train = {
        i: dict(
            tags=[
                dict(start=0, end=3, aspect="feel", sent=["pos", "neg", "neu"][i % 3])
            ]
        )
        for i in range(5)
    }
    heads = fit(features, train)
    dest = tmp_path / "heads.npz"
    export(heads, dict(chosen="word6Joint", threshold=0.32), dest)
    copy, model, t = restore(dest)
    assert model == "word6Joint" and t == 0.32
    vi = np.array([5])
    np.testing.assert_allclose(
        word_scores(features, heads, vi)[model],
        word_scores(features, copy, vi)[model],
        atol=1e-6,
    )


def test_reported_counts_and_no_optimistic_ranking():
    import json

    from evaluation.p10 import REPORT

    main = json.loads((REPORT / "metrics.json").read_bytes())
    assert main["n"] == 299 and main["products"] == 60 and sum(main["support"]) == 520
    follow = json.loads((REPORT / "polarity.json").read_bytes())
    for outer in follow["outer"]:
        c = outer["candidates"]
        floor = max(v["pair"] for v in c.values()) - 0.02
        assert outer["chosen"] == max(
            (k for k, v in c.items() if v["pair"] >= floor), key=lambda k: c[k]["macro"]
        )
    for result in [*main["metrics"].values(), *follow["metrics"].values()]:
        tp, fp, fn = [result[x] for x in ("tp", "fp", "fn")]
        assert tp + fn == 520
        assert result["pair"] == pytest.approx(2 * tp / (2 * tp + fp + fn))
