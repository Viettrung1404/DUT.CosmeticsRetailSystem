"""P14. Local, positive-only weak spans, disjoint external group partition."""

import random
import re
from collections import Counter
from pathlib import Path

import numpy as np

from annotation.gate4 import DATA, DOC, EXP, load, locked, prepare, sha
from annotation.round2_data import private, unique_mask
from annotation.server import TAX, checked
from evaluation.g3 import inputs, truth
from evaluation.g3_models import model_scores
from evaluation.round2_eval import extended
from evaluation.round2_replay import validate
from evaluation.two_stage import predict_fold
from evaluation.verify_pairs_base import context, fit

PATTERNS = [
    (
        "reaction",
        "neg",
        r"(?:bị |gây |nổi |lên )+(?:mụn(?: ẩn| đỏ| li ti)?|kích ứng|mẩn đỏ|dị ứng)|châm chích|nóng rát|đỏ rát|rát da",
    ),
    (
        "feel",
        "neg",
        r"(?:hơi |quá |rất |khá |bị )(?:khô|bết|dính|rít|nhờn|bí|nặng mặt)|khô (?:môi|tóc|da)|bết dính|bí da|khô xơ",
    ),
    ("absorb", "neg", r"(?:lâu|chậm|khó) thấm|thấm (?:hơi )?(?:chậm|lâu)"),
    (
        "effect",
        "neg",
        r"(?:không|ko|k) (?:có |thấy )?(?:hiệu quả|cải thiện|tác dụng|thay đổi)",
    ),
    (
        "scent",
        "neg",
        r"(?:mùi|hương) (?:quá |khá |hơi |rất )?(?:nồng|hắc|khó chịu|hôi)",
    ),
    (
        "color",
        "neg",
        r"(?:lệch|sai) màu|màu (?:không|ko|k) (?:đúng|giống|hợp|đẹp)|màu (?:quá|hơi) (?:đậm|nhạt|chói)",
    ),
    (
        "lasting",
        "neg",
        r"(?:dễ|nhanh|mau) (?:trôi|phai)|(?:trôi|phai) (?:nhanh|mau)|(?:không|ko|k) (?:bám|lì|bền màu)",
    ),
    ("loss", "neg", r"rụng (?:tóc )?(?:quá |rất )?nhiều|rụng hơn"),
    ("apply", "neg", r"khó (?:tán|đánh)|vón cục"),
    (
        "color",
        "neu",
        r"(?:màu|tone|tông|thiên|ngả) (?:hơi |về |là )?(?:hồng|đỏ|cam|nâu|tím|san hô|đất)(?: (?:đào|đất|gạch|cam|nâu|đỏ|hồng|đậm|nhạt|trầm))?",
    ),
    (
        "feel",
        "neu",
        r"(?:dạng|chất|kết cấu|kiểu) (?:kem|lỏng|gel|sữa|nước|đặc|sệt|tinh chất|dầu|thạch)(?: (?:lỏng|đặc|sệt|trong))?|(?:kem|serum|gel) (?:hơi )?(?:lỏng|đặc|sệt)",
    ),
    (
        "scent",
        "neu",
        r"mùi (?:như |giống )?(?:hoa(?: hồng| nhài| cỏ)?|sữa|chanh|bưởi|dừa|thảo mộc|kẹo|trái cây|bạc hà|dâu|thuốc|trà xanh|nước hoa|kiểu \w+)",
    ),
    (
        "pack",
        "neu",
        r"(?:chai|hộp|lọ|vỏ|bao bì) (?:thủy tinh|thuỷ tinh|nhựa|màu \w+|có vòi)",
    ),
    ("clean", "neu", r"(?:ít|nhiều|có|tạo|tạo ít|tạo nhiều) bọt"),
    ("price", "neu", r"giá (?:là |khoảng |tầm )?\d{1,3}\s?(?:k|nghìn|ngàn)"),
    (
        "lasting",
        "neu",
        r"(?:giữ|bám|lưu) màu (?:được |khoảng |tầm )*\d{1,2} (?:tiếng|giờ)",
    ),
]
NO = re.compile(
    r"\b(?:không|ko|k|chẳng|chưa|đừng|khỏi|hết|giảm|hề|ít)(?:\s+\w+){0,2}\s*$"
)
STANCE = re.compile(
    r"\b(?:đẹp|xinh|ưng|yêu|thích|tốt|tệ|xấu|chê|chán|khó chịu|ưng ý|ghét|thơm|mê|chuẩn|tuyệt|dễ chịu|mượt|ok|sai|thất vọng|hài lòng|nồng|rất|quá)\b"
)


