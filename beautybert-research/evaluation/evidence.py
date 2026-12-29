"""Training and inference for local aspect-sentiment evidence models."""

import numpy as np
from scipy.linalg import solve
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import Ridge
from sklearn.preprocessing import normalize

from evaluation.pilot import CLASSES, TAX


def eligible(groups):
    return np.array(
        [
            [a in TAX["common"] or a in TAX[group] for a, _ in CLASSES]
            for group in groups
        ]
    )


def targets(spans, train):
    y = np.zeros((len(spans), len(CLASSES)), np.float32)
    for j, (owner, a, b) in enumerate(spans):
        for tag in train[owner]["tags"]:
            if tag["start"] < b and tag["end"] > a:
                y[j, CLASSES.index((tag["aspect"], tag["sent"]))] = 1
    return y


def pool(scores, owners, ids):
    result = np.full((max(ids) + 1, len(CLASSES)), -np.inf)
    np.maximum.at(result, owners, scores)
    if not np.isfinite(result[ids]).all():
        raise ValueError("Missing tokens or invalid prediction")
    return result[ids]


def words(texts, spans):
    return np.array([texts[i][a:b] for i, a, b in spans])


def fit_head(x, y):
    center = x.mean(0)
    x = normalize(x - center)
    bias = y.mean(0)
    gram = x.T @ x
    gram.flat[:: len(gram) + 1] += 1.0
    weights = solve(gram, x.T @ (y - bias), assume_a="pos")
    return center, weights, bias


def infer_head(model, x):
    center, weights, bias = model
    return normalize(x - center) @ weights + bias


def fit_word(name, x, y):
    if name == "lex":
        vec = TfidfVectorizer(
            analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True, dtype=np.float32
        )
        model = Ridge(alpha=1, solver="lsqr", tol=0.001).fit(vec.fit_transform(x), y)
        return vec, model
    return fit_head(x, y)


def infer_word(name, model, x):
    if name == "lex":
        vec, reg = model
        return reg.predict(vec.transform(x))
    return infer_head(model, x)


def tfidf(texts):
    vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)
    return vec, vec.fit_transform(texts)


def combine(scores):
    # Scores are for ranking, not calibrated probabilities.
    for layer in ("word6", "word9", "word12"):
        scores[layer + "+lex"] = (scores[layer] + scores["lex"]) / 2
        scores[layer + "+B2"] = (scores[layer] + scores["B2"]) / 2
    return scores
