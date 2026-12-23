"""Base estimators for the fourth Gate 3 check. Test tags never enter fit()."""

import re
import time
from pathlib import Path

import numpy as np
from scipy import sparse
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import Ridge
from sklearn.preprocessing import normalize

from annotation.round2_data import load
from evaluation.evidence import fit_head, infer_head, pool, targets
from evaluation.g3 import LOCAL, sha, splits
from evaluation.g3_models import compose, lr, nearby
from evaluation.round2_eval import extended
from evaluation.round2_replay import replay
from evaluation.stage3s import DOC as OLD
from evaluation.stage3s import signature as old_signature

DOC = OLD.parent / "Gate3T"
OUT = LOCAL.parent / "gate3t"


def signature():
    return ":".join(
        [
            old_signature(),
            sha(OLD / "blind.json"),
            sha(DOC / "PLAN.md"),
            sha(Path(__file__)),
        ]
    )


ABBR = {
    "k": "không",
    "ko": "không",
    "hok": "không",
    "kh": "không",
    "hông": "không",
    "kg": "không",
    "đc": "được",
    "dc": "được",
    "sp": "sản phẩm",
    "mk": "mình",
    "mik": "mình",
    "vs": "với",
    "bt": "bình thường",
    "ok": "ổn",
    "oke": "ổn",
    "mn": "mọi người",
    "ntn": "như thế nào",
    "cx": "cũng",
}
CUES = [
    r"không|chẳng|chưa|chả|ít|hết|đừng",
    r"nhưng|tuy nhiên|mà|tiếc|dù|ngược lại",
    r"rất|siêu|cực|quá|thật sự|cực kỳ|lắm|vô cùng|hơi|khá",
    r"ổn|ưng|đẹp|xinh|tốt|hợp|thích|yêu|mê|tuyệt|hài lòng|đáng|mượt|mềm|thơm|dễ chịu|hiệu quả|dịu|xuất sắc|khen|rẻ|xịn|chuẩn|tự nhiên|thoải mái|mướt|dễ dùng|tiện",
    r"tệ|chán|thất vọng|ghét|kém|xấu|khó chịu|nồng|khó|đắt|mắc|phí|sợ|chê|nhược điểm|trừ điểm|bết|rít|ngứa|rát|kích ứng|bong|đau|loang|vón|trôi|lộ|dính|nặng|hắc|bí|khô|nứt|bực",
    r"màu|tông|tone|thiên|ngả|hồng|đỏ|nâu|cam|đất|tím|trắng|đen|vàng|san hô|be|đậm|nhạt|trong suốt",
    r"dạng|kiểu|giống|gel|kem|chất|lỏng|đặc|sệt|chai|tuýp|hộp|nhựa|có|là|mùi|khoảng|tầm|\d+",
    r"vận chuyển|giao|đóng gói|shop|ship|đặt|đơn|chưa dùng|chưa thử|chưa sử dụng",
    r"không hợp|không thích|không được|không tốt|không đáng|không hiệu quả|không ổn|không đẹp|không như|không hài lòng|không bền|không ăn|không lên|không bám",
    r"không bết|không rít|không dính|không khô|không trôi|không kích ứng|không gây|không hề|không bị|không nồng|không bí|không ngứa",
]
RX = [re.compile(r"(?<!\w)(?:" + s + r")(?!\w)") for s in CUES]


def canon(t):
    t = re.sub(r"([^\W\d_])\1{2,}", r"\1", t.lower().replace("_", " "))
    return ABBR.get(t, t)


def context(d):
    words = np.array([canon(w) for w in d["lex"]])
    own = d["spans"][:, 0]
    neighborhood = nearby(own, words, 3)
    windows = []
    directed = []
    for j, w in enumerate(words):
        ix = neighborhood.indices[neighborhood.indptr[j] : neighborhood.indptr[j + 1]]
        windows.append(" ".join(words[ix]))
        directed.append(
            " ".join(
                f"m{k - j + 3}_" + words[k].replace(" ", "_")
                for k in ix
                if abs(k - j) <= 2
            )
        )
    flags = np.array([[bool(rx.search(s)) for rx in RX] for s in windows], np.float32)
    return words, np.array(windows), np.array(directed), flags, neighborhood


def features(x, train):
    def vec(v, **kw):
        m = TfidfVectorizer(sublinear_tf=True, dtype=np.float32, **kw)
        return m.fit(v[train]).transform(v)

    w, window, dirs, flags, near = x
    tok = vec(w, analyzer="char_wb", ngram_range=(2, 5))
    ctx = vec(window, ngram_range=(1, 2), token_pattern=r"(?u)\b\w+\b")
    order = vec(dirs, ngram_range=(1, 2))
    return tok, ctx, order, sparse.csr_matrix(flags), near


