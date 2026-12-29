"""Gate 3 remediation. No model sees the reserved reviews."""

import json
import random
import re
import unicodedata
from collections import Counter
from datetime import datetime
from difflib import SequenceMatcher

import numpy as np
from scipy.spatial.distance import cdist
from sklearn.feature_extraction.text import CountVectorizer

from annotation.server import closed_pilot
from evaluation.g3 import CLASSES, LOCAL, ROOT, inputs, save, sha
from scripts.audit import digest, domain, key, norm, privacy
from scripts.audit import sha as SOURCE

DOC = ROOT.parent / "docs/beautybert/Gate3R"
DIR = ROOT / "data/round2"
STEPS = ["R1", "R2", "R3", "R4", "R5", "Gate3R"]
# Manually reviewed titles at the pinned revision. One listing per distinct line.
LINES = {
    "skin": [
        314,
        320,
        321,
        322,
        323,
        324,
        325,
        326,
        327,
        328,
        330,
        331,
        333,
        335,
        336,
        337,
        339,
        340,
        341,
        342,
        344,
        345,
        346,
        350,
        352,
        353,
        358,
        359,
        363,
        364,
        365,
        367,
        368,
        374,
        380,
        382,
        385,
        389,
        390,
        393,
        397,
        402,
        408,
        412,
        415,
        416,
        417,
    ],
    "makeup": [
        210,
        211,
        212,
        216,
        237,
        239,
        240,
        249,
        258,
        261,
        266,
        273,
        276,
        279,
        284,
        286,
        287,
        292,
        293,
        299,
        310,
    ],
    "hair": [
        1,
        2,
        6,
        10,
        18,
        27,
        28,
        29,
        32,
        41,
        43,
        48,
        49,
        50,
        52,
        54,
        59,
        61,
        62,
        63,
        67,
        71,
        73,
        74,
        80,
        83,
        85,
        86,
        93,
        96,
        102,
    ],
}


def load(p):
    return json.loads(p.read_bytes())


def advance(step=None, status=None, note="", evidence=(), decision=None):
    f = DOC / "ledger.jsonl"
    events = (
        [json.loads(line) for line in f.read_text(encoding="utf8").splitlines()]
        if f.exists()
        else []
    )
    states = {
        k: dict(status="PENDING", decision=None, note="", files={}) for k in STEPS
    }
    for event in events:
        for name, h in event["files"].items():
            if sha(DOC / name) != h:
                raise ValueError(name)
        states[event["id"]] = event

    def current():
        return next((k for k, v in states.items() if v["status"] != "DONE"), "STOP")

    if step:
        if step != current() or (status == "DONE" and not evidence):
            raise ValueError("Order/evidence")
        event = dict(
            id=step,
            time=datetime.now().astimezone().isoformat(),
            status=status,
            note=note,
            decision=decision,
            files={p: sha(DOC / p) for p in evidence},
        )
        if events and all(events[-1][k] == v for k, v in event.items() if k != "time"):
            return current()
        with f.open("a", encoding="utf8") as fp:
            fp.write(json.dumps(event, ensure_ascii=False) + "\n")
        states[step] = event
        events.append(event)
    if events:
        save(
            DOC / "STATE.json",
            dict(updated=events[-1]["time"], next=current(), steps=states),
        )
        lines = [
            "# BeautyBERT · Xét lại Gate 3",
            "",
            f"Bước tiếp theo **{current()}** · [Kế hoạch](PLAN.md) · [Nhật ký](ledger.jsonl) · [Gate 3 lần đầu](../Gate3/REPORT.md)",
            "",
            "| Mốc | Thực hiện | Kết luận | Việc cần làm và kết quả | Bằng chứng |",
            "|---|---|---|---|---|",
        ]
        for k, v in states.items():
            links = " · ".join(f"[{p}]({p})" for p in v["files"])
            lines.append(
                f"| {k} | {v['status']} | {v['decision'] or '—'} | {v['note']} | {links} |"
            )
        (DOC / "ROADMAP.md").write_text("\n".join(lines) + "\n", encoding="utf8")
    return current()


