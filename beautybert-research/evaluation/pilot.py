"""Offline pilot. Validation labels never enter feature fitting, threshold selection or ranking."""

import hashlib
import json
import random
import re
import time
from collections import Counter

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.preprocessing import MultiLabelBinarizer

from annotation.server import ROOT, TAX, checked, gate
from scripts.audit import key

ASPECTS = list(TAX["common"])
for group in ("hair", "skin", "makeup"):
    ASPECTS.extend(TAX[group])
SENTS = ["pos", "neg", "neu"]
CLASSES = [(a, s) for a in ASPECTS for s in SENTS]


def truth(row):
    return {(t["aspect"], t["sent"]) for t in row["tags"]}


def validate(rows, *, exploratory_snapshot=None):
    pool = (ROOT / "data/pilot.json").read_bytes()
    manifest = json.loads(
        (ROOT.parent / "docs/beautybert/data-audit/selection.json").read_bytes()
    )
    if hashlib.sha256(pool).hexdigest() != manifest["sha256"]:
        raise ValueError("Pilot hash")
    originals = {r["id"]: r for r in json.loads(pool)}
    seen = set()
    for r in rows:
        if r["id"] not in originals or any(
            r[k] != v for k, v in originals[r["id"]].items()
        ):
            raise ValueError("Source")
        if (r["id"], r["blind"]) in seen or r["version"] != TAX["version"]:
            raise ValueError("Duplicate/version")
        if r["blind"] and (r["suggestions"] or (r["id"], False) not in seen):
            raise ValueError("Blind")
        if bool(r["tags"]) != (r["kind"] == "product"):
            raise ValueError("Missing labels")
        checked(r, r["tags"])
        seen.add((r["id"], r["blind"]))
    if not gate(rows)["passed"]:
        from annotation.server import closed_pilot

        if (
            exploratory_snapshot is None
            or not closed_pilot(exploratory_snapshot)
            or json.loads(exploratory_snapshot)["rows"] != rows
            or {r["id"] for r in rows if not r["blind"]} != set(originals)
        ):
            raise ValueError("Gate 2")
    return [r for r in rows if not r["blind"] and r["kind"] not in ("hard", "skip")]


def folds(rows):
    groups = [r["group"] for r in rows]
    families = [r["family"] for r in rows]
    if len(set(groups)) != 3 or len(set(key(r["text"]) for r in rows)) != len(rows):
        raise ValueError("Groups or duplicates")
    for train, test in StratifiedGroupKFold(3, shuffle=True, random_state=42).split(
        rows, groups, families
    ):
        for attr in ["family", "product"]:
            if {rows[i][attr] for i in train} & {rows[i][attr] for i in test}:
                raise ValueError("Leakage")
        if any(len({groups[i] for i in part}) < 3 for part in (train, test)):
            raise ValueError("Insufficient fold coverage")
        yield train, test


def bins(tags, classes):
    return MultiLabelBinarizer(classes=classes).fit_transform(tags)


def score(ref, pred, conditional):
    y = bins(ref, CLASSES)
    p = bins(pred, CLASSES)

    def aspects(data):
        return bins([{a for a, s in x} for x in data], ASPECTS)

    ya = aspects(ref)
    pa = aspects(pred)
    mask = ya.sum(0) > 0
    return dict(
        pair=float(f1_score(y, p, average="micro", zero_division=0)),
        aspect=float(f1_score(ya, pa, average=None, zero_division=0)[mask].mean())
        if mask.any()
        else None,
        sentiment=float(
            f1_score(
                y.reshape(-1, 3)[ya.ravel() > 0],
                bins(conditional, CLASSES).reshape(-1, 3)[ya.ravel() > 0],
                average="macro",
                zero_division=0,
            )
        )
        if mask.any()
        else None,
    )


def classifier(x, z, y):
    scores = []
    for col in y.T:
        if len(set(col)) < 2:
            scores.append(np.full(z.shape[0], col[0], float))
        else:
            scores.append(
                LogisticRegression(
                    C=3, class_weight="balanced", max_iter=500, random_state=42
                )
                .fit(x, col)
                .predict_proba(z)[:, 1]
            )
    return np.array(scores).T


