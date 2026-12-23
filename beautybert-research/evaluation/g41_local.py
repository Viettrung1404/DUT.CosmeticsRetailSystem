"""Localized descriptive evidence. Scores are ranking values, not probabilities."""

import re
from pathlib import Path

import numpy as np

from annotation.g41 import DOC, EXP, batch, load, locked, sha
from evaluation.evidence import eligible
from evaluation.g3 import CLASSES, inputs
from evaluation.g41_eval import (
    evaluate_unused,
    read_result,
    report,
    save_result,
    summarize,
)

CUES = {
    "price": r"(?:giá|sale|canh sale|mua|săn|chốt|đặt|deal)(?:\s+\w+){0,3}\s+\d{1,3}(?:[.,]\d{1,3})?\s*(?:k|nghìn|ngàn|đ|₫|vnd)|\d{1,3}\s*k(?:\s*(?:/|một|1)\s*(?:chai|cây|lọ|tuýp|thỏi|hộp))?",
    "feel": r"(?:(?:dạng|chất kem|kết cấu|chất son|kết cấu kem|chất serum|chất gel|chất dầu gội|chất)\s*:?\s*(?:hơi |khá )?(?:kem|lỏng|gel|sữa|nước|bột|đặc|sệt|dầu|thạch|mỏng|nhẹ|trong|y hình|loãng|bóng|lì|mịn)|(?:lỏng|loãng|sệt)(?: nhẹ| đặc| trong)?|đặc sánh|đặc nhẹ|mỏng nhẹ|bột trắng|hơi bóng)",
    "pack": r"(?:(?:lọ|chai|vỏ|hộp|bao bì|tuýp) (?:bằng |có |hơi )?(?:thủy tinh|thuỷ tinh|nhựa|màu \w+|vòi|tem|to|nhỏ|bé|dài)|tem (?:nhãn|mác|đầy đủ|chống hàng giả)|(?:vòi|nắp) (?:bấm|xịt|vặn))",
    "scent": r"(?:(?:mùi|hương) (?:như |giống |kiểu |hơi )?(?:hoa(?: hồng| nhài| cỏ)?|sữa|chanh|bưởi|dừa|thảo mộc|kẹo|trái cây|bạc hà|gừng|dâu|thuốc|trà xanh|nước hoa|chua|ngọt|nhẹ|cam|hóa chất)|không (?:có )?mùi)",
    "color": r"(?:(?:màu|tone|tông|màu son|màu sắc|thiên|ngả|lên màu)\s*:?\s*(?:hơi |về |là |khá )?(?:hồng|đỏ|cam|nâu|tím|san hô|đất|đậm|nhạt|trầm|nhẹ|bth|tạm|giống|\d{1,3})|(?:hồng|đỏ|cam|nâu) (?:đất|đào|gạch|cam|nâu|hồng|trầm|đậm)|màu (?:mình |em )?(?:chọn|đặt|mua) là|màu này (?:hợp|chỉ)|(?:tone|tông) (?:da|ấm|lạnh))",
    "clean": r"(?:ít|nhiều|có|tạo|tạo ít|tạo nhiều|không có) bọt|bọt (?:ít|nhiều)|sạch tạm",
    "lasting": r"(?:giữ|bám|lưu) (?:màu )?(?:được |khoảng |tầm )*\d{1,2}\s*(?:tiếng|giờ|h)|còn bám màu|độ (?:lì|bám) (?:tạm|trung bình|bình thường)",
    "effect": r"(?:(?:chưa|không) (?:thấy|rõ) (?:rõ )?(?:tác dụng|hiệu quả)|đẩy mụn)",
    "absorb": r"thẩm thấu (?:vừa|bình thường|trung bình|tạm)",
}
CUES = {a: re.compile(r"(?<!\w)(?:" + s + r")(?!\w)") for a, s in CUES.items()}
STANCE = re.compile(
    r"(?<!\w)(?:xinh|đẹp|ưng|thích|tốt|tệ|xấu|chê|chán|khó chịu|ghét|thơm|mê|chuẩn|tuyệt|dễ chịu|mượt|ok|ổn áp|sai|thất vọng|hài lòng|nồng|rất|quá|rẻ|hời|đắt|mắc|tiếc|xịn|siêu|nhanh|lâu|hợp lý|thoải mái|dễ thương|khó|chắc chắn|tươi sáng|rực rỡ|tự nhiên|ngọt ngào|không hợp|không giống|lỏng lẻo|bết|khô|dính|rít|kén)(?!\w)"
)
CUT = re.compile(r"[,;.!?…\n]|\b(?:nhưng|tuy nhiên|có điều|còn về|điểm trừ)\b")