def describe(d, vi, te, raw, q, flags):
    # Summary over individual candidate tokens. No reference offsets.
    own = d["spans"][vi, 0]
    aspect = raw[:, 42:].clip(min=0)
    direct = raw[:, :42]
    joint = compose(direct, aspect, q, 0.7)

    def agg(x):
        return pool(x, own, te)

    result = [agg(joint), agg(direct), agg(compose(direct, aspect, q, 1))]
    evidence = []
    for i in te:
        ix = np.flatnonzero(own == i)
        scores = joint[ix]
        chosen = scores.argmax(0)
        a = aspect[ix]
        hi = a.max(0)
        soft = (a / np.maximum(hi, 1e-6)) ** 3
        soft /= np.maximum(soft.sum(0), 1e-6)
        region = soft.T @ q[ix]
        outputs = [
            np.repeat(hi, 3),
            region.ravel(),
            (hi[:, None] * region).ravel(),
            np.repeat((a >= 0.2).sum(0), 3),
            np.repeat((a >= 0.4).sum(0), 3),
        ]
        if len(ix) > 1:
            outputs.append(np.partition(scores, -2, axis=0)[-2])
        else:
            outputs.append(np.zeros(42))
        # Strength of independent evidence, at least two words away from rival.
        tmp = scores.max(0).reshape(14, 3)
        rival = np.where(np.eye(3, dtype=bool)[None], -np.inf, tmp[:, None, :]).argmax(
            2
        )
        distance = abs(
            np.arange(len(ix))[:, None]
            - chosen[(3 * np.arange(14)[:, None] + rival).ravel()]
        )
        outputs.append(np.where(distance >= 2, scores, 0).max(0))
        outputs.extend(flags[ix[chosen]].T)
        evidence.append(np.stack(outputs, -1))
    return np.dstack([*result, np.stack(evidence)]).astype(np.float32)


def fit(d, ctx, train, te):
    own = d["spans"][:, 0]
    ti = np.isin(own, list(train))
    vi = np.isin(own, te)
    if np.any(ti & vi):
        raise ValueError("Overlapping folds")
    y = targets(d["spans"][ti], train)
    cube = y.reshape(-1, 14, 3)
    z = np.column_stack((y, cube.max(2)))
    ix, sent = np.nonzero(cube.max(1))
    toks, bag, order, cue, near = features(ctx, ti)
    x = sparse.hstack((toks, 0.6 * bag, 0.65 * order), format="csr")
    lex = Ridge(alpha=0.8, solver="lsqr", tol=0.001).fit(x[ti], z).predict(x[vi])
    window = sparse.hstack((0.6 * toks, bag, 0.7 * order, 0.25 * cue), format="csr")
    lprob = lr(window[ti][ix], sent, window[vi])
    semantic = []
    layers = []
    for name in ["word6", "word9"]:
        h = d[name]
        layers.append(infer_head(fit_head(h[ti], z), h[vi]))
        for base in (h, near @ h / np.asarray(near.sum(1))):
            semantic.append(normalize(base - base[ti][ix].mean(0)))
    dense = np.column_stack(semantic) * 0.68
    combo = sparse.hstack((window, dense), format="csr")
    q = lr(combo[ti][ix], sent, combo[vi])
    raw = 0.45 * lex + 0.35 * layers[0] + 0.2 * layers[1]
    return {
        k: describe(d, vi, te, a, b, ctx[3][vi])
        for k, a, b in [("lex", lex, lprob), ("pho", raw, q)]
    }


def prepare():
    if not load(OLD / "blind.json")["repeat_check"]:
        raise ValueError("Blind review")
    rows, d, _, extra, *_ = replay()
    OUT.mkdir(exist_ok=True)
    version = signature()
    feats = None
    for name, tr, te in splits(rows):
        path = OUT / f"{name}.npz"
        if path.exists():
            read(name, tr, te)
            continue
        if feats is None:
            feats = extended(d, extra)
            ctx = context(feats)
        train = {int(k): rows[k] for k in tr}
        train.update({len(rows) + i: r for i, r in enumerate(extra)})
        for key in ("family", "product", "id"):
            if {r[key] for r in train.values()} & {rows[k][key] for k in te}:
                raise ValueError(key)
        start = time.perf_counter()
        scores = fit(feats, ctx, train, te)
        with path.with_suffix(".tmp").open("wb") as f:
            np.savez(
                f,
                tr=tr,
                te=te,
                signature=version,
                seconds=time.perf_counter() - start,
                **scores,
            )
        path.with_suffix(".tmp").replace(path)
        print(
            name, len(train), len(te), round(time.perf_counter() - start, 2), flush=True
        )


def read(name, tr, te):
    with np.load(OUT / f"{name}.npz") as f:
        if f["signature"].item() != signature():
            raise ValueError("Cache version")
        np.testing.assert_array_equal(tr, f["tr"])
        np.testing.assert_array_equal(te, f["te"])
        for k in ["lex", "pho"]:
            if f[k].shape != (len(te), 42, 20) or not np.isfinite(f[k]).all():
                raise ValueError(k)
        return {k: f[k] for k in ["lex", "pho", "seconds"]}


if __name__ == "__main__":
    prepare()
