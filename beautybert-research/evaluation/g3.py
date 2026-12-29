"""Shared immutable inputs, diagnostics and append-only progress for Gate 3."""

import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime

import numpy as np

from evaluation.check_p10 import audit
from evaluation.evidence import targets
from evaluation.p10 import (
    CLASSES,
    OUT,
    ROOT,
    bins,
    dataset,
    extract,
    folds,
    measures,
    truth,
)
from evaluation.pilot import flags

D = ROOT.parent / "docs/beautybert/Gate3"
LOCAL = ROOT / "experiments/gate3"
STEPS = ["P11", "P12", "P13", "Gate3"]


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def save(p, obj):
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(
        json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
    )
    tmp.replace(p)


def progress(step=None, status=None, note="", files=(), decision=None):
    ledger = D / "ledger.jsonl"
    events = (
        [json.loads(s) for s in ledger.read_text(encoding="utf8").splitlines()]
        if ledger.exists()
        else []
    )

    def verify():
        for e in events:
            for p, d in e["files"].items():
                if sha(D / p) != d:
                    raise ValueError(p)

    verify()
    if step:
        if step not in STEPS:
            raise ValueError(step)
        completed = {e["step"] for e in events if e["status"] == "DONE"}
        if step != next((s for s in STEPS if s not in completed), None):
            raise ValueError("Stage order or completed run")
        event = dict(
            time=datetime.now().astimezone().isoformat(),
            step=step,
            status=status,
            note=note,
            decision=decision,
            files={p: sha(D / p) for p in files},
        )
        if status == "DONE" and not files:
            raise ValueError("Missing evidence")
        events.append(event)
        with ledger.open("a", encoding="utf8") as f:
            f.write(json.dumps(event, ensure_ascii=False) + "\n")
    states = {
        s: dict(status="PENDING", note="", decision=None, files={}) for s in STEPS
    }
    for e in events:
        states[e["step"]] = e
    nxt = next((s for s, e in states.items() if e["status"] != "DONE"), "STOP")
    obj = dict(updated=events[-1]["time"], next=nxt, steps=states)
    lines = [
        "# BeautyBERT · P11–P13 và Gate 3",
        "",
        f"Bước tiếp theo **{nxt}** · [Kế hoạch và điều kiện](PLAN.md) · [Nhật ký](ledger.jsonl) · [P10](../P10/REPORT.md)",
        "",
        "| Mốc | Trạng thái | Kết luận | Ghi nhận | Bằng chứng |",
        "|---|---|---|---|---|",
    ]
    for s, e in states.items():
        links = " · ".join(f"[{p}]({p})" for p in e["files"])
        lines.append(
            f"| {s} | {e['status']} | {e['decision'] or '—'} | {e['note']} | {links} |"
        )
    roadmap = "\n".join(lines) + "\n"
    if step or sys.argv[-1] == "resume":
        save(D / "STATE.json", obj)
        (D / "ROADMAP.md").write_text(roadmap, encoding="utf8")
    elif (
        json.loads((D / "STATE.json").read_bytes()) != obj
        or (D / "ROADMAP.md").read_text(encoding="utf8") != roadmap
    ):
        raise ValueError("Progress drift")
    return nxt


def inputs():
    LOCAL.mkdir(parents=True, exist_ok=True)
    rows = dataset()
    data = extract(rows)
    y = bins([truth(r) for r in rows], CLASSES)
    if (
        len(rows) != 299
        or y.sum() != 520
        or sha(ROOT / "data/session.json")
        != json.loads((D.parent / "P10/audit.json").read_bytes())["session_sha256"]
    ):
        raise ValueError("Changed input")
    return rows, data, y


def splits(rows):
    for i, (tr, te) in enumerate(folds(rows)):
        for j, (a, b) in enumerate(folds([rows[t] for t in tr])):
            yield f"{i}_{j}", tr[a], tr[b]
        yield f"{i}_outer", tr, te


