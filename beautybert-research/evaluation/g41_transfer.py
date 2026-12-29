"""Exploratory source transfer after Gate 4.1. No external target scores."""

import json, unicodedata
from collections import Counter
from pathlib import Path
from time import perf_counter
import numpy as np
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import normalize
from annotation.g41 import (
    DATA,
    DOC,
    EXP,
    DIR,
    ROOT,
    load,
    sha,
    locked,
    private,
    unique_mask,
    key,
)
from evaluation.g41_eval import (
    CLASSES,
    replay,
    grouped,
    stack,
    combine,
    make_block,
    relative,
    summarize,
    save_result,
    report,
    read_result,
)
from evaluation.g41_refine import levels, auxiliary
from evaluation.g41_precision import adjust
from evaluation.g41_features import save_once
from evaluation.context import encode
from evaluation.g3 import inputs

PATH = DATA / "uit-train.jsonl"
MAP = {
    "Price": "price",
    "Packaging": "pack",
    "Texture": "feel",
    "Color": "color",
    "Scent": "scent",
    "Longevity": "lasting",
}
SENT = {"Positive": "pos", "Negative": "neg", "Neutral": "neu"}


def source():
    if sha(PATH) != "ddfac4aff117915f39c3e102db25dd042fbbc97ce9894d6ca8f127ee3144cdbb":
        raise ValueError("revision")
    pool = []
    for line in PATH.read_text(encoding="utf8").splitlines():
        r = json.loads(line)
        t = unicodedata.normalize("NFC", r["text"]).strip()
        if r["is_reply"] or private(t) or "@" in t or len(key(t)) < 12 or len(t) > 280:
            continue
        labels = {
            (MAP[v["aspect"]], SENT[v["sentiment"]])
            for v in r["quadruples"]
            if v["comment_type"] == "ProductReview" and v["aspect"] in MAP
        }
        if labels:
            pool.append((t, labels, r["video_id"]))
    prior = [
        r["text"] for r in load(ROOT / "data/pilot.json") + load(DIR / "eligible.json")
    ]
    prior.extend(
        r["text"]
        for n in ("challenge", "blind")
        for r in load(DATA / (n + ".json"))
        if r["index"] in (270, 278)
    )
    keep = unique_mask(prior + [p[0] for p in pool])[len(prior) :]
    pool = [r for r, ok in zip(pool, keep) if ok]
    y = np.array([[c in labels for c in CLASSES] for _, labels, _ in pool])
    locked(
        DOC / "uit.json",
        dict(
            source=sha(PATH),
            plan=sha(DOC / "TRANSFER.md"),
            script=sha(Path(__file__)),
            n=len(pool),
            videos=len({v for _, _, v in pool}),
            before=len(keep),
            labels={
                a: y[:, i : i + 3].sum(0).tolist()
                for i, (a, c) in enumerate(CLASSES)
                if a in MAP.values() and c == "pos"
            },
        ),
    )
    print(load(DOC / "uit.json"), flush=True)
    return [t for t, _, _ in pool], y


def learn():
    train, labels = source()
    target = [r["text"] for r in inputs()[0]]
    tf = [
        TfidfVectorizer(analyzer=a, ngram_range=n, min_df=2, sublinear_tf=True)
        for a, n in [("word", (1, 2)), ("char_wb", (2, 5))]
    ]
    lex = normalize(
        hstack([v.fit(train).transform(train + target) for v in tf]).tocsr()
    )
    f = encode(train + target)
    ph = np.hstack([f["review6"], f["review9"]])
    ph = normalize(ph - ph[: len(train)].mean(0))
    out = {}
    for name, x in [("lex", lex), ("pho", ph)]:
        pred = np.zeros((len(target), 42))
        for j, col in enumerate(labels.T):
            if col.sum() < 4:
                continue
            m = LogisticRegression(
                C=4, class_weight="balanced", max_iter=500, random_state=42
            ).fit(x[: len(train)], col)
            pred[:, j] = m.predict_proba(x[len(train) :])[:, 1]
        out[name] = pred
    return out


def main():
    start = perf_counter()
    save_once("uit", learn)
    rows, d, y, _, _, _, _, cache = replay()
    aux = auxiliary()[: len(rows)]
    lev = levels(rows)
    with np.load(EXP / "uit.npz") as z:
        extra = {k: relative(z[k]) for k in ("lex", "pho")}
    extra["dual"] = np.dstack(list(extra.values()))
    result = dict(
        script=sha(Path(__file__)),
        input=sha(DOC / "uit.json"),
        raw=sha(EXP / "uit.npz"),
        hashes={},
    )
    compatible = np.array([a in MAP.values() for a, c in CLASSES])
    for seed in (42, 137):
        key = str(seed)
        parts = []
        for i, (tr, te) in enumerate(grouped(rows, seed)):
            inner = combine(
                [
                    (b, make_block(f"{i}_{j}", tr[a], tr[b], cache, rows, seed))
                    for j, (a, b) in enumerate(grouped([rows[k] for k in tr], seed))
                ],
                len(tr),
            )
            outer = make_block(f"{i}_outer", tr, te, cache, rows, seed)
            scores = {}
            for name, add in extra.items():
                x = np.dstack([inner["pho"], aux[tr], add[tr]])
                z = np.dstack([outer["pho"], aux[te], add[te]])
                scores[name] = stack(x, y[tr], d["mask"][tr], z)["stack"]
            parts.append((te, scores))
        raw = combine(parts, len(rows))
        p, s = read_result("fourth" + key)
        for name, v in raw.items():
            # Replace half of the corrected branch (one sixth of blend).
            new = s["special"].copy()
            diff = (v - s["rechecked"]) / 6
            diff[:, 2::3] *= 0.5
            new += diff
            s["uit_" + name] = adjust(new, lev)
        s["mapped"] = np.where(compatible, s["uit_dual"], s["precision"])
        for k in ["uit_lex", "uit_pho", "uit_dual", "mapped"]:
            p[k] = (s[k] >= np.tile([0.38, 0.33, 0.25], 14)) & d["mask"]
        result["hashes"][key] = save_result("transfer" + key, p, s)
        block = summarize(rows, y, p, s, "uit_dual")
        result[key] = block
        report(
            dict(
                block,
                metrics={
                    k: block["metrics"][k]
                    for k in ("precision", "uit_lex", "uit_pho", "uit_dual", "mapped")
                },
            )
        )
    locked(DOC / "transfer.json", result)
    print("time", round(perf_counter() - start, 1))


if __name__ == "__main__":
    main()
