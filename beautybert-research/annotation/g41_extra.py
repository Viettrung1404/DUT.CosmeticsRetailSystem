"""A second, high-recall text screen after the first 120 labels. Training side only."""

import random
import re
from collections import Counter
from pathlib import Path

from annotation.g41 import (
    DATA,
    DOC,
    GROUPS,
    batch,
    checked,
    load,
    locked,
    parse_tags,
    pools,
    sha,
)


def select():
    train, _ = pools()
    ids = {r["id"] for r in batch("train")}
    picks = []
    rng = random.Random(411)
    for g in GROUPS:
        a = [r for r in train if r["group"] == g and r["id"] not in ids]
        rng.shuffle(a)
        patterns = [
            r"ko thấy|chưa thấy|chán|không thấy|không có tác dụng|hơi |nhưng|tuy nhiên|nhanh hết|khô môi|dính|không bám|xót|ngứa|rát|nồng|hắc|nóng|chai bé|không hài lòng|tiếc|nhạt|tạm |bình thường|khó |sai màu|đậm|nhạt|k hợp|lỏng|đặc|dạng |bọt|đắt|không giống|mắc|mỏng|gel|châm chích|thấm chậm|khô da|rít|tóc rụng|bết|tệ|sệt|lệch|trừ điểm|không tốt|màu (?:hồng|đỏ|cam|nâu)|chưa (?:có|hiệu)|ko hợp|trôi nhanh|tóc khô|dị ứng|chất son|tác dụng phụ",
            r"cũng |mụn|gàu|trôi|màu |mùi|hương|không |chất kem|dầu|bong|vón|dễ phai|màu sắc|kết cấu",
        ]

        def score(r):
            t = r["text"].lower()
            return sum(len(re.findall(p, t)) * w for p, w in zip(patterns, [4, 1]))

        a.sort(key=score, reverse=True)
        picks.extend(a[:20])
    locked(DATA / "more.json", picks)
    return picks


def labeled():
    rows = load(DATA / "more.json")
    p = DATA / "more.txt"
    result = []
    for i, line in enumerate(p.read_text(encoding="utf8").splitlines()):
        j, spec = line.split(" ", 1)
        if int(j) != i:
            raise ValueError(j)
        r = rows[i]
        try:
            a = parse_tags(r["text"], spec)
            checked(r, a["tags"])
        except Exception as e:
            raise ValueError(f"Row {j}") from e
        if spec != "hard":
            result.append(dict(**r, **a, source="codex_contextual_v1", blind=False))
    if i + 1 != len(rows):
        raise ValueError("Incomplete")
    dest = DATA / "more_tags.json"
    locked(dest, result)
    locked(
        DOC / "more.json",
        dict(
            tags=sha(dest),
            spec=sha(p),
            batch=sha(DATA / "more.json"),
            code=sha(Path(__file__)),
            n=len(result),
            support=dict(
                Counter(
                    s
                    for r in result
                    for a, s in {(t["aspect"], t["sent"]) for t in r["tags"]}
                )
            ),
        ),
    )
    return result


if __name__ == "__main__":
    for i, r in enumerate(select()):
        print(i, re.sub(r"\s+", " ", r["text"]))