def audit():
    from evaluation.g3_check import check

    check()
    rows, _, y = inputs()
    flags = load(LOCAL / "review_flags.json")
    if len(flags) != 62:
        raise ValueError("Flags")
    with np.load(LOCAL / "P13.npz") as models:
        pho, lex = models["pho_selected"], models["lex_attention"]
    p10 = np.load(ROOT / "experiments/p10/polarity.npz")["selected"]
    out = []
    for entry in flags:
        i = entry["index"]
        r = rows[i]
        a = y[i].astype(bool)
        if not (((a != p10[i]).sum() >= 3) or (a.any() != p10[i].any())):
            raise ValueError("Flag drift")
        reasons = []
        if not a.any():
            reasons.append("empty_label")
        if not p10[i].any():
            reasons.append("empty_prediction")
        if re.search(
            r"\b(không|ko|k|chưa|chẳng|khum|nhưng|mà|tuy nhiên)\b", r["text"], re.I
        ):
            reasons.append("negation_or_contrast")
        if re.search(r"ship|giao|đóng gói|shop", r["text"], re.I):
            reasons.append("service_cue")
        if len(r["tags"]) > 1:
            reasons.append("several_spans")
        if any(t["implicit"] for t in r["tags"]):
            reasons.append("implicit")
        if any(
            re.search(r"\b(không|chưa|ko|k|chẳng)\s*$", r["text"][: t["start"]], re.I)
            for t in r["tags"]
        ):
            reasons.append("check_left_boundary")
        extra = np.flatnonzero(~a & pho[i] & lex[i])
        missed = np.flatnonzero(a & ~pho[i] & ~lex[i])
        if len(extra):
            reasons.append("both_predict_extra")
        if len(missed):
            reasons.append("both_miss")
        if np.array_equal(a, pho[i]):
            reasons.append("resolved_P13")
        if np.any(
            (a.reshape(-1, 3) != pho[i].reshape(-1, 3)).any(1)
            & a.reshape(-1, 3).any(1)
            & pho[i].reshape(-1, 3).any(1)
        ):
            reasons.append("polarity")
        out.append(
            dict(
                index=i,
                group=r["group"],
                id=r["id"],
                flags=reasons,
                extra=[CLASSES[j] for j in extra],
                missed=[CLASSES[j] for j in missed],
            )
        )
    save(DIR / "triage.json", out)
    report = dict(
        rows=len(out),
        groups=Counter(v["group"] for v in out),
        signals=Counter(s for v in out for s in v["flags"]),
        extra=Counter(a for v in out for a, s in v["extra"]),
        missed=Counter(a for v in out for a, s in v["missed"]),
        changed=0,
        sha256=sha(DIR / "triage.json"),
    )
    save(DOC / "audit.json", report)
    print(report, flush=True)
    advance(
        "R1",
        "DONE",
        "Đối chiếu 62 câu với hai dự đoán ngoài mẫu. Giữ nguyên 299 câu.",
        ["audit.json"],
    )


def private(t):
    return bool(
        privacy.search(t)
        or re.search(
            r"\d{5}|(?:\d\D{0,2}){7}|[<>]|[\x00-\x08]|gmail|www\.|sđt|sdt\b|điện thoại|hotline|fb\b",
            t,
            re.I,
        )
    )


def unique_mask(texts):
    keys = [key(t) for t in texts]
    sizes = np.array(list(map(len, keys)))
    counts = (
        CountVectorizer(analyzer="char", lowercase=False).fit_transform(keys).toarray()
    )
    keep = np.ones(len(keys), bool)
    for i, k in enumerate(keys):
        # Character multiset overlap is an upper bound on matched characters.
        cand = np.flatnonzero(
            keep[:i] & (abs(sizes[:i] - len(k)) <= 0.100001 * (sizes[:i] + len(k)))
        )
        if not len(cand):
            continue
        dist = cdist(counts[i : i + 1], counts[cand], metric="cityblock")[0]
        for j in cand[dist <= 0.100001 * (sizes[cand] + len(k))]:
            if SequenceMatcher(None, k, keys[j], autojunk=False).ratio() >= 0.9:
                keep[i] = False
                break
    return keep


def split():
    source = ROOT / "data/audit/lazada.json"
    if sha(source) != SOURCE:
        raise ValueError("Source")
    arr = load(source)
    old = load(ROOT / "data/pilot.json")
    rng = random.Random(42)
    reserved = {k: sorted(rng.sample(ids, 6)) for k, ids in LINES.items()}
    allrows = []
    for g, ids in LINES.items():
        for i in ids:
            product = arr[i]
            if (
                domain(i, norm(product["product_information"]["product_info"][:130]))
                != g
            ):
                raise ValueError(i)
            for review in product["reviews"]:
                text = unicodedata.normalize("NFC", review["comment"] or "").strip()
                if not 22 <= len(text) <= 280 or private(text) or len(key(text)) < 12:
                    continue
                pid = product["product_id"]
                uid = digest(SOURCE + str(pid) + str(review["review_id"]) + text)[:20]
                allrows.append(
                    dict(id=uid, group=g, product=pid, family=pid, index=i, text=text)
                )
    rng.shuffle(allrows)
    allrows.sort(key=lambda r: r["index"] not in reserved[r["group"]])
    mask = unique_mask([r["text"] for r in old + allrows])
    if not mask[: len(old)].all():
        raise ValueError("Unexpected pilot duplicate")
    test = []
    dev = []
    for r, ok in zip(allrows, mask[len(old) :]):
        if ok:
            (test if r["index"] in reserved[r["group"]] else dev).append(r)
    groups = [{r["product"] for r in rows} for rows in [old, test, dev]]
    if len(set.union(*groups)) != sum(map(len, groups)) or len(groups[1]) != 18:
        raise ValueError("Product overlap")
    for name, items in [("reserve", test), ("eligible", dev)]:
        save(DIR / f"{name}.json", items)
    report = dict(
        source=SOURCE,
        reserve=Counter(r["group"] for r in test),
        eligible=Counter(r["group"] for r in dev),
        families=list(map(len, groups)),
        duplicates=int((~mask).sum()),
        seed=42,
        sha256={n: sha(DIR / f"{n}.json") for n in ["reserve", "eligible"]},
    )
    save(DOC / "split.json", report)
    print(report, flush=True)
    advance(
        "R2", "DONE", "Tách riêng sản phẩm dự trữ trước khi chấm điểm.", ["split.json"]
    )


