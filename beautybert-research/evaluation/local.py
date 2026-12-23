"""Fit the selected post-hoc model locally and run label-free inference."""

import argparse
import json
import unicodedata

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import Ridge

from evaluation.context import encode
from evaluation.evidence import words
from evaluation.p10 import (
    CLASSES,
    OUT,
    REPORT,
    dataset,
    eligible,
    extract,
    training,
    verify_local,
)
from evaluation.polarity import fit, word_scores

PATH = OUT / "beautybert-p10.npz"


def export(heads, config, path=PATH):
    arrays = dict(
        chosen=config["chosen"],
        threshold=config["threshold"],
        classes=np.array(CLASSES),
    )
    for key, value in heads.items():
        if key.endswith("lex"):
            vec, reg = value
            arrays[key + "vocab"] = vec.get_feature_names_out().astype(str)
            arrays[key + "idf"] = vec.idf_
            arrays[key + "coef"] = reg.coef_
            arrays[key + "bias"] = reg.intercept_
        else:
            for i, item in enumerate(value):
                arrays[key + str(i)] = item
    np.savez_compressed(path, **arrays)


def restore(path=PATH):
    heads = {}
    with np.load(path, allow_pickle=False) as z:
        if not np.array_equal(z["classes"], CLASSES):
            raise ValueError("Taxonomy changed")
        for key in ["lex", "aspectlex"]:
            vec = TfidfVectorizer(
                analyzer="char_wb",
                ngram_range=(2, 5),
                sublinear_tf=True,
                dtype=np.float32,
                vocabulary=z[key + "vocab"].tolist(),
            )
            vec.idf_ = z[key + "idf"]
            reg = Ridge()
            reg.coef_ = z[key + "coef"]
            reg.intercept_ = z[key + "bias"]
            heads[key] = vec, reg
        for key in ["word6", "aspectword6", "sentword6", "sentword9"]:
            heads[key] = tuple(z[key + str(i)] for i in range(3))
        return heads, str(z["chosen"]), float(z["threshold"])


def train():
    verify_local()
    config = json.loads((REPORT / "polarity.json").read_bytes())["refit"]
    rows = dataset()
    data = extract(rows)
    heads = fit(data, training(rows, np.arange(len(rows))))
    temp = OUT / "pending.npz"
    export(heads, config, temp)
    loaded, model, threshold = restore(temp)
    if model != config["chosen"] or threshold != config["threshold"]:
        raise ValueError("Config mismatch")
    original = word_scores(data, heads, slice(None))
    restored = word_scores(data, loaded, slice(None))
    for key in original:
        np.testing.assert_allclose(original[key], restored[key], atol=1e-6, rtol=0)
    temp.replace(PATH)
    print(model, threshold, len(rows), "rows, reload verified", PATH)


def predict(text, group):
    text = unicodedata.normalize("NFC", text)
    if not text.strip():
        raise ValueError("Empty review")
    heads, model, t = restore()
    data = encode([text])
    spans = data["spans"]
    data["lex"] = words([text], spans)
    raw = word_scores(data, heads, slice(None))
    if model == "Mix":
        values = (raw["Pho"].max(0).astype(float) + raw["lex"].max(0)) / 2
    else:
        values = raw[model].max(0)
    result = []
    for j in np.flatnonzero((values >= t) & eligible([group])[0]):
        aspect, sent = CLASSES[j]
        item = dict(aspect=aspect, sent=sent, score=round(float(values[j]), 4))
        if model != "Mix":
            _, a, b = spans[raw[model][:, j].argmax()]
            item.update(peak_word=text[a:b], start=int(a), end=int(b))
        result.append(item)
    return dict(
        model=model, threshold=t, truncated=bool(data["lengths"][0] > 128), pairs=result
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("fit")
    demo = sub.add_parser("predict")
    demo.add_argument("group", choices=["skin", "makeup", "hair"])
    demo.add_argument("text")
    args = ap.parse_args()
    if args.cmd == "fit":
        train()
    else:
        print(json.dumps(predict(args.text, args.group), ensure_ascii=False, indent=2))