keywords = [
    "giá|rẻ|đắt",
    "mùi|hương|thơm",
    "nắp|bao bì|vòi",
    "bết|khô|dính|mềm|mượt|rít",
    "ngứa|rát|kích ứng",
    "gàu|sạch|bọt",
    "gàu|da đầu",
    "rụng|gãy",
    "thấm",
    "ẩm",
    "sáng da|mờ thâm",
    "màu|tone",
    "trôi|bám|lì",
    "tán|vón",
]


def keyword_scores(t):
    z = np.zeros((len(ASPECTS), 3))
    for clause in re.split(r"[,.!?\n]|nhưng|tuy nhiên", t.lower()):
        for i, k in enumerate(keywords):
            if re.search(k, clause):
                label = (
                    1
                    if re.search(
                        "không tốt|không thích|kém|nhanh trôi|nồng|hơi khô|đắt|tệ|bết|ngứa|hắc|vón",
                        clause,
                    )
                    else 0
                    if re.search(
                        "tốt|đẹp|ưng|rẻ|thích|nhanh|mềm|thơm|mượt|lâu|sạch|giảm", clause
                    )
                    else 2
                )
                z[i, label] = 1
    return z.ravel()


def decode(scores, freq):
    out = []
    conditional = []
    for row in scores:
        out.append({CLASSES[i] for i, s in enumerate(row) if s >= 0.5})
        conditional.append(
            {
                (a, SENTS[int(np.argmax(v if v.max() > 0 else f))])
                for a, v, f in zip(ASPECTS, row.reshape(-1, 3), freq.reshape(-1, 3))
            }
        )
    return out, conditional


def neural(x, z, y, adapter):
    import torch
    from peft import LoraConfig, get_peft_model
    from pyvi import ViTokenizer
    from transformers import PhobertTokenizer, RobertaModel

    torch.manual_seed(42)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda":
        torch.cuda.reset_peak_memory_stats()
    source = ROOT / "data/phobert"
    encoder = RobertaModel.from_pretrained(
        source, add_pooling_layer=False, local_files_only=True, weights_only=True
    ).to(device)
    encoder.requires_grad_(False)
    tokenizer = PhobertTokenizer.from_pretrained(source, local_files_only=True)
    if adapter:
        encoder = get_peft_model(
            encoder, LoraConfig(r=8, lora_alpha=16, target_modules=["query", "value"])
        )

    def embed(strings):
        tokens = tokenizer(
            [ViTokenizer.tokenize(t) for t in strings],
            max_length=128,
            padding=True,
            truncation=True,
            return_tensors="pt",
            return_token_type_ids=False,
        ).to(device)
        h = encoder(**tokens).last_hidden_state
        return (h * tokens.attention_mask[:, :, None]).sum(
            1
        ) / tokens.attention_mask.sum(1, keepdim=True)

    if adapter:
        head = torch.nn.Linear(768, len(CLASSES)).to(device)
        opt = torch.optim.AdamW(
            [
                dict(
                    params=[p for p in encoder.parameters() if p.requires_grad],
                    lr=0.0002,
                ),
                dict(params=head.parameters(), lr=0.001),
            ]
        )
        weights = torch.tensor(
            np.clip((len(y) - y.sum(0)) / np.maximum(1, y.sum(0)), 1, 15),
            dtype=torch.float,
            device=device,
        )
        lossfn = torch.nn.BCEWithLogitsLoss(pos_weight=weights)
        encoder.train()
        for _ in range(3):
            order = torch.randperm(len(x)).tolist()
            for i in range(0, len(order), 2):
                idx = order[i : i + 2]
                opt.zero_grad()
                loss = lossfn(
                    head(embed([x[j] for j in idx])),
                    torch.tensor(y[idx], dtype=torch.float, device=device),
                )
                loss.backward()
                torch.nn.utils.clip_grad_norm_(
                    list(encoder.parameters()) + list(head.parameters()),
                    1.0,
                    error_if_nonfinite=True,
                )
                opt.step()
    encoder.eval()
    with torch.inference_mode():

        def features(texts):
            return torch.cat([embed(texts[j : j + 2]) for j in range(0, len(texts), 2)])

        if adapter:
            scores = head(features(z)).sigmoid().cpu().numpy()
            scores[:, y.sum(0) == 0] = 0
        else:
            scores = classifier(features(x).cpu().numpy(), features(z).cpu().numpy(), y)
    return scores, torch.cuda.max_memory_allocated() / 2**20 if device == "cuda" else 0