def cues(text):
    low = text.lower()
    marks = []
    for a, rx in CUES.items():
        for m in rx.finditer(low):
            left = CUT.split(low[: m.start()])[-1][-20:]
            right = CUT.split(low[m.end() :])[0][:20]
            if re.search(
                r"\b(?:không|chưa|chẳng|k|ko|hết|kém|sai|lệch|khó|quá|ghét|thích|ưng|khen|chê|bị)\s*$",
                left,
            ):
                continue
            if a == "effect" and ("chưa dùng" in low or "chưa sử dụng" in low):
                continue
            if a == "feel" and re.search(r"(?:nắp|vòi|khớp|vặn|vỏ|tem)\s*$", left):
                continue
            strong = not STANCE.search(left + " " + right)
            if a == "feel" and m[0] in (
                "mỏng nhẹ",
                "chất son mịn",
                "kết cấu nhẹ",
                "kết cấu: nhẹ",
            ):
                strong = False
            marks.append((a, m.start(), m.end(), strong))
    return marks


def local(rows, s):
    v = s.copy().reshape(len(s), 14, 3)
    for i, r in enumerate(rows):
        grouped = {}
        for a, l, h, strong in cues(r["text"]):
            grouped[a] = max(grouped.get(a, 0), 2 if strong else 1)
        for j, (a, _) in enumerate(CLASSES[::3]):
            pos, neg, neu = v[i, j]
            level = grouped.get(a, 0)
            if level == 2:
                v[i, j, 2] = max(neu, 0.56 if max(pos, neg) < 0.55 else 0.39)
            elif level == 1 and neu >= 0.16:
                v[i, j, 2] = max(neu, 0.35)
            elif not level and max(pos, neg) >= 0.5:
                v[i, j, 2] = neu * 0.78
    return v.reshape(len(s), 42)


def compute(name, rows):
    p, s = read_result("first" + name)
    mask = eligible([r["group"] for r in rows])
    blend = (s["aug"] + s["span"]) / 2
    for k, x, t in [
        ("mix", blend, 0.25),
        ("conservative", blend, 0.38),
        ("local", local(rows, blend), 0.33),
    ]:
        s[k] = x
        p[k] = (x >= np.tile([0.38, 0.33, t], 14)) & mask
    return p, s


def main():
    rows, _, y = inputs()
    first = load(DOC / "first.json")
    out = dict(
        script=sha(Path(__file__)),
        plan=sha(DOC / "LOCAL.md"),
        first=sha(DOC / "first.json"),
        hashes={},
    )
    for key in ["42", "137", "_external"]:
        if sha(EXP / ("first" + key + ".npz")) != first["hashes"][key.strip("_")]:
            raise ValueError("Scores")
        p, s = compute(
            key, rows if key != "_external" else batch("challenge") + batch("blind")
        )
        out["hashes"][key] = save_result("second" + key, p, s)
        block = (
            summarize(rows, y, p, s, "local")
            if key != "_external"
            else evaluate_unused("second_external", "local")
        )
        out[key if key != "_external" else "challenge"] = block
        report(block)
    locked(DOC / "second.json", out)


if __name__ == "__main__":
    main()
