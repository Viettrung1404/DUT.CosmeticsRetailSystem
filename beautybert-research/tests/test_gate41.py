import numpy as np
import pytest
from annotation.g41 import parse_tags, checked, DOC, DATA, load, sha
from evaluation.g41_audit import decide, check, LIMITS4, progress
from evaluation.g41_refine import levels
from evaluation.g41_precision import adjust
from evaluation.g3 import CLASSES


def test_vietnamese_repeats_and_emoji():
    text = "🥰 Son lâu trôi. Son lâu trôi nhưng hơi khô môi."
    tags = parse_tags(text, "lasting+Son lâu trôi@2|feel-hơi khô môi")["tags"]
    assert tags[0]["start"] == text.rindex("Son")
    assert text[tags[1]["start"] : tags[1]["end"]] == "hơi khô môi"
    assert checked({"group": "makeup", "text": text}, tags)
    with pytest.raises(ValueError):
        parse_tags(text, "lasting+Son lâu trôi@3")


def test_neutral_is_not_absence():
    l = levels([{"text": "Kết cấu dạng gel lỏng."}, {"text": "Giao hàng nhanh."}])
    x = np.zeros((2, 42))
    y = adjust(x, l)
    assert y[0, CLASSES.index(("feel", "neu"))] >= 0.25
    assert not (y[1] >= 0.25).any()
    assert not x.any()
    assert not y[:, ::3].any() and not y[:, 1::3].any()


def test_gate_requires_every_class_and_every_split():
    b = dict(metrics={"a": dict(LIMITS4)}, pairs=[1, 1, 1])
    assert decide({"42": b, "137": b, "blind": b}, "a")["decision"] == "GO"
    assert (
        decide({"blind": dict(b, pairs=[9, 0, 1])}, "a")["decision"] == "INCONCLUSIVE"
    )
    bad = dict(b, metrics={"a": dict(LIMITS4, neutral=0.49999)})
    assert decide({"42": b, "137": bad, "blind": b}, "a")["failed"] == {
        "137": ["neutral"]
    }


@pytest.mark.skipif(
    not (DATA / "blind_tags.json").exists(), reason="Private research snapshot required"
)
def test_replay_and_progress():
    before = sha(DOC / "ledger.jsonl")
    result, gate = check()
    assert result == load(DOC / "audit.json")
    assert gate == load(DOC / "gate.json")
    progress(gate)
    assert sha(DOC / "ledger.jsonl") == before