def suggest(row):
    text = row["text"].lower()
    if len(text) != len(row["text"]) or re.search(
        r"\bchưa (?:dùng|thử|xài|sử dụng)\b", text
    ):
        return []
    tags = []
    for aspect, sent, pattern in PATTERNS:
        if aspect not in TAX["common"] | TAX[row["group"]]:
            continue
        for m in re.finditer(r"(?<!\w)(?:" + pattern + r")(?!\w)", text):
            a, b = m.span()
            before = re.split(r"[,;.!?\n]|\bnhưng\b", text[:a])[-1]
            after = re.split(r"[,;.!?\n]|\bnhưng\b", text[b:])[0]
            if NO.search(before) or re.match(
                r"\s*(?:đâu|gì cả|như trước nữa)\b", after
            ):
                continue
            if sent == "neu" and STANCE.search(before[-22:] + " " + after[:22]):
                continue
            if any(a < r["end"] and b > r["start"] for r in tags):
                continue
            tags.append(dict(aspect=aspect, sent=sent, start=a, end=b, implicit=False))
    return checked(row, tags)


def select(rest):
    items = []
    for r in rest:
        tags = suggest(r)
        if tags and not private(r["text"]):
            items.append(
                dict(
                    **r,
                    tags=tags,
                    source="weak_local_patterns",
                    contrast=bool(
                        re.search(
                            r"\b(nhưng|tuy nhiên|mà|mỗi tội|trừ điểm)\b",
                            r["text"],
                            re.I,
                        )
                    ),
                )
            )
    random.Random(401).shuffle(items)
    items.sort(key=lambda v: (not v["contrast"], -len(v["tags"])))
    accepted = []
    per = Counter()
    by = Counter()
    for r in items:
        key = (r["group"], r["tags"][0]["sent"])
        if per[r["family"]] >= 4 or by[key] >= 24:
            continue
        accepted.append(r)
        per[r["family"]] += 1
        by[key] += 1
    return accepted


def summarize(rows):
    return dict(
        n=len(rows),
        families=len(set(r["family"] for r in rows)),
        groups=dict(Counter(r["group"] for r in rows)),
        contrast=sum(r["contrast"] for r in rows),
        pairs=dict(
            Counter(t["aspect"] + "_" + t["sent"] for r in rows for t in r["tags"])
        ),
    )


def get_data():
    new, rest = prepare()
    rows, d, y = inputs()
    extra = validate()
    weak = select(rest)
    if (
        not weak
        or not unique_mask([r["text"] for r in rows + extra + new + weak]).all()
    ):
        raise ValueError("Duplicates")
    for k in ["family", "product", "id"]:
        if {r[k] for r in weak} & {r[k] for r in rows + new}:
            raise ValueError("Weak overlap")
    # Quality proxy only on the 60 permanent training rows. Neither score nor tags affect selection.
    agree = Counter()
    total = Counter()
    for r in extra:
        for t in suggest(r):
            label = (t["aspect"], t["sent"])
            total[t["sent"]] += 1
            agree[t["sent"]] += int(label in truth(r))
    locked(DATA / "weak.json", weak)
    report = dict(
        **summarize(weak),
        training_proxy=dict(agreed=dict(agree), total=dict(total)),
        file=sha(DATA / "weak.json"),
        code=sha(Path(__file__)),
        split=sha(DOC / "split.json"),
    )
    locked(DOC / "p14.json", report)
    return rows, d, y, extra, new, weak


def features(d, extra, new, weak):
    path = EXP / "features.npz"
    version = sha(DOC / "p14.json")
    if not path.exists():
        f = extended(d, extra + new + weak)
        with path.with_suffix(".tmp").open("wb") as out:
            np.savez(out, version=version, **f)
        path.with_suffix(".tmp").replace(path)
    with np.load(path) as z:
        if z["version"].item() != version:
            raise ValueError("Feature drift")
        return {k: z[k] for k in ["spans", "word6", "word9", "lex"]}


def main():
    rows, d, y, extra, new, weak = get_data()
    print(load(DOC / "p14.json"), flush=True)
    f = features(d, extra, new, weak)
    # Match Gate 3T for the full external fit. Exclude weak rows from baseline.
    n = len(rows) + len(extra)
    te = np.arange(n, n + len(new))
    raw = {k: v[f["spans"][:, 0] < n + len(new)] for k, v in f.items()}
    train = dict(enumerate(rows + extra))
    path = EXP / "base.npz"
    if not path.exists():
        base = model_scores(raw, train, te)
        base.update(predict_fold(raw, train, te))
        base.update(
            {"new_" + k: v for k, v in fit(raw, context(raw), train, te).items()}
        )
        with path.with_suffix(".tmp").open("wb") as fp:
            np.savez(fp, version=sha(DOC / "p14.json"), **base)
        path.with_suffix(".tmp").replace(path)
    locked(
        DOC / "features.json", dict(features=sha(EXP / "features.npz"), base=sha(path))
    )
    print("P14+external features prepared")


if __name__ == "__main__":
    main()
