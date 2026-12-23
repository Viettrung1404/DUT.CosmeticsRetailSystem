import numpy as np
import pytest
import torch

from annotation.gate4 import Review, inspect, partition
from evaluation.g4_data import suggest
from evaluation.g4_score import combine, relative
from evaluation.g4_train import objective, weak_loss


def test_weak_unicode_polarity_scope():
    def check(text, g="skin"):
        return [
            (t["aspect"], t["sent"], text[t["start"] : t["end"]])
            for t in suggest(dict(text=text, group=g))
        ]

    assert check("🙂 Gel gây kích ứng.") == [("reaction", "neg", "gây kích ứng")]
    assert not check("Không hề gây kích ứng.")
    assert not check("Chưa dùng loại này, dạng gel.")
    assert not check("Son màu hồng đẹp lắm", "makeup")
    assert not check("Màu hồng đất.")
    assert check("Màu hồng đất.", "makeup") == [("color", "neu", "Màu hồng đất")]


def test_unlabeled_words_have_zero_weak_gradient():
    logits = torch.zeros((3, 60), requires_grad=True)
    y = torch.zeros((3, 42))
    y[1, 2] = 1
    weak_loss(logits, y).backward()
    assert logits.grad.nonzero().tolist() == [[1, 2]] and logits.grad[1, 2] < 0
    for mode in ["single", "multi"]:
        out = logits.detach().clone().requires_grad_()
        objective(out, y, torch.ones(3), mode).backward()
        assert torch.isfinite(out.grad).all()
        assert bool(out.grad[:, 42:].any()) == (mode == "multi")


def test_holdout_excludes_all_siblings_and_previous_products():
    rows = [
        dict(group=g, family=k, product=k, id=f"{k}-{j}")
        for g in ("skin", "hair", "makeup")
        for k in [g + str(i) for i in range(7)]
        for j in range(4)
    ]
    q, rest = partition(rows, rows[:1])
    assert len(q) == 30 and rows[0]["product"] not in {r["product"] for r in q}
    assert not {r["family"] for r in q} & {r["family"] for r in rest}
    assert partition(rows[::-1], rows[:1])[0] == q


def test_p16_blind_and_resume(tmp_path):
    r = dict(id="q", group="skin", text="🙂 Dạng gel.")
    path = tmp_path / "qa.json"
    app = Review([r], path, True)
    state = app.act(dict(op="start"))
    assert not state["assisted"] and not state["suggestions"]
    tags = suggest(r)
    app.act(dict(op="draft", id="q", kind="product", tags=tags))
    app = Review([r], path, True)
    assert app.act(dict(op="start"))["draft"]["tags"] == tags
    app.act(dict(op="record", id="q", kind="product", tags=tags))
    summary, valid = inspect([r], app.s)
    assert summary["status"] == "DONE" and len(valid) == 1
    app.s["rows"][0]["source"] = "assisted"
    with pytest.raises(ValueError):
        inspect([r], app.s)


def test_oof_cannot_silently_repeat():
    x = np.arange(42).reshape(1, -1)
    a = relative(x)
    assert a[0, 3].tolist() == [3, 5, 4]
    with pytest.raises(AssertionError):
        combine([(np.array([1, 1]), {"x": x})], 2)


def test_p16_never_reads_partial_and_excludes_skips(tmp_path, monkeypatch):
    from annotation.gate4 import save
    from evaluation import g4_finish as finish
    from evaluation.g3 import CLASSES, bins, truth

    for name in ["DOC", "DATA"]:
        monkeypatch.setattr(finish, name, tmp_path)
    save(tmp_path / "live.json", {"status": "WAITING_USER"})
    assert finish.final_score([], None) is None
    rows = [
        dict(id=str(i), family=i, group=g, text="🙂 Mùi hoa.")
        for i, g in enumerate(["skin", "hair", "makeup", "skin"])
    ]
    app = Review(rows, tmp_path / "session.json", qa=True)
    app.act(dict(op="start"))
    for i, r in enumerate(rows):
        tags = suggest(r)
        tags[0]["sent"] = ["pos", "neg", "neu", "neu"][i]
        app.act(
            dict(
                op="record", id=r["id"], kind="skip" if i == 3 else "product", tags=tags
            )
        )
    info, valid = inspect(rows, app.s)
    save(tmp_path / "live.json", info)
    save(tmp_path / "frozen.json", {})
    y = bins([truth(r) for r in app.s["rows"]], CLASSES).astype(bool)
    y[3, :] = True
    predictions = {
        k: y for k in ["lex_stack", "lex_stack_apart", "weak", "multi", "single"]
    }
    test = finish.final_score(rows, (predictions, predictions))
    assert test["n"] == len(valid) == 3 and test["metrics"]["weak"]["pair"] == 1
    dev = {"42": {"met": True}, "137": {"met": True}}
    assert finish.verdict(dev, None)["decision"] == "INCONCLUSIVE"
    assert finish.verdict(dev, test)["decision"] == "INCONCLUSIVE"
    dev["137"]["met"] = False
    assert finish.verdict(dev, dict(test, n=30, met=True))["decision"] == "INCONCLUSIVE"
