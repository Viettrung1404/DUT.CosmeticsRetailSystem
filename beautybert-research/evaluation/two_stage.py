"""Train-only span supervision and inference on predicted contiguous evidence."""

import numpy as np
from scipy import sparse
from sklearn.preprocessing import normalize

from evaluation.evidence import fit_head, fit_word, infer_head, targets
from evaluation.g3_models import lr, nearby
from evaluation.pilot import ASPECTS, SENTS

N = len(ASPECTS)


def average_matrix(bags, n):
    row = []
    col = []
    val = []
    for j, indices in enumerate(bags):
        if not len(indices):
            raise ValueError("No words in a span")
        row.extend([j] * len(indices))
        col.extend(indices)
        val.extend([1 / len(indices)] * len(indices))
    return sparse.csr_matrix(
        (np.array(val, np.float32), (row, col)), shape=(len(bags), n)
    )


def labeled_spans(spans, train):
    bags = []
    labels = []
    owner, a, b = spans.T
    for i, row in train.items():
        for tag in row["tags"]:
            indices = np.flatnonzero(
                (owner == i) & (a < tag["end"]) & (b > tag["start"])
            )
            bags.append(indices)
            labels.append(SENTS.index(tag["sent"]))
    return average_matrix(bags, len(spans)), np.array(labels)


def candidate_spans(spans, words, ids, scores):
    """No gold input. Always retain the strongest region for conditional scoring."""
    neigh = nearby(spans[:, 0], words, 3)
    bags = []
    meta = []
    for idx, i in enumerate(ids):
        tokens = np.flatnonzero(spans[:, 0] == i)
        for a in range(N):
            used = set()
            for ix in tokens[np.argsort(-scores[tokens, a], kind="stable")]:
                if ix in used:
                    continue
                peak = float(scores[ix, a])
                if used and peak < 0.01:
                    break
                candidates = (
                    set(neigh.indices[neigh.indptr[ix] : neigh.indptr[ix + 1]]) - used
                )
                left = right = ix
                while left - 1 in candidates and scores[left - 1, a] >= 0.4 * peak:
                    left -= 1
                while right + 1 in candidates and scores[right + 1, a] >= 0.4 * peak:
                    right += 1
                bag = list(range(left, right + 1))
                meta.append(
                    (idx, a, peak, spans[left, 1], spans[right, 2], int(not used))
                )
                bags.append(bag)
                used.update(bag)
    return average_matrix(bags, len(spans)), np.asarray(meta)


def classify(tokens, context, ti, vi, train_pool, test_pool, gold, word_y, lexical):
    """Two estimators trained on evidence words and whole gold spans respectively."""
    indices, labels = np.nonzero(word_y)

    def transform(f, fitrows):
        if lexical:
            return normalize(f)
        return normalize(f - f[fitrows].mean(0))

    def join(x, z):
        return (
            sparse.hstack([x, z], format="csr") if lexical else np.column_stack([x, z])
        )

    x = join(*(transform(f, np.flatnonzero(ti)[indices]) for f in (tokens, context)))
    word = test_pool @ lr(x[ti][indices], labels, x[vi])
    features = []
    for f in (tokens, context):
        a = train_pool @ f[ti]
        b = test_pool @ f[vi]
        if lexical:
            features.append((normalize(a), normalize(b)))
        else:
            center = a.mean(0)
            features.append((normalize(a - center), normalize(b - center)))
    span = lr(
        join(features[0][0], features[1][0]), gold, join(features[0][1], features[1][1])
    )
    return np.stack([word, span, (word + span) * 0.5])


def predict_fold(data, train, te):
    spans = data["spans"]
    if set(train).intersection(te):
        raise ValueError("Leakage")
    ti = np.isin(spans[:, 0], list(train))
    vi = np.isin(spans[:, 0], te)
    labels = targets(spans[ti], train).reshape(-1, N, 3)
    a = labels.max(2)
    train_pool, gold = labeled_spans(spans[ti], train)
    vec, reg = fit_word("lex", data["lex"][ti], a)
    tokens = vec.transform(data["lex"])
    near = nearby(spans[:, 0], data["lex"])
    h = data["word6"]
    lex = reg.predict(tokens[vi])
    combined = (lex + infer_head(fit_head(h[ti], a), h[vi])) * 0.5
    outputs = {}
    for k, scores in [("lexical", lex), ("two_stage", combined)]:
        test_pool, meta = candidate_spans(spans[vi], data["lex"][vi], te, scores)
        features = (
            (tokens, normalize(near @ tokens))
            if k == "lexical"
            else (h, (near @ h) / np.asarray(near.sum(1)))
        )
        probs = classify(
            *features,
            ti,
            vi,
            train_pool,
            test_pool,
            gold,
            labels.max(1),
            k == "lexical",
        )
        if not np.isfinite(probs).all():
            raise ValueError("invalid polarity")
        outputs[k + "_probs"] = probs
        outputs[k + "_meta"] = meta
    return outputs
