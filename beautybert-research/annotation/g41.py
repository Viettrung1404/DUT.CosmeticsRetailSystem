"""Local, AI-annotated batches for Gate 4.1. No previous model predictions in annotation."""

import argparse
import random
import re
import unicodedata
from collections import Counter
from pathlib import Path

from annotation.gate4 import DATA as PREV
from annotation.gate4 import DOC as BEFORE
from annotation.gate4 import locked
from annotation.round2_batch import parse
from annotation.round2_data import (
    DIR,
    LINES,
    ROOT,
    SOURCE,
    load,
    private,
    sha,
    unique_mask,
)
from annotation.server import checked
from scripts.audit import digest, domain, key, norm

DATA = ROOT / "data/gate41"
EXP = ROOT / "experiments/gate41"
DOC = BEFORE.parent / "Gate41"
GROUPS = ["skin", "hair", "makeup"]


def rank(r):
    t = r["text"].lower()
    neg = r"hơi (?:khô|dính|rít|nồng|bết|hắc|mắc|ít|đắt)|khó tán|(?:không|ko|k) (?:hợp|thích|ưng|hiệu quả|giống|đẹp|lì|bám|đúng|thấy|như|tốt)|thất vọng|quá (?:nồng|khô)|(?:nhanh|dễ) (?:trôi|phai)|bong|vón|bết|rụng nhiều|khô (?:môi|tóc)|nổi mụn|nóng rát|ngứa|châm chích|khô xơ|lệch màu|chậm thấm|lâu thấm|bí da|gàu hơn|rát|hắc|bị (?:mụn|gàu|khô|rụng)|chưa thấy|trôi nhanh|tệ|sai màu"
    neu = r"bình thường|tạm|cũng được|không rõ|như cũ|vẫn vậy|mùi (?:như|giống|hoa|kiểu|hơi)|dạng|chất |kết cấu|bọt|(?:màu|tone|tông) (?:hồng|đỏ|cam|nâu|hơi|đậm|nhạt)|lỏng|đặc|trung bình|\d+ ?k\b|sệt|trong suốt|chai|gel|giá [0-9]"
    general = r"màu|mềm|thơm|da|thấm|gàu|rụng|dầu|lì|giá|tán|mướt|hương|mượt|ẩm"
    return sum(
        w * bool(re.search(pattern, t))
        for w, pattern in [
            (4, neg),
            (3, neu),
            (2, "nhưng|tuy nhiên|mỗi tội|trừ điểm"),
            (1, general),
            (-2, "chưa dùng|chưa xài|mới nhận"),
        ]
    )


def pools():
    source = ROOT / "data/audit/lazada.json"
    if (
        sha(source) != SOURCE
        or sha(DIR / "eligible.json")
        != load(BEFORE.parent / "Gate3R/split.json")["sha256"]["eligible"]
    ):
        raise ValueError("Source")
    raw = load(source)
    eligible = load(DIR / "eligible.json")
    pilot = load(ROOT / "data/pilot.json")
    taken = set(sum(LINES.values(), [])) | {r["index"] for r in pilot}
    new = []
    for i in [270, 278]:
        item = raw[i]
        pid = item["product_id"]
        if (
            i in taken
            or pid in {raw[j]["product_id"] for j in taken}
            or domain(i, norm(item["product_information"]["product_info"][:130]))
            != "makeup"
        ):
            raise ValueError("listing")
        for v in item["reviews"]:
            t = unicodedata.normalize("NFC", v["comment"] or "").strip()
            if not 22 <= len(t) <= 280 or private(t) or len(key(t)) < 12:
                continue
            uid = digest(SOURCE + str(pid) + str(v["review_id"]) + t)[:20]
            new.append(
                dict(id=uid, group="makeup", product=pid, family=pid, index=i, text=t)
            )
    rows = pilot + eligible + new
    if not unique_mask([r["text"] for r in rows]).all():
        raise ValueError("Duplicates")
    main = load(DIR / "batch.json")
    previous = load(PREV / "holdout.json") + load(PREV / "weak.json")
    excluded = {r["id"] for r in main + previous}
    trained = {r["family"] for r in main}
    untouched = {r["family"] for r in previous + main + pilot}
    train = [r for r in eligible if r["family"] in trained and r["id"] not in excluded]
    fresh = [r for r in eligible + new if r["family"] not in untouched]
    return train, fresh


