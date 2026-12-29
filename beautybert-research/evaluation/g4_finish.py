"""Verify cached predictions and score a closed P16 session once, without re-training."""

import argparse
import json
import time
from datetime import datetime
from pathlib import Path

import numpy as np

from annotation.gate4 import DATA, DOC, EXP, inspect, load, locked, prepare, save, sha
from evaluation.evidence import eligible
from evaluation.g3 import CLASSES, bins, inputs, truth
from evaluation.g4_score import LIMITS4, PRIMARY, assess
from evaluation.g4_train import read, schedule, version
from evaluation.round2_replay import validate


def unpack(path, expected, mask):
    if sha(path) != expected:
        raise ValueError("Prediction drift")
    with np.load(path) as z:
        p = {k: z[k] for k in z.files if not k.startswith("scores_")}
        scores = {k: z["scores_" + k] for k in p}
    for k, v in p.items():
        if (
            v.shape != mask.shape
            or v.dtype != bool
            or not np.isfinite(scores[k]).all()
            or (v & ~mask).any()
        ):
            raise ValueError(k)
        if k != "lex_stack_apart":
            np.testing.assert_array_equal(v, (scores[k] >= 0.38) & mask)
    return p, scores


def verify():
    src = Path(__file__).parent
    validate()
    frozen = load(DOC / "frozen.json")
    main = load(DOC / "dev.json")
    log = load(DOC / "training.json")
    if not (
        main["code"] == sha(src / "g4_score.py") == frozen["code"]
        and main["training"] == sha(DOC / "training.json") == frozen["training"]
        and main["hashes"]["external"] == frozen["sha256"]
        and sha(DOC / "split.json") == frozen["split"]
        and log["version"] == version()
        and log["checkpoint"] == sha(EXP / "head.pt")
        and main["thresholds"] == LIMITS4
        and main["primary"] == PRIMARY
    ):
        raise ValueError("Snapshot drift")
    p14 = load(DOC / "p14.json")
    if (
        p14["code"] != sha(src / "g4_data.py")
        or p14["file"] != sha(DATA / "weak.json")
        or p14["split"] != sha(DOC / "split.json")
    ):
        raise ValueError("Weak drift")
    for name, digest in load(DOC / "features.json").items():
        if sha(EXP / (name + ".npz")) != digest:
            raise ValueError(name)
    rows, d, y = inputs()
    checks = []
    for key, tr, te in schedule(rows):
        v = read(key, tr, te)
        logs = load(EXP / (key + ".json"))
        if not all(
            logs[f"{m}_{seed}"]["gradient_max"] > 0 for m in v for seed in log["seeds"]
        ):
            raise ValueError("Gradient")
        checks.append(key)
    for k in ("42", "137"):
        p, s = unpack(EXP / (k + ".npz"), main["hashes"][k], d["mask"])
        if assess(rows, y, p, s) != main[k]:
            raise ValueError("Score drift")
        for name, a in p.items():
            common = int(np.count_nonzero(a & y))
            stat = main[k]["metrics"][name]
            if (
                stat["tp"] != common
                or abs(stat["pair"] - 2 * common / (int(a.sum()) + 520)) > 1e-12
            ):
                raise ValueError("F1 drift")
    new, _ = prepare()
    data = unpack(
        EXP / "frozen.npz", frozen["sha256"], eligible([r["group"] for r in new])
    )
    locked(
        DOC / "verification.json",
        dict(
            splits=len(checks),
            fits=log["fits"],
            dev=sha(DOC / "dev.json"),
            frozen=sha(DOC / "frozen.json"),
            references=520,
            methods=len(data[0]),
            blind_size=len(new),
        ),
    )
    return main, new, data


def final_score(new, data):
    live = load(DOC / "live.json")
    if live["status"] != "DONE":
        return None
    info, valid = inspect(new, load(DATA / "session.json"))
    if info != live:
        raise ValueError("Session drift")
    ix = {r["id"]: i for i, r in enumerate(new)}
    ids = [ix[r["id"]] for r in valid]
    p, s = ({k: v[ids] for k, v in block.items()} for block in data)
    y = bins([truth(r) for r in valid], CLASSES)
    score = assess(valid, y, p, s)
    score.update(
        session=sha(DATA / "session.json"), review=info, frozen=sha(DOC / "frozen.json")
    )
    locked(DOC / "p16.json", score)
    return score


