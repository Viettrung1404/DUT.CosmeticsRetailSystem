"""Create private review partitions. Keep pilot evaluation families out of all new data."""

import json
import re
from collections import Counter
from itertools import combinations

from annotation.g5 import training
from annotation.round2_data import private, unique_mask
from annotation.server import checked
from corpus.catalog import DEV, TEST, catalog
from corpus.sources import ARCHIVE, DOC, HOME, SOURCE, products, sha, uid
from scripts.audit import digest, key, root

HISTORY = (
    "gate4/holdout",
    "gate41/challenge",
    "gate41/blind",
    "g41b/blind",
    "g41b/return",
    "gate5/p17",
    "gate5/p20",
)
SPLITS = ("archive", "test", "dev", "train")
TARGETS = ("skin", "makeup", "hair", "body", "fragrance")


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def rows(name):
    with (HOME / (name + ".jsonl")).open(encoding="utf8") as fp:
        return [json.loads(line) for line in fp]


def store(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(value, list):
        text = "".join(
            json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in value
        )
    else:
        text = json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + "\n"
    if path.exists():
        if path.read_bytes() != text.encode():
            raise ValueError(f"Version already exists: {path.name}")
    else:
        tmp = path.with_suffix(".writing")
        tmp.write_bytes(text.encode())
        tmp.replace(path)
    return sha(path)


def data(name):
    return read(root / "data" / (name + ".json"))


def blocklists():
    original, _, _, aux = training()
    annotations = {}
    for i, r in enumerate(original + aux):
        checked(r, r["tags"])
        annotations[r["id"]] = (r, "reviewed" if i < 359 else "ai_context")
    for name in HISTORY:
        records = (
            data("gate4/session")["rows"]
            if name == "gate4/holdout"
            else data(name + "_tags")
        )
        if {r["id"] for r in records} != {r["id"] for r in data(name)}:
            raise ValueError(name)
        for r in records:
            checked(r, r["tags"])
            annotations[r["id"]] = (
                r,
                "reviewed" if name == "gate4/holdout" else "ai_context",
            )
    past = {str(r["product"]) for name in HISTORY for r in data(name)}
    seen = {str(r["product"]) for r, _ in annotations.values()}
    # Questions from earlier audits were drawn from pilot/development data.
    for name in ("pilot", "blind12/batch", "gate4/weak", "gate41/more", "g41b/train"):
        seen.update(str(r["product"]) for r in data(name))
    return annotations, past, seen


def assign(pids, past, seen):
    groups, family, prior = catalog()
    if seen - set(pids) or set(groups) - set(pids.values()):
        raise ValueError("incomplete source")
    for variants in prior.values():
        if len({family[pids[p]] for p in variants}) != 1:
            raise ValueError("inconsistent variant grouping")
    excluded = {family[pids[p]] for p in past}
    old = {family[pids[p]] for p in seen}
    test, dev = ({family[c] for c in part} for part in (TEST, DEV))
    if test & dev or (test | dev) & old:
        raise ValueError(
            f"previously seen families: {(test | dev) & old}, conflict {test & dev}"
        )
    roles = {}
    for code, g in groups.items():
        f = family[code]
        split = (
            "archive"
            if f in excluded
            else "test"
            if f in test
            else "dev"
            if f in dev
            else "train"
        )
        roles[code] = (g, f, split)
    return roles


def reject(text):
    if private(text) or re.search(
        r"(?i)\b(?:inbox|liên hệ|instagram|t.me/|số nhà|email|gmail|shopee.vn|bit.ly)\b",
        text,
    ):
        return "privacy"
    if not 15 <= len(text) <= 800 or len(key(text)) < 12:
        return "length"
    if not re.search("[a-zà-ỹ]", text.lower()) or len(set(key(text))) < 5:
        return "noise"
    return None


def check(parts):
    for a, b in combinations(parts, 2):
        for field in ("product", "family", "id"):
            if {r[field] for r in parts[a]} & {r[field] for r in parts[b]}:
                raise ValueError((a, b, field))
    allrows = [r for part in parts.values() for r in part]
    for field in ("id", "source_id"):
        if len({r[field] for r in allrows}) != len(allrows):
            raise ValueError(field)
    if len({key(r["text"]) for r in allrows}) != len(allrows):
        raise ValueError("duplicate")
    for r in allrows:
        if reject(r["text"]):
            raise ValueError("filter")
        if r["split"] in ("dev", "test") and r["tier"] != "unlabeled":
            raise ValueError("prior label")
        if r["tier"] != "unlabeled":
            checked(r, r["tags"])


def describe(records):
    return {
        "rows": len(records),
        "families": len({r["family"] for r in records}),
        "products": len({r["product"] for r in records}),
        "sources": Counter(r["source"] for r in records),
        "tiers": Counter(r["tier"] for r in records),
    }


def build():
    annotations, past, seen = blocklists()
    source = list(products())
    pids = {pid: c for c, pid, _, _ in source}
    if len(pids) != len(source):
        raise ValueError("duplicate listing")
    roles = assign(pids, past, seen)
    tasks = []
    counts = Counter()
    matched = set()
    for code, pid, _, items in source:
        if code not in roles:
            continue
        group, family, split = roles[code]
        for rid, text in items:
            counts["selected"] += 1
            ident = uid(code, pid, rid, text)
            old, tier = annotations.get(ident, (None, "unlabeled"))
            if old:
                if (
                    old["text"] != text
                    or str(old["product"]) != pid
                    or old["group"] != group
                ):
                    raise ValueError(("join", code))
                matched.add(ident)
            reason = reject(text)
            if reason or (old and old["kind"] in ("skip", "hard")):
                counts[reason or "prior_hard"] += 1
                continue
            platform = "tiki" if code.startswith("T") else "lazada"
            record = {
                "source": platform,
                "product": pid,
                "family": family,
                "group": group,
                "id": ident,
                # Lazada repeats review_id for the entire listing.
                "source_id": digest(
                    platform + ":" + (ident if platform == "lazada" else rid)
                ),
                "text": text,
                "split": split,
                "tier": tier,
            }
            if old:
                record.update(
                    kind=old["kind"], tags=old["tags"], annotation_source=old["source"]
                )
            tasks.append(record)
    if len(matched) != len(annotations):
        raise ValueError(("annotation join", len(matched), len(annotations)))
    print("Matched", len(matched), "eligible", len(tasks), flush=True)
    tasks.sort(
        key=lambda r: (
            r["tier"] == "unlabeled",
            SPLITS.index(r["split"]),
            digest("v1/" + r["id"]),
        )
    )
    unique = []
    texts = set()
    ids = {}
    for r in tasks:
        k = key(r["text"])
        if r["source_id"] in ids and ids[r["source_id"]] != k:
            raise ValueError("One source identifier refers to different texts")
        if r["source_id"] in ids or k in texts:
            counts["repeated"] += 1
            continue
        ids[r["source_id"]] = k
        texts.add(k)
        unique.append(r)
    keep = unique_mask([r["text"] for r in unique])
    counts["near"] = int((~keep).sum())
    parts = {k: [] for k in SPLITS}
    for r, ok in zip(unique, keep, strict=True):
        if ok:
            parts[r["split"]].append(r)
    check(parts)
    report = {
        "version": "1.0",
        "sources": {"tiki": ARCHIVE, "lazada": SOURCE},
        "counts": counts,
        "label_join": len(matched),
        "files": {},
        "splits": {},
    }
    for name, items in parts.items():
        items.sort(key=lambda r: r["id"])
        report["files"][name] = store(HOME / (name + ".jsonl"), items)
        report["splits"][name] = {
            **describe(items),
            "groups": {
                g: describe([r for r in items if r["group"] == g]) for g in TARGETS
            },
        }
        print(name, describe(items))
    report["active"] = describe(parts["train"] + parts["dev"] + parts["test"])
    if sum(map(len, parts.values())) != counts["selected"] - sum(
        v for k, v in counts.items() if k != "selected"
    ):
        raise ValueError("conservation")
    store(DOC / "inventory.json", report)


if __name__ == "__main__":
    build()
