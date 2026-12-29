"""Append-only milestones. Rebuild derived files after an interrupted update."""

import hashlib
import json
import sys
from datetime import datetime
from pathlib import Path

D = Path(__file__).resolve().parents[2] / "docs/beautybert"
names = [
    "Khởi tạo",
    "Cơ sở khoa học",
    "Dữ liệu",
    "Phần cứng",
    "Quy tắc nhãn",
    "Annotation Studio",
    "Pilot 90 phút",
    "Baseline",
    "Phân tích",
    "Quyết định",
]


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def read():
    return (
        [
            json.loads(line)
            for line in (D / "ledger.jsonl").read_text(encoding="utf8").splitlines()
        ]
        if (D / "ledger.jsonl").exists()
        else []
    )


def build(events):
    steps = {
        f"P{i:02}": dict(title=n, status="PENDING", decision=None)
        for i, n in enumerate(names)
    }
    for e in events:
        steps[e["id"]].update(e)
    nxt = next((k for k, v in steps.items() if v["status"] != "DONE"), "STOP")
    state = {
        "version": 1,
        "updated": events[-1]["time"] if events else None,
        "next": nxt,
        "steps": steps,
    }
    lines = [
        "# BeautyBERT · Tiến độ",
        "",
        f"Bước kế tiếp **{nxt}** · [Tiêu chí v1](PLAN-v1.md) · [Tiếp tục](RUNBOOK.md)",
        "",
        "| Mốc | Thực hiện | Kết luận | Kết quả và việc tiếp theo |",
        "|---|---|---|---|",
    ]
    for k, v in steps.items():
        links = " ".join(f"[↗{i}]({p})" for i, p in enumerate(v.get("evidence", {}), 1))
        lines.append(
            f"| {k} {v['title']} | {v['status']} | {v['decision'] or '—'} | {v.get('note', '')} {links} |"
        )
    return {
        "STATE.json": json.dumps(state, ensure_ascii=False, indent=2),
        "ROADMAP.md": "\n".join(lines) + "\n",
    }


def check(events):
    for v in json.loads(build(events)["STATE.json"])["steps"].values():
        for p, h in v.get("evidence", {}).items():
            if not (D / p).is_file() or sha(D / p) != h:
                raise ValueError("Evidence changed: " + p)


def verify_local():
    root = D.parents[1] / "beautybert-research"
    for name, meta in json.loads((D / "evidence/inputs.json").read_bytes()).items():
        p = root / "data" / name
        h = hashlib.sha256()
        with p.open("rb") as src:
            for block in iter(lambda: src.read(1048576), b""):
                h.update(block)
        if h.hexdigest() != meta["sha256"]:
            raise ValueError(name)
    for file, report in [("audit/lazada.json", "lazada"), ("pilot.json", "selection")]:
        if (
            sha(root / "data" / file)
            != json.loads((D / f"data-audit/{report}.json").read_bytes())["sha256"]
        ):
            raise ValueError(file)


def update(stage, status, decision, note, *paths):
    assert stage in [f"P{i:02}" for i in range(10)]
    assert status in ("PENDING", "IN_PROGRESS", "WAITING_USER", "BLOCKED", "DONE")
    assert decision in ("-", "GO", "INCONCLUSIVE", "NO_GO")
    assert status != "DONE" or paths
    events = read()
    old = json.loads(build(events)["STATE.json"])["steps"]
    if int(stage[1:]) >= 4:
        assert all(
            old[k]["status"] == "DONE" and old[k]["decision"] == "GO"
            for k in ["P01", "P02", "P03"]
        )
    if int(stage[1:]) >= 7:
        p06 = old["P06"]
        if p06["decision"] != "GO":
            from annotation.server import closed_pilot

            if not (
                p06["status"] == "DONE"
                and p06["decision"] == "INCONCLUSIVE"
                and "evidence/p06-close.json" in p06["evidence"]
                and closed_pilot(
                    (
                        D.parents[1] / "beautybert-research/data/session.json"
                    ).read_bytes()
                )
                and decision in ("-", "INCONCLUSIVE")
            ):
                raise ValueError(
                    "Gate 2 incomplete. Only the archived exploratory run is allowed."
                )
    e = dict(
        id=stage,
        status=status,
        decision=None if decision == "-" else decision,
        note=note,
        time=datetime.now().astimezone().isoformat(),
        evidence={p: sha(D / p) for p in paths},
    )
    check(events + [e])
    with (D / "ledger.jsonl").open("a", encoding="utf8") as f:
        f.write(json.dumps(e, ensure_ascii=False) + "\n")
    render(events + [e])


def render(events):
    for p, b in build(events).items():
        tmp = D / (p + ".tmp")
        tmp.write_text(b, encoding="utf8")
        tmp.replace(D / p)


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        events = read()
        check(events)
        verify_local()
        for p, b in build(events).items():
            assert (D / p).read_text(encoding="utf8") == b, p
        print("OK", len(events), json.loads(build(events)["STATE.json"])["next"])
    elif sys.argv[1:] == ["resume"]:
        check(read())
        render(read())
    else:
        update(*sys.argv[1:])