def verdict(dev, test):
    reasons = []
    for k in ("42", "137"):
        if not dev[k]["met"]:
            reasons.append("dev_" + k)
    if test is None:
        reasons.append("waiting_for_blind_labels")
    elif test["status"] != "SCORED" or test["n"] != 30 or not all(test["pairs"]):
        reasons.append("insufficient_blind_coverage")
    elif not test["met"]:
        reasons.append("blind_thresholds")
    return dict(
        decision="INCONCLUSIVE" if reasons else "GO",
        reasons=reasons,
        technical_status="DONE",
        new_products="WAITING_USER" if test is None else "DONE",
        next="P16_BLIND" if test is None else "STOP",
        P17=False,
    )


def track(dev, test):
    gate = verdict(dev, test)
    src = "../../../beautybert-research/"
    steps = [
        (
            "P14",
            "DONE",
            None,
            [
                "PLAN.md",
                "split.json",
                "p14.json",
                "features.json",
                src + "annotation/gate4.py",
                src + "evaluation/g4_data.py",
            ],
        ),
        ("P15", "DONE", None, ["training.json", src + "evaluation/g4_train.py"]),
        (
            "P16_TECH",
            "DONE",
            None,
            [
                "dev.json",
                "frozen.json",
                "verification.json",
                src + "evaluation/g4_score.py",
                src + "evaluation/g4_finish.py",
                src + "tests/test_gate4.py",
            ],
        ),
        ("P16", gate["new_products"], None, ["p16.json"] if test else ["frozen.json"]),
        (
            "Gate4",
            "DONE" if test else "WAITING_USER",
            gate["decision"],
            ["gate.json"] if test else ["preliminary.json"],
        ),
    ]
    path = DOC / "ledger.jsonl"
    events = (
        [json.loads(line) for line in path.read_bytes().splitlines()]
        if path.exists()
        else []
    )
    for e in events:
        for name, digest in e["files"].items():
            if sha(DOC / name) != digest:
                raise ValueError("Ledger drift " + name)
    locked(DOC / ("gate.json" if test else "preliminary.json"), gate)
    latest = {e["id"]: e for e in events}
    for key, status, decision, files in steps:
        event = dict(
            id=key,
            status=status,
            decision=decision,
            files={name: sha(DOC / name) for name in files},
        )
        if key in latest and latest[key]["status"] == status:
            if any(latest[key][k] != v for k, v in event.items()):
                raise ValueError(key)
            continue
        if key in latest and latest[key]["status"] == "DONE":
            raise ValueError("Already closed")
        event["time"] = datetime.now().astimezone().isoformat()
        with path.open("a", encoding="utf8") as f:
            print(json.dumps(event), file=f)
        latest[key] = event
    state = dict(
        **gate, updated=latest["Gate4"]["time"], steps=latest, live="live.json"
    )
    save(DOC / "STATE.json", state)
    lines = ["# Gate 4 · Kết quả kiểm tra trên sản phẩm mới", ""]
    if not test:
        lines += [
            "Chưa có kết quả kiểm chứng. [Tiến độ Studio](live.json) cập nhật khi lưu. Dự đoán đã khóa trước khi chấm."
        ]
    else:
        lines += [
            f"Đã lưu {test['review']['saved']}/30 câu, trong đó {test['n']} câu hợp lệ. [Kết quả chi tiết](p16.json)."
        ]
        if test["status"] == "SCORED":
            lines += [
                "",
                "| Phương pháp | F1 cặp | F1 khía cạnh | F1 cảm xúc | F1 tiêu cực | F1 trung lập | Nhóm thấp nhất |",
                "|---|---:|---:|---:|---:|---:|---:|",
            ]
            for name, v in test["metrics"].items():
                cells = ["—" if v[k] is None else f"{100 * v[k]:.2f}%" for k in LIMITS4]
                lines.append("| " + " | ".join([name] + cells) + " |")
            lines += [
                "",
                "Cấu hình chính là weak. Chỉ diễn giải lớp có mẫu tham chiếu. Đây là phép kiểm tra nhỏ, mỗi ngành có tối đa 10 câu.",
            ]
        else:
            lines += ["", "Thiếu lớp, nhóm hoặc cặp tham chiếu để chấm đầy đủ."]
    lines += [
        "",
        f"Gate 4 **{gate['decision']}**. Dừng trước P17. [Trạng thái](STATE.json).",
    ]
    (DOC / "STATUS.md").write_text("\n".join(lines) + "\n", encoding="utf8")
    print(gate, flush=True)


def main(watch=False):
    dev, new, data = verify()
    test = final_score(new, data)
    track(dev, test)
    if watch and test is None:
        while True:
            time.sleep(6)
            if load(DOC / "live.json")["status"] == "DONE":
                dev, new, data = verify()
                track(dev, final_score(new, data))
                break


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--watch", action="store_true")
    main(p.parse_args().watch)
