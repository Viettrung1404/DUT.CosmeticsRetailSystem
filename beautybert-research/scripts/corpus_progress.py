"""Private batch annotation and status, never exposes the reserved test reviews."""

import argparse
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from corpus.build import DOC, HOME, TARGETS, read, rows, sha, store
from corpus.release import annotate, chunks, summary, validate, verify
from scripts.audit import root

LOG = HOME / "readings"
STATE = DOC / "STATE.json"


def snapshot():
    release = read(DOC / "release.json")
    for name, hashval in release["files"].items():
        if sha(HOME / (name + ".jsonl")) != hashval:
            raise ValueError(name)
    for name, hashval in release["codes"].items():
        if sha(root / "corpus" / name) != hashval:
            raise ValueError(name)
    for path, field in [
        (DOC / "inventory.json", "inventory"),
        (DOC / "weak.json", "weak"),
        (root / "configs/corpus-taxonomy.json", "schema"),
        (HOME / "audit.clauses", "spec"),
    ]:
        if sha(path) != release[field]:
            raise ValueError(field)
    parts = verify()
    initial = rows("context")
    partial = rows("partial")
    active = {r["id"]: r for r in parts["train"] + parts["dev"]}
    for r in initial + partial:
        validate(r)
        if active[r["id"]]["text"] != r["text"] or active[r["id"]]["split"] != "train":
            raise ValueError("source")
    if {r["id"] for r in initial} & {r["id"] for r in partial}:
        raise ValueError("label overlap")
    queues = {split: rows(split + "_queue") for split in ("train", "dev")}
    completed = {}
    for split, queue in queues.items():
        if any(active[i]["split"] != split for i in queue) or len(queue) != len(
            set(queue)
        ):
            raise ValueError(split)
        if set(queue) & {r["id"] for r in initial}:
            raise ValueError("already labeled")
    available = {s: set(q) for s, q in queues.items()}
    known = {r["id"] for r in initial}
    for path in sorted(LOG.glob("*.jsonl")):
        for line in path.read_bytes().splitlines():
            r = json.loads(line)
            k = r["id"]
            if (
                k in completed
                or k not in active
                or k in known
                or active[k]["split"] != r["split"]
                or r != apply(active[k], r["code"])
            ):
                raise ValueError("invalid reading")
            completed[k] = r
    for s, queue in queues.items():
        reserve = defaultdict(list)
        for ident, r in active.items():
            if r["split"] == s and ident not in known and ident not in available[s]:
                reserve[r["group"]].append(ident)
        dropped = Counter(
            r["group"]
            for r in completed.values()
            if r["split"] == s and r["tier"] == "excluded"
        )
        for group in TARGETS:
            queue.extend(sorted(reserve[group])[: dropped[group]])
    if not set(completed) <= set(queues["train"] + queues["dev"]):
        raise ValueError("Unexpected batch")
    return queues, active, completed


def apply(r, code):
    if code == "x":
        return {**r, "kind": "excluded", "code": "x", "tier": "excluded"}
    return {**annotate(r, code), "code": code, "schema": "1.0"}


def totals(queues, active, completed):
    old = rows("context")
    todo = {s: [i for i in queue if i not in completed] for s, queue in queues.items()}
    new = [r for r in completed.values() if r["tier"] != "excluded"]
    valid = old + [r for r in new if r["split"] == "train"]
    count = Counter(r["group"] for r in valid)
    return {
        "version": "1.0",
        "release": sha(DOC / "release.json"),
        "stage": "ANNOTATION",
        "next": next((k for k, v in todo.items() if v), "RECONCILE"),
        "train_context": len(valid),
        "by_group": count,
        "dev_context": sum(r["split"] == "dev" for r in new),
        "excluded": len(completed) - len(new),
        "scope_0_1": sum(r["schema"] == "0.1" for r in old),
        "remaining": {s: len(v) for s, v in todo.items()},
        "train_shortfall": {g: max(0, 700 - count[g]) for g in TARGETS},
        "test": {
            "locked": True,
            "n": read(DOC / "inventory.json")["splits"]["test"]["rows"],
        },
        "batches": {p.name: sha(p) for p in sorted(LOG.glob("*.jsonl"))},
    }


def sync(queues, active, completed):
    status = totals(queues, active, completed)
    if STATE.exists():
        old = read(STATE)
        if (
            old["release"] != status["release"]
            or not old["batches"].items() <= status["batches"].items()
        ):
            raise ValueError("batch history")
    more = [r for r in completed.values() if r["tier"] != "excluded"]
    views = {
        "context": rows("context") + [r for r in more if r["split"] == "train"],
        "partial": [r for r in rows("partial") if r["id"] not in completed],
        "dev": [r for r in more if r["split"] == "dev"],
    }
    for name, items in views.items():
        path = HOME / "current" / (name + ".jsonl")
        path.parent.mkdir(exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(
            b"".join(
                (json.dumps(r, sort_keys=True, ensure_ascii=False) + "\n").encode()
                for r in items
            )
        )
        tmp.replace(path)
    status["current"] = {
        name: {"rows": len(items), "sha": sha(HOME / "current" / (name + ".jsonl"))}
        for name, items in views.items()
    }
    status["summary"] = summary(views["context"])
    if not STATE.exists() or read(STATE) != status:
        with (DOC / "ledger.jsonl").open("a", encoding="utf8") as f:
            f.write(
                json.dumps(
                    {"time": datetime.now().astimezone().isoformat(), **status},
                    sort_keys=True,
                )
                + "\n"
            )
        tmp = STATE.with_suffix(".tmp")
        tmp.write_text(json.dumps(status, indent=2) + "\n", encoding="utf8")
        tmp.replace(STATE)
    return status


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--show", type=int, default=0)
    p.add_argument("--submit", type=Path)
    args = p.parse_args()
    queues, active, done = snapshot()
    state = sync(queues, active, done)
    if not args.submit and not args.show:
        print(state)
        return
    if state["next"] == "RECONCILE":
        raise ValueError("Review exclusions and coverage. Test stays sealed.")
    remaining = [i for i in queues[state["next"]] if i not in done]
    if args.submit:
        if not args.submit.resolve().is_relative_to(HOME.resolve()):
            raise ValueError("private inputs only")
        lines = args.submit.read_text(encoding="utf8").splitlines()
        if not 0 < len(lines) <= len(remaining):
            raise ValueError("batch")
        batch = []
        for expected, line in zip(remaining[: len(lines)], lines, strict=True):
            ident, spec = line.split(" ", 1)
            if ident != expected:
                raise ValueError("out of order")
            batch.append(apply(active[ident], spec))
        store(LOG / (remaining[0] + ".jsonl"), batch)
        print(sync(*snapshot()))
        return
    for ident in remaining[: args.show]:
        r = active[ident]
        print(
            ident,
            r["group"],
            " ".join(f"{i}:{t}" for i, t in enumerate(chunks(r["text"]))),
        )


if __name__ == "__main__":
    main()