def slices(rows, data):
    result = {
        k: np.array([k in flags(r) for r in rows])
        for k in [
            "implicit",
            "negation",
            "teencode",
            "mixed",
            "service",
            "skin",
            "hair",
            "makeup",
        ]
    }
    result["multi_sent"] = np.array([len({s for a, s in truth(r)}) > 1 for r in rows])
    result["empty"] = np.array([not r["tags"] for r in rows])
    fresh = np.zeros(len(rows), bool)
    for tr, te in folds(rows):
        seen = {
            r["text"][t["start"] : t["end"]].lower().strip()
            for i in tr
            for r in [rows[i]]
            for t in r["tags"]
        }
        for i in te:
            r = rows[i]
            fresh[i] = any(
                r["text"][t["start"] : t["end"]].lower().strip() not in seen
                for t in r["tags"]
            )
    result["new_phrase"] = fresh
    return result


def diagnose(y, p):
    a = y.reshape(len(y), -1, 3).astype(bool)
    b = p.reshape(a.shape).astype(bool)
    missing = a & ~b
    return dict(
        missed_aspect=(missing & ~b.any(2, keepdims=True)).sum((0, 1)).tolist(),
        missed_with_aspect=(missing & b.any(2, keepdims=True)).sum((0, 1)).tolist(),
        spurious_aspect=int((b & ~a.any(2, keepdims=True)).sum()),
        extra_polarity=int((b & ~a & a.any(2, keepdims=True)).sum()),
    )


def p11():
    progress("P11", "IN_PROGRESS", "Đã khóa tiêu chí, kiểm tra lại P10.", ["PLAN.md"])
    if audit() != json.loads((D.parent / "P10/audit.json").read_bytes()):
        raise ValueError("P10 mismatch")
    rows, data, y = inputs()
    pred = np.load(OUT / "polarity.npz")["selected"]
    phrases = defaultdict(list)
    issues = defaultdict(set)
    for i, r in enumerate(rows):
        for t in r["tags"]:
            text = r["text"][t["start"] : t["end"]]
            key = re.sub(r"\s+", " ", text.strip().lower())
            phrases[t["aspect"], key].append((i, t["sent"]))
            if len(key) <= 2:
                issues[i].add("short")
            if not key or not 0 <= t["start"] < t["end"] <= len(r["text"]):
                raise ValueError("offset")
        if (not pred[i].any() and y[i].any()) or (pred[i].any() and not y[i].any()):
            issues[i].add("relevance_disagreement")
        if (y[i] != pred[i]).sum() >= 3:
            issues[i].add("large_difference")
    for entries in phrases.values():
        if len({s for _, s in entries}) > 1:
            for i, s in entries:
                issues[i].add("same_phrase_different_polarity")
    tok = targets(data["spans"], dict(enumerate(rows)))
    save(
        LOCAL / "review_flags.json",
        [dict(index=int(i), reasons=sorted(v)) for i, v in sorted(issues.items())],
    )
    obj = dict(
        n=len(rows),
        products=len({r["product"] for r in rows}),
        support=y.sum(0).tolist(),
        multi_polarity_words=int(
            (tok.reshape(len(tok), -1, 3).max(1).sum(1) > 1).sum()
        ),
        conflict_phrases=sum(len(set(s for i, s in v)) > 1 for v in phrases.values()),
        flagged_rows=len(issues),
        flags=dict(Counter(v for values in issues.values() for v in values)),
        errors=diagnose(y, pred),
        slices={
            k: dict(n=int(ix.sum()), **measures(y[ix], pred[ix]))
            for k, ix in slices(rows, data).items()
        },
    )
    save(D / "p11.json", obj)
    print(obj)
    progress(
        "P11",
        "DONE",
        "Đã kiểm tra 299 câu, chỉ lưu cờ nghi vấn cục bộ, không sửa nhãn.",
        ["p11.json"],
    )
    progress("P12", "IN_PROGRESS", "Thử nghiệm cảm xúc với ba fold con theo sản phẩm.")


if __name__ == "__main__":
    if sys.argv[-1] == "audit":
        p11()
    else:
        print(progress())