def rank():
    from evaluation.context import encode
    from evaluation.evidence import eligible, pool, words
    from evaluation.local import restore, word_scores

    dev = load(DIR / "eligible.json")
    if sha(DIR / "eligible.json") != load(DOC / "split.json")["sha256"]["eligible"]:
        raise ValueError("Cohort")
    ix = [
        i
        for i, r in enumerate(dev)
        if re.search(
            r"thấm|khô|bết|bít|dính|nhờn|mụn|mượt|rụng|mùi|hương|ngứa|rát|trôi|tróc|bám|lì|lỳ|màu|tán|vón|bình thường|gàu|bọt|da đầu|ẩm|rít|kích ứng|nhưng|nồng|hắc|xơ|ngứa|không hợp|thất vọng|phai|bong",
            r["text"],
            re.I,
        )
    ]
    rows = [dev[i] for i in ix]
    texts = [r["text"] for r in rows]
    print("Scoring", len(texts), flush=True)
    enc = encode(texts)
    enc["lex"] = words(texts, enc["spans"])
    heads, name, t = restore()
    w = word_scores(enc, heads, slice(None))
    mask = eligible([r["group"] for r in rows])

    def scores(k):
        return np.where(mask, pool(w[k], enc["spans"][:, 0], np.arange(len(rows))), 0)

    z = scores(name)
    lexical = scores("lex")
    ranking = []
    for i, r in enumerate(rows):
        txt = r["text"].lower()
        negative = bool(
            re.search(
                r"hơi (khô|dính|rít|nồng|bết|hắc|mắc|ít|đắt)|khó tán|không (hợp|thích|ưng|hiệu quả)|thất vọng|quá (nồng|khô)|nhanh (trôi|phai)|dễ (trôi|phai)|bong|vón|bết|rụng nhiều|khô (môi|tóc)|nổi mụn|nóng rát|ngứa|châm chích|khô xơ|không bám|không lì|không giống|lệch màu|chậm thấm|lâu thấm|bí da|gàu hơn|rát|hắc|bị (mụn|gàu|khô|rụng)|không thấy|ko thấy|chưa thấy|trôi nhanh",
                txt,
            )
        )
        neutral = bool(
            re.search(
                r"bình thường|tạm|cũng được|không rõ|như cũ|vẫn vậy|mùi (như|giống|hoa|kiểu|hơi)|dạng (gel|lỏng|kem)|chất (gel|kem|lỏng)|ít bọt|nhiều bọt|màu (hồng|đỏ|cam|nâu)|lỏng|đặc|trung bình",
                txt,
            )
        )
        conflict = bool(
            re.search(
                r"nhưng|tuy nhiên|có điều|mỗi tội|ngoại trừ|trừ điểm|điểm trừ", txt
            )
        )
        diff = int(((z[i] >= t) != (lexical[i] >= t)).sum())
        val = (
            2.1 * negative
            + 1.2 * neutral
            + 1.2 * conflict
            + min(diff, 3) * 0.28
            + 2.2 * z[i, 1::3].max()
            + 1.8 * z[i, 2::3].max()
        )
        if re.search(r"chưa (dùng|xài|sử dụng|thử)|mới nhận|chưa biết", txt):
            val -= 1
        if len(txt) > 205:
            val -= 0.75
        if enc["lengths"][i] <= 128:
            ranking.append(
                dict(
                    i=ix[i],
                    score=float(val),
                    negative=negative,
                    neutral=neutral,
                    diff=diff,
                    conflict=conflict,
                )
            )
    ranking.sort(key=lambda x: -x["score"])
    save(DIR / "ranking.json", ranking)
    print("Ranked", len(ranking), flush=True)


if __name__ == "__main__":
    DIR.mkdir(exist_ok=True)
    if not closed_pilot((ROOT / "data/session.json").read_bytes()):
        raise ValueError("Pilot")
    if advance() == "R1":
        advance("R1", "IN_PROGRESS", "Kiểm tra lại hồ sơ P10 và P13.", ["PLAN.md"])
        audit()
    if advance() == "R2":
        split()
    if advance() == "R3" and not (DIR / "ranking.json").exists():
        advance("R3", "IN_PROGRESS", "Xếp hạng riêng các câu phát triển trên máy.")
        rank()