def evaluate(
    rows, models=("B0", "B1", "B2", "B3", "B4"), fractions=(0.25, 0.5, 0.75, 1.0)
):
    result = {}
    ref = [truth(r) for r in rows]
    n = len(rows)
    splits = list(folds(rows))
    for frac in fractions:
        work = []
        for tr, te in splits:
            ids = random.Random(42).sample(list(tr), len(tr))[: round(len(tr) * frac)]
            y = bins([ref[i] for i in ids], CLASSES)
            if len({rows[i]["group"] for i in ids}) < 3 or (y.sum(0) > 0).sum() < 2:
                break
            work.append((ids, te, y))
        if len(work) != 3:
            result[str(frac)] = {"skip": "insufficient support"}
            continue
        for name in models:
            p = [None] * n
            c = [None] * n
            peak = 0
            start = time.perf_counter()
            for ids, te, y in work:
                x = [rows[i]["text"] for i in ids]
                z = [rows[i]["text"] for i in te]
                freq = y.mean(0)
                if name == "B0":
                    s = np.zeros((len(z), len(freq)))
                    s[:, int(freq.argmax())] = 1
                elif name == "B1":
                    s = np.stack([keyword_scores(t) for t in z])
                elif name == "B2":
                    vec = TfidfVectorizer(
                        analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True
                    )
                    s = classifier(vec.fit_transform(x), vec.transform(z), y)
                else:
                    s, mem = neural(x, z, y, name == "B4")
                    peak = max(peak, mem)
                pp, cc = decode(s, freq)
                for i, a, b in zip(te, pp, cc):
                    p[i] = a
                    c[i] = b
            groups = {}
            for g in ("hair", "skin", "makeup"):
                idx = [i for i, r in enumerate(rows) if r["group"] == g]
                groups[g] = score(*[[v[i] for i in idx] for v in (ref, p, c)])
            stats = dict(
                score(ref, p, c),
                groups=groups,
                elapsed_s=time.perf_counter() - start,
                peak_mib=peak,
            )
            if frac == 1:
                stats["counts"] = [
                    [len(a & b), len(b - a), len(a - b)] for a, b in zip(ref, p)
                ]
                stats["errors"] = dict(
                    Counter(
                        t for r, a, b in zip(rows, ref, p) if a != b for t in flags(r)
                    )
                )
            result.setdefault(str(frac), {})[name] = stats
            print(
                f"{frac:.0%} {name} pair={stats['pair']:.4f} {stats['elapsed_s']:.1f}s",
                flush=True,
            )
    return result


def flags(r):
    yield r["group"]
    if r["kind"] == "service":
        yield "service"
    if any(t["implicit"] for t in r["tags"]):
        yield "implicit"
    if r["mixed"]:
        yield "mixed"
    if re.search(r"\b(không|chưa|chẳng)\b", r["text"], re.I):
        yield "negation"
    if re.search(r"\b(k|ko|dc|đc|sp|mn|mk)\b", r["text"], re.I):
        yield "teencode"


def bootstrap(rows, a, b):
    families = sorted({r["family"] for r in rows})
    if len(families) < 15:
        return None
    rng = np.random.default_rng(42)
    draws = rng.integers(len(families), size=(2000, len(families)))

    def dist(model):
        counts = np.array(
            [
                np.sum(
                    [v for r, v in zip(rows, model["counts"]) if r["family"] == k], 0
                )
                for k in families
            ]
        )
        tp, fp, fn = counts[draws].sum(1).T
        return 2 * tp / np.maximum(1, 2 * tp + fp + fn)

    return np.quantile(dist(a) - dist(b), [0.025, 0.975]).tolist()
