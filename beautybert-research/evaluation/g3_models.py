"""Fold-local evidence, sentiment and context ablations. No reference spans at inference."""

import time

import numpy as np
from scipy import sparse
from scipy.special import softmax
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.preprocessing import normalize

from evaluation.evidence import fit_word, infer_word, pool
from evaluation.g3 import LOCAL, inputs, splits, targets


def nearby(owners, words, radius=2):
    # Never cross sentence boundaries, contrast markers or product reviews.
    stop = np.isin(
        np.char.lower(words.astype(str)),
        ["nhưng", "tuy nhiên", ",", ".", "!", "?", ":", ";"],
    )
    segment = np.cumsum(np.r_[True, (owners[1:] != owners[:-1]) | stop[1:] | stop[:-1]])
    near = np.arange(len(owners))[:, None] + np.arange(-radius, radius + 1)
    ok = (near >= 0) & (near < len(owners))
    safe = np.clip(near, 0, len(owners) - 1)
    ok &= segment[safe] == segment[:, None]
    i, j = np.nonzero(ok)
    return sparse.csr_matrix(
        (np.ones(len(i), np.float32), (i, safe[i, j])), shape=(len(owners), len(owners))
    )


def lr(x, y, z, kind="balanced"):
    n = np.bincount(y, minlength=3)
    if not n.all():
        raise ValueError("Unseen sentiment")
    weights = "balanced"
    if kind == "sample":
        rng = np.random.default_rng(42)
        ix = np.concatenate(
            [
                rng.choice(np.flatnonzero(y == j), n.max(), replace=True)
                for j in range(3)
            ]
        )
        x, y = x[ix], y[ix]
        weights = None
    elif kind == "effective":
        w = (1 - 0.995) / (1 - 0.995**n)
        weights = dict(enumerate(w * len(y) / (n @ w)))
    return (
        LogisticRegression(C=10, class_weight=weights, max_iter=500, random_state=42)
        .fit(x, y)
        .predict_proba(z)
    )


def focal(x, y, z):
    import torch

    torch.set_num_threads(2)
    a = torch.tensor(x)
    b = torch.tensor(y, dtype=torch.long)
    w = torch.zeros((a.shape[1], 3), requires_grad=True)
    bias = torch.zeros(3, requires_grad=True)
    factor = len(y) / (3 * torch.bincount(b)[b])
    opt = torch.optim.LBFGS([w, bias], max_iter=60, line_search_fn="strong_wolfe")

    def closure():
        opt.zero_grad()
        loss = torch.nn.functional.cross_entropy(a @ w + bias, b, reduction="none")
        obj = (
            factor * (1 - (-loss).exp()).pow(2) * loss
        ).sum() + 0.05 * w.square().sum()
        obj.backward()
        return obj

    opt.step(closure)
    return softmax(z @ w.detach().numpy() + bias.detach().numpy(), axis=1)


def compose(direct, aspect, probs, weight=0.5):
    separate = (aspect[:, :, None] * probs[:, None, :]).reshape(len(probs), -1)
    return direct * (1 - weight) + separate * weight


def aggregate(owners, ids, direct, aspect, prob, near):
    # Soft evidence weights at inferred aspect positions. No gold span boundaries.
    def flatten(x):
        return x.reshape(len(x), -1)

    denominator = near @ aspect
    span = flatten(
        np.stack(
            [
                (near @ (aspect * prob[:, j : j + 1])) / np.maximum(denominator, 1e-8)
                for j in range(3)
            ],
            2,
        )
        * aspect[:, :, None]
    )
    span = pool((span + direct) / 2, owners, ids)
    attention = []
    for i in ids:
        ix = owners == i
        a = aspect[ix]
        weights = softmax(a / 0.10, axis=0)
        s = (weights.T @ prob[ix]) * a.max(0)[:, None]
        attention.append((s.ravel() + direct[ix].max(0)) / 2)
    return span, np.stack(attention)


