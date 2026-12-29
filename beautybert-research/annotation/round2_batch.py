"""Freeze the private, Codex-assisted review queue without accepting hints."""

import random
import re
from collections import Counter

from annotation.round2_data import (
    DIR,
    DOC,
    ROOT,
    advance,
    load,
    private,
    save,
    sha,
    unique_mask,
)
from annotation.server import checked


def parse(text, spec):
    if spec in ["service", "none"]:
        return dict(kind=spec, tags=[])
    tags = []
    for s in spec.split("|"):
        aspect, label, implicit, fragment = re.fullmatch(
            r"([a-z]+)([-+0])(~?)(.*)", s
        ).groups()
        matches = list(re.finditer(r"\s+".join(map(re.escape, fragment.split())), text))
        if len(matches) != 1:
            raise ValueError(f"Expected one unique span ({aspect})")
        a, b = matches[0].span()
        tags.append(
            dict(
                start=a,
                end=b,
                aspect=aspect,
                sent={"+": "pos", "-": "neg", "0": "neu"}[label],
                implicit=bool(implicit),
            )
        )
    return dict(kind="product", tags=sorted(tags, key=lambda x: x["start"]))


def verify_batch():
    selected = load(DIR / "batch.json")
    hints = load(DIR / "hints.json")
    report = load(DOC / "batch.json")
    for name in ["batch", "hints"]:
        if sha(DIR / f"{name}.json") != report["sha256"][name]:
            raise ValueError(name)
    if (
        len(selected) != 60
        or len(hints) != 60
        or Counter(r["group"] for r in selected)
        != dict.fromkeys(["skin", "makeup", "hair"], 20)
    ):
        raise ValueError("Review count")
    if len({r["id"] for r in selected}) != 60:
        raise ValueError("Duplicate")
    for r in selected:
        hint = hints[r["id"]]
        if not checked(r, hint["tags"]) and hint["kind"] == "product":
            raise ValueError("Missing tags")
    return selected, hints


def build():
    if advance() != "R3" or (DIR / "session.json").exists():
        raise ValueError("Locked")
    dev = load(DIR / "eligible.json")
    reserve = load(DIR / "reserve.json")
    for k, h in load(DOC / "split.json")["sha256"].items():
        if sha(DIR / f"{k}.json") != h:
            raise ValueError(k)
    ranking = {z["i"]: z for z in load(DIR / "ranking.json")}
    selected = []
    hints = {}
    metrics = Counter()
    for line in (
        (DIR / "proposals.txt").read_text(encoding="utf-8-sig").strip().splitlines()
    ):
        idx, spec = line.split(" ", 1)
        i = int(idx)
        row = dev[i]
        if private(row["text"]):
            raise ValueError("PII")
        hint = parse(row["text"], spec)
        checked(row, hint["tags"])
        hints[row["id"]] = hint
        selected.append(row)
        for k in ["negative", "neutral", "conflict", "diff"]:
            metrics[k] += int(bool(ranking[i][k]))
    rng = random.Random(42)
    groups = [
        [r for r in selected if r["group"] == g] for g in ["skin", "makeup", "hair"]
    ]
    for group in groups:
        rng.shuffle(group)
    if list(map(len, groups)) != [20] * 3:
        raise ValueError("Group sizes")
    selected = [r for triple in zip(*groups) for r in triple]
    freq = Counter(r["product"] for r in selected)
    exclusions = load(ROOT / "data/pilot.json") + reserve
    if max(freq.values()) > 3 or set(freq) & {r["product"] for r in exclusions}:
        raise ValueError("Families")
    if not unique_mask([r["text"] for r in exclusions + selected]).all():
        raise ValueError("Near duplicate")
    save(DIR / "batch.json", selected)
    save(DIR / "hints.json", hints)
    report = dict(
        size=len(selected),
        families=len(freq),
        counts=Counter(r["group"] for r in selected),
        ranked=len(ranking),
        signals=metrics,
        proposal_kinds=Counter(h["kind"] for h in hints.values()),
        proposed_spans=Counter(t["sent"] for h in hints.values() for t in h["tags"]),
        source="codex-assisted-r2",
        sha256={k: sha(DIR / f"{k}.json") for k in ["batch", "hints", "ranking"]},
    )
    save(DOC / "batch.json", report)
    verify_batch()
    print(report)


if __name__ == "__main__":
    build()
