"""Reconcile AI readings with proposals and prepare private, resumable training queues."""

import re
from collections import Counter, defaultdict
from pathlib import Path

from annotation.g5_spans import SHORT, chunks
from corpus.build import DOC, HOME, TARGETS, check, read, rows, sha, store
from corpus.weak import TAX, pairs, propose
from scripts.audit import digest, root

KEYS = {
    **SHORT,
    "o": "oil_control",
    "u": "uv",
    "z": "finish",
    "w": "longevity",
    "j": "projection",
}
SENT = {"+": "pos", "-": "neg", "0": "neu"}
RARE = re.compile(
    r"\b(không|ko|k|khó|nhưng|hơi|vẫn|nhược điểm|nồng|đắt|dị ứng|châm chích|khô|rít|bết|thất vọng|tệ|bình thường|tạm|loãng|dạng|màu|tiếng|vài giờ)\b",
    re.IGNORECASE,
)


def validate(row):
    valid = set(TAX["common"] + TAX[row["group"]])
    seen = set()
    for t in row["tags"]:
        a, b = t["start"], t["end"]
        if not (
            type(a) is int
            and type(b) is int
            and 0 <= a < b <= len(row["text"])
            and row["text"][a:b].strip()
            and t["aspect"] in valid
            and t["sent"] in SENT.values()
            and type(t["implicit"]) is bool
            and (a, b, t["aspect"]) not in seen
        ):
            raise ValueError(row["id"])
        seen.add((a, b, t["aspect"]))
    if row["kind"] not in {"product", "service", "none"} or bool(seen) != (
        row["kind"] == "product"
    ):
        raise ValueError(row["id"])


def annotate(r, spec):
    text = r["text"]
    clauses = chunks(text)
    tags = []
    for s in [] if spec in ("n", "v") else spec.split():
        token, _, phrase = s.partition(":")
        m = re.fullmatch(r"([a-z])([+0-])(\d+)(~?)", token)
        if not m:
            raise ValueError(token)
        key, sent, index, implicit = m.groups()
        j = int(index)
        start = 0
        for frag in clauses[:j]:
            start = text.index(frag, start) + len(frag)
        word = phrase.replace("_", " ") or clauses[j]
        start = text.index(clauses[j], start) + clauses[j].index(word)
        tags.append(
            {
                "start": start,
                "end": start + len(word),
                "sent": SENT[sent],
                "aspect": KEYS[key],
                "implicit": bool(implicit),
            }
        )
    result = {
        **r,
        "tags": tags,
        "tier": "ai_context",
        "kind": {"n": "none", "v": "service"}.get(spec, "product"),
        "annotation_source": "codex_read_v1",
    }
    validate(result)
    return result


def audit_inputs(train):
    queue = rows("audit_ids")
    specs = (HOME / "audit.clauses").read_text(encoding="utf8").splitlines()
    if len(queue) != 150 or len(set(queue)) != 150:
        raise ValueError("sample")
    results = {}
    for i, (ident, line) in enumerate(zip(queue, specs, strict=True)):
        n, code = line.split(" ", 1)
        r = train[ident]
        if r["tier"] != "unlabeled" or int(n) != i:
            raise ValueError(i)
        try:
            results[ident] = annotate(r, code)
        except (IndexError, KeyError, ValueError) as exc:
            raise ValueError(i) from exc
    return results


def compare(reviews, predicted, pol=None):
    tp = fp = fn = exact = 0
    for r in reviews:
        y, p = (
            {(a, s) for a, s in pairs(t) if pol is None or s == pol}
            for t in (r["tags"], predicted.get(r["id"], []))
        )
        tp += len(y & p)
        fp += len(p - y)
        fn += len(y - p)
        exact += y == p
    return {
        "n": len(reviews),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "exact": exact,
        "precision": tp / (tp + fp) if tp + fp else None,
        "recall": tp / (tp + fn) if tp + fn else None,
    }


def balanced(group, cohort, rare=False):
    buckets = defaultdict(list)
    for r in cohort:
        if r["group"] == group:
            buckets[r["family"]].append(r)
    for items in buckets.values():
        items.sort(
            key=lambda r: (
                rare and not RARE.search(r["text"]),
                digest("corpus-v1/" + r["id"]),
            )
        )
    return [
        items[i]["id"]
        for i in range(max(map(len, buckets.values()), default=0))
        for _, items in sorted(buckets.items())
        if i < len(items)
    ]


