"""Read-only diagnostics for the locked BeautyBERT v1 train3 OOF predictions.

Run with Python 3.10+ and NumPy. Pass the beautybert-research directory.
Uses an explicit allowlist. No project imports, inference, downloads or file writes.
Only aggregates are printed. No review text, family identifiers or row IDs.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import numpy as np

BASE_SHA = "a0aa4fbb904eb2d2cc9029e2774e872596a165f069d7a171a90b79d0ce8d3994"
TRAIN_SHA = "e26bbc5d5cf7b5605e3c7d6dd33f3981294eb338a11c9d259395d3f6f09e4868"
ASPECTS = ("price scent pack feel reaction absorb moisture effect clean oil_control "
           "uv finish scalp loss color lasting apply longevity projection").split()
POLS = ["pos", "neg", "neu"]
EXPECTED = {42: (4630, 1033, 1062), 137: (4497, 883, 1195)}
STACK = {42: (4555, 967, 1137), 137: (4478, 946, 1214)}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def checked_path(root, rel):
    p = root / rel
    require(p.resolve() == p, "Unexpected symbolic link in an input path")
    return p


def load_rows(path, digest, size):
    raw = path.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == digest, "Training snapshot hash mismatch")
    rows = [json.loads(line) for line in raw.splitlines()]
    require(len(rows) == size and all(r["split"] == "train" for r in rows),
            "Unexpected training snapshot")
    return rows


def truth(rows):
    y = np.zeros((len(rows), len(ASPECTS), 3), bool)
    for i, r in enumerate(rows):
        for tag in r["tags"]:
            y[i, ASPECTS.index(tag["aspect"]), POLS.index(tag["sent"])] = True
    return y


def counts(y, p):
    return tuple(int(z.sum()) for z in (y & p, ~y & p, y & ~p))


def summary(y, p):
    t, f, n = counts(y, p)
    return dict(n=len(y), tp=t, fp=f, fn=n, micro=2*t/(2*t+f+n) if 2*t+f+n else None)


def breakdown(y, p):
    has_y, has_p = y.any(-1, keepdims=True), p.any(-1, keepdims=True)
    fp, fn = ~y & p, y & ~p
    wrong = (has_y & has_p & ~(y & p).any(-1, keepdims=True))
    # A swap can cost one FP and one FN. Count each label exactly once.
    parts = dict(fp_absent_aspect=int((fp & ~has_y).sum()),
                 fn_missing_aspect=int((fn & ~has_p).sum()),
                 fp_wrong_sent_only=int((fp & wrong).sum()),
                 fn_wrong_sent_only=int((fn & wrong).sum()),
                 fp_extra_sent_with_hit=int((fp & (y & p).any(-1, keepdims=True)).sum()),
                 fn_other_sent_with_hit=int((fn & (y & p).any(-1, keepdims=True)).sum()))
    require(sum(parts.values()) == int((y != p).sum()), "Error totals do not match")
    # Replace sentiments only on aspects found by both reference and model.
    ideal = np.where(has_y & has_p, y, p)
    return dict(**summary(y, p), **parts, oracle_sent_on_shared_aspects=summary(y, ideal)["micro"])


def signatures(row):
    parts = re.findall(r"[^,.;!?\n…|@]+", row["text"])
    return {" ".join(c.casefold().split()) for c in parts if len(c.split()) >= 4}


def overlap(root, seed, rows, n):
    # The outer lexical/phrase branches use all training rows plus eligible extras.
    files = [checked_path(root, f"experiments/beauty-v1/cv3-{seed}-{j}-lex-out.npz")
             for j in range(3)]
    if not all(f.is_file() for f in files):
        return None
    sig = [signatures(r) for r in rows]
    fam = [r["family"] for r in rows]
    seen = np.zeros(n, int)
    shared = np.zeros(n, bool)
    for file in files:
        with np.load(file, allow_pickle=False) as z:
            tr, te = z["tr"], z["te"]
        require(all(a.ndim == 1 and a.dtype.kind in "iu" for a in (tr, te))
                and np.array_equal(np.sort(np.r_[tr, te]), np.arange(n)), "Invalid fold")
        held = {fam[i] for i in te}
        require(held.isdisjoint(fam[i] for i in tr), "Fold family overlap")
        train_sig = set()
        for i in tr:
            train_sig.update(sig[i])
        for i in range(n, len(rows)):
            if fam[i] not in held:
                train_sig.update(sig[i])
        for i in te:
            shared[i] = bool(train_sig & sig[i])
        seen[te] += 1
    require((seen == 1).all(), "Rows do not have exactly one held-out prediction")
    return shared


def prediction(path, key, y, expected):
    with np.load(path, allow_pickle=False) as z:
        p = z[key]
    require(p.dtype == np.bool_ and p.shape == (len(y), 57), "Unexpected prediction array")
    p = p.reshape(y.shape)
    require(counts(y, p) == expected, "OOF counts differ from the handoff")
    return p


def paired(y, p, q, rows):
    _, ids = np.unique([r["family"] for r in rows], return_inverse=True)
    k = int(ids.max()) + 1
    draws = np.random.default_rng(137).multinomial(k, np.full(k, 1/k), size=2000)
    def boot(pred):
        data = np.stack([np.bincount(ids, weights=v.sum((1, 2)), minlength=k)
                         for v in (y & pred, y, pred)], axis=1)
        t, a, b = (draws @ data).T
        return 2*t/np.maximum(1, a+b)
    return dict(delta_pp=100*(summary(y, p)["micro"]-summary(y, q)["micro"]),
                ci95_pp=np.percentile(100*(boot(p)-boot(q)), [2.5, 97.5]).tolist())


def audit(root):
    base = load_rows(checked_path(root, "data/beauty-v1/base.jsonl"), BASE_SHA, 3498)
    train = load_rows(checked_path(root, "data/beauty-v1/train3.jsonl"), TRAIN_SHA, 4088)
    require(train[:len(base)] == base, "Training order mismatch")
    y = truth(base)
    out = {}
    for seed in EXPECTED:
        p = prediction(checked_path(root, f"experiments/beauty-v1/aug-3-{seed}.npz"),
                       "phrase_global", y, EXPECTED[seed])
        multi = y.any(1).sum(1) >= 2
        slices = dict(multiple_polarities=multi, other_rows=~multi,
                      opposite_same_aspect=(y[:, :, 0] & y[:, :, 1]).any(1))
        shared = overlap(root, seed, train, len(base))
        if shared is not None:
            slices.update(shared_with_fold_train=shared, novel_to_fold_train=~shared,
                          novel_and_multiple=~shared & multi, shared_and_multiple=shared & multi)
        qfile = checked_path(root, f"experiments/beauty-v1/pred-3-{seed}.npz")
        delta = None
        if qfile.is_file():
            q = prediction(qfile, "stack_global", y, STACK[seed])
            delta = paired(y, p, q, base)
        out[seed] = dict(overall=breakdown(y, p), fold_overlap_available=shared is not None,
                         phrase_minus_stack=delta,
                         by_slice={k: breakdown(y[v], p[v]) for k, v in slices.items()},
                         by_sentiment={s: summary(y[:, :, j], p[:, :, j]) for j, s in enumerate(POLS)},
                         by_aspect={a: breakdown(y[:, j], p[:, j]) for j, a in enumerate(ASPECTS)})
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="Local beautybert-research folder")
    args = parser.parse_args()
    try:
        print(json.dumps(audit(args.root.resolve()), indent=2, allow_nan=False))
    except (ValueError, OSError, KeyError) as err:
        parser.exit(1, f"Stopped: {err}\n")