def partition():
    DATA.mkdir(exist_ok=True)
    EXP.mkdir(exist_ok=True)
    train, fresh = pools()
    rng = random.Random(410)
    split = {"train": [], "challenge": [], "blind": []}
    for g in GROUPS:
        lines = sorted({r["index"] for r in fresh if r["group"] == g})
        selected = rng.sample(lines, 5 if g != "makeup" else 2)
        for i in selected:
            split["blind"].extend(
                rng.sample([r for r in fresh if r["index"] == i], 20 // len(selected))
            )
        for name, source, cap, n in [
            ("train", train, 7, 40),
            ("challenge", fresh, 20, 19),
        ]:
            options = [
                r for r in source if r["index"] not in selected and r["group"] == g
            ]
            rng.shuffle(options)
            options.sort(key=rank, reverse=True)
            count = Counter()
            for r in options:
                if count[r["product"]] >= cap:
                    continue
                split[name].append(r)
                count[r["product"]] += 1
                if sum(count.values()) == n:
                    break
            if sum(count.values()) != n:
                raise ValueError("Insufficient")
    rng.shuffle(split["blind"])
    manifest = dict(source=SOURCE, seed=410, plan=sha(DOC / "PLAN.md"), batches={})
    for column in ["id", "product", "family"]:
        parts = [{r[column] for r in batch} for batch in split.values()]
        if sum(map(len, parts)) != len(set.union(*parts)):
            raise ValueError(column)
    for name, rows in split.items():
        path = DATA / (name + ".json")
        locked(path, rows)
        manifest["batches"][name] = dict(
            rows=len(rows),
            groups=dict(Counter(r["group"] for r in rows)),
            families=len({r["family"] for r in rows}),
            sha=sha(path),
        )
    locked(DOC / "split.json", manifest)
    print(manifest)


def batch(name):
    path = DATA / (name + ".json")
    manifest = load(DOC / "split.json")
    if (
        sha(path) != manifest["batches"][name]["sha"]
        or sha(DOC / "PLAN.md") != manifest["plan"]
    ):
        raise ValueError("Snapshot")
    return load(path)


def parse_tags(text, spec):
    if spec in ("hard", "none", "service"):
        return dict(kind=spec, tags=[])
    tags = []
    for part in spec.split("|"):
        if "@" not in part:
            tags.extend(parse(text, part)["tags"])
            continue
        label, fragment, occurrence = re.fullmatch(
            r"([a-z]+[-+0]~?)(.+)@(\d+)", part
        ).groups()
        matches = list(re.finditer(r"\s+".join(map(re.escape, fragment.split())), text))
        if not 1 <= int(occurrence) <= len(matches):
            raise ValueError("Occurrence")
        a, b = matches[int(occurrence) - 1].span()
        tag = parse(text[a:b], label + fragment)["tags"][0]
        tags.append(dict(tag, start=a, end=b))
    return dict(kind="product", tags=sorted(tags, key=lambda t: t["start"]))


def annotated(name):
    rows = batch(name)
    path = DATA / (name + ".txt")
    result = []
    seen = set()
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if not line.strip():
            continue
        j, spec = line.strip().split(" ", 1)
        i = int(j)
        if i in seen or not 0 <= i < len(rows):
            raise ValueError(i)
        seen.add(i)
        r = rows[i]
        try:
            a = parse_tags(r["text"], spec)
            checked(r, a["tags"])
        except Exception as e:
            raise ValueError(f"row {i} {e}") from e
        result.append(
            (i, dict(**r, **a, source="codex_contextual_v1", blind=name == "blind"))
        )
    if len(seen) != len(rows):
        raise ValueError(f"Incomplete {len(seen)}")
    data = [r for i, r in sorted(result)]
    dest = DATA / (name + "_tags.json")
    locked(dest, data)
    report = dict(
        batch=sha(DATA / (name + ".json")),
        tags=sha(dest),
        spec=sha(path),
        script=sha(Path(__file__)),
        kinds=dict(Counter(r["kind"] for r in data)),
        support=dict(
            Counter(
                s
                for r in data
                for a, s in {(t["aspect"], t["sent"]) for t in r["tags"]}
            )
        ),
        spans=sum(len(r["tags"]) for r in data),
    )
    locked(DOC / (name + ".json"), report)
    return [r for r in data if r["kind"] != "hard"]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("name")
    p.add_argument("--show", type=int, nargs=2)
    a = p.parse_args()
    if a.name == "split":
        partition()
    elif a.show:
        if a.name == "blind" and not (DOC / "frozen.json").exists():
            raise ValueError("Not frozen")
        for i, r in enumerate(batch(a.name)):
            if a.show[0] <= i < a.show[1]:
                print(i, r["group"][0], re.sub(r"\s+", " ", r["text"]))
    else:
        annotated(a.name)
        print(load(DOC / (a.name + ".json")))