def signatures(r):
    return {
        " ".join(c.casefold().split()) for c in chunks(r["text"]) if len(c.split()) >= 4
    }


def summary(items):
    return {
        "n": len(items),
        "groups": Counter(r["group"] for r in items),
        "tiers": Counter(r["tier"] for r in items),
        "kinds": Counter(r["kind"] for r in items),
        "pairs": Counter(s for r in items for _, s in pairs(r["tags"])),
        "spans": sum(len(r["tags"]) for r in items),
    }


def verify():
    manifest = read(DOC / "inventory.json")
    weak = read(DOC / "weak.json")
    for name, h in {
        **manifest["files"],
        "suggestions": weak["sha"],
        "audit_ids": weak["audit"],
    }.items():
        if h != sha(HOME / (name + ".jsonl")):
            raise ValueError(f"changed {name}")
    if (
        sha(Path(__file__).with_name("weak.py")) != weak["code"]
        or manifest["files"]["train"] != weak["source"]
    ):
        raise ValueError("rule snapshot")
    parts = {k: rows(k) for k in manifest["files"]}
    check(parts)
    for name, items in parts.items():
        if any(r["split"] != name for r in items):
            raise ValueError(name)
    return parts


def run():
    parts = verify()
    train = {r["id"]: r for r in parts["train"]}
    ref = audit_inputs(train)
    pred = {r["id"]: r["tags"] for r in rows("suggestions")}
    if not ref.keys() <= pred.keys() <= train.keys():
        raise ValueError("IDs")
    complete = []
    partial = []
    unlabeled = []
    for ident, r in train.items():
        if ident in ref or r["tier"] != "unlabeled":
            row = ref.get(ident, r)
            validate(row)
            # Pre-existing labels cover the original aspect inventory only.
            complete.append({**row, "schema": "1.0" if ident in ref else "0.1"})
        elif ident in pred:
            row = {
                **r,
                "tags": pred[ident],
                "tier": "rules_partial",
                "kind": "product",
                "annotation_source": "weak_v1",
                "schema": "1.0",
                "missing": "unknown",
            }
            validate(row)
            partial.append(row)
        else:
            unlabeled.append(r)
    reviewed = [r for r in complete if r["tier"] == "reviewed"]
    old = {r["id"]: propose(r["text"], r["group"]) for r in reviewed}
    qa = {
        "sample": compare(list(ref.values()), pred),
        "groups": {
            g: compare([r for r in ref.values() if r["group"] == g], pred)
            for g in TARGETS
        },
        "sentiments": {s: compare(list(ref.values()), pred, s) for s in SENT.values()},
        "prior_reviewed": compare(reviewed, old),
    }
    print(qa)
    counts = Counter(r["group"] for r in complete)
    queue = []
    dev = []
    for g, quota in zip(TARGETS, [200, 18, 16, 166, 100], strict=True):
        queue += balanced(g, partial + unlabeled, True)[: 700 - counts[g]]
        dev += balanced(g, parts["dev"])[:quota]
    if (
        len(queue) + len(complete) != 3500
        or len(dev) != 500
        or len(queue) != len(set(queue))
    ):
        raise ValueError("quota")
    # Store IDs in a reproducible shuffled order, with no tag suggestions.
    files = {
        "context": complete,
        "partial": partial,
        "train_queue": sorted(queue, key=digest),
        "dev_queue": sorted(dev, key=digest),
    }
    done = {
        name: store(HOME / (name + ".jsonl"), records)
        for name, records in files.items()
    }
    phrases = set().union(*(signatures(r) for r in parts["train"]))
    report = {
        "files": done,
        "codes": {p.name: sha(p) for p in Path(__file__).parent.glob("*.py")},
        "schema": sha(root / "configs/corpus-taxonomy.json"),
        "spec": sha(HOME / "audit.clauses"),
        "inventory": sha(DOC / "inventory.json"),
        "weak": sha(DOC / "weak.json"),
        "context": summary(complete),
        "partial": summary(partial),
        "other": len(unlabeled),
        "review": qa,
        "queue": {"train": len(queue), "dev": len(dev), "test": len(parts["test"])},
        "clause_overlap": {
            k: sum(bool(phrases & signatures(r)) for r in parts[k])
            for k in ("dev", "test")
        },
    }
    store(DOC / "release.json", report)
    print(report["context"], report["queue"], report["clause_overlap"])


if __name__ == "__main__":
    run()