def model_scores(d, train, te):
    spans = d["spans"]
    ti = np.isin(spans[:, 0], list(train))
    vi = np.isin(spans[:, 0], te)
    owners = spans[vi, 0]
    y = targets(spans[ti], train)
    cube = y.reshape(len(y), 14, 3)
    both = np.column_stack([y, cube.max(2)])
    idx, sent = np.nonzero(cube.max(1))
    near = nearby(spans[:, 0], d["lex"])
    local = near[vi][:, vi]
    vec, reg = fit_word("lex", d["lex"][ti], both)
    tokens = vec.transform(d["lex"])
    context = normalize(near @ tokens)
    word = tokens[ti][idx]
    lp = lr(word, sent, tokens[vi])
    lex = reg.predict(tokens[vi])
    window = sparse.hstack([tokens, context], format="csr")
    lw = lr(window[ti][idx], sent, window[vi])
    scores = {}

    def collect(name, values):
        scores[name] = pool(values, owners, te)

    def branch(name, values, prob):
        direct = values[:, :42]
        aspect = values[:, 42:].clip(min=0)
        collect(name, compose(direct, aspect, prob))
        return direct, aspect

    ldir, la = branch("lex", lex, lp)
    branch("lex_context", lex, lw)
    scores["lex_span"], scores["lex_attention"] = aggregate(
        owners, te, ldir, la, lw, local
    )

    def fit_layer(name):
        f = d[name]
        return infer_word(name, fit_word(name, f[ti], both), f[vi])

    def embed(f):
        z = normalize(f - f[ti][idx].mean(0))
        return z[ti][idx], z[vi]

    h6 = d["word6"]
    h9 = d["word9"]
    x, z = embed(h6)
    x9, z9 = embed(h9)
    cx, cz = embed((near @ h6) / np.asarray(near.sum(1)))
    raw = (lex + fit_layer("word6")) / 2
    p = lr(x, sent, z)
    direct, aspect = branch("base", raw, p)
    collect("separate", compose(direct, aspect, p, 1))
    for kind in ["sample", "effective"]:
        branch(kind, raw, lr(x, sent, z, kind))
    branch("focal", raw, focal(x, sent, z))
    window_p = lr(np.column_stack([x, cx]), sent, np.column_stack([z, cz]))
    branch("context", raw, window_p)
    mixed = lr(np.column_stack([x, x9]), sent, np.column_stack([z, z9]))
    branch(
        "layers", 0.5 * lex + 0.25 * fit_layer("word9") + 0.25 * (2 * raw - lex), mixed
    )
    scores["span"], scores["attention"] = aggregate(
        owners, te, direct, aspect, p, local
    )
    # Use only training errors to upweight difficult background tokens.
    initial = reg.predict(tokens[ti])[:, 42:].max(1)
    bg = np.flatnonzero(~y.any(1))
    hard = bg[np.argsort(initial[bg])[-max(1, len(bg) // 10) :]]
    weights = np.ones(len(y), np.float32)
    weights[hard] = 3
    adjusted = (
        Ridge(alpha=1, solver="lsqr", tol=0.001)
        .fit(tokens[ti], both, sample_weight=weights)
        .predict(tokens[vi])
    )
    branch("hard", raw + 0.5 * (adjusted - lex), p)
    branch("lex_hard", adjusted, lp)
    # Same local lexical sentiment signal for the control and the hybrid.
    branch("local_mix", raw, (p + lw) / 2)
    scores["lex_mean"] = np.mean(
        [scores[n] for n in ["lex", "lex_context", "lex_span", "lex_attention"]], 0
    )
    scores["pho_mean"] = np.mean(
        [scores[n] for n in ["base", "context", "span", "attention"]], 0
    )
    return scores


def main():
    rows, d, _ = inputs()
    for name, tr, te in splits(rows):
        dest = LOCAL / f"context_{name}.npz"
        if dest.exists():
            continue
        start = time.perf_counter()
        scores = model_scores(d, {i: rows[i] for i in tr}, te)
        np.savez(dest, tr=tr, te=te, **scores)
        print(name, round(time.perf_counter() - start, 2), flush=True)


if __name__ == "__main__":
    main()
