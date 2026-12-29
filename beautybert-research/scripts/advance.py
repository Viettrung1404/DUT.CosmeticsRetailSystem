"""Resume milestones without reading or transmitting any client identifiers."""

import argparse
import hashlib
import json
import time

from annotation.server import ROOT, closed_pilot, gate
from scripts import progress as log


def result(a, b):
    return sum(a["groups"][g]["pair"] > b["groups"][g]["pair"] for g in a["groups"])


def decide(rows, m):
    from evaluation.pilot import bootstrap

    best = max(("B2", "B3", "B4"), key=lambda k: m[k]["pair"])
    a = m[best]
    b = m["B0"]
    candidate = max(("B3", "B4"), key=lambda k: m[k]["pair"])
    control = max(("B1", "B2"), key=lambda k: m[k]["pair"])
    ci = bootstrap(rows, a, b)
    diff = bootstrap(rows, m[candidate], m[control])
    signal = bool(
        ci
        and ci[0] > 0
        and a["pair"] >= 0.55
        and a["pair"] - b["pair"] >= 0.10
        and result(a, b) >= 2
    )
    neural = "GO" if signal and diff and diff[0] > 0 else "INCONCLUSIVE"
    if diff and diff[1] < 0:
        neural = "NO_GO"
    return dict(
        data="GO" if signal else "INCONCLUSIVE",
        transformer=neural,
        hardware="GO",
        best=best,
        vs_B0=ci,
        groups_above_B0=result(a, b),
        comparison=[candidate, control],
        delta_ci=diff,
    )


def chart(res):
    svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 340"><rect width="640" height="340" fill="white"/><text x="15" y="22">Micro-F1 cặp · tỷ lệ dữ liệu train</text>'
    ]
    for i in range(6):
        y = 286 - i * 48
        svg.append(
            f'<path d="M54 {y}H530" stroke="#ddd"/><text x="12" y="{y + 5}">{i / 5:.1f}</text>'
        )
    for i, x in enumerate(res):
        svg.append(f'<text x="{50 + i * 150}" y="310">{float(x):.0%}</text>')
    for i, c in enumerate(["#777", "#d6604d", "#264588", "#178154", "#812ca2"]):
        k = f"B{i}"
        points = []
        for j, v in enumerate(res.values()):
            if k in v:
                x, y = 65 + j * 150, 286 - v[k]["pair"] * 240
                points.append(f"{x},{y}")
                svg.append(f'<circle cx="{x}" cy="{y}" r="4" fill="{c}"/>')
        svg.append(
            f'<polyline points="{" ".join(points)}" stroke="{c}" stroke-width="2" fill="none"/><text x="555" y="{70 + i * 42}" fill="{c}">{k}</text>'
        )
    return "".join(svg) + "</svg>"


def write(path, obj):
    (log.D / path).write_text(
        json.dumps(obj, indent=2, ensure_ascii=False), encoding="utf8"
    )


def run(s, snapshot=None):
    from evaluation.pilot import evaluate, validate

    rows = (
        validate(s["rows"])
        if snapshot is None
        else validate(s["rows"], exploratory_snapshot=snapshot)
    )
    stamp = hashlib.sha256(json.dumps(s["rows"], sort_keys=True).encode()).hexdigest()[
        :12
    ]
    version = hashlib.sha256((ROOT / "evaluation/pilot.py").read_bytes()).hexdigest()
    directory = "experiments/" + stamp + "-" + version[:8]
    target = log.D / directory
    target.mkdir(parents=True, exist_ok=True)
    local = ROOT / directory
    local.mkdir(parents=True, exist_ok=True)
    log.update("P07", "IN_PROGRESS", "-", f"B0–B4, 3 fold theo sản phẩm, lô {stamp}.")
    cached = local / "validation.json"
    if cached.exists() and json.loads(cached.read_bytes())["version"] == version:
        res = json.loads(cached.read_bytes())["scores"]
    else:
        res = evaluate(rows)
        cached.write_text(json.dumps(dict(version=version, scores=res)))
    models = res["1.0"]
    if "skip" in models:
        raise ValueError("Insufficient support")
    decision = decide(rows, models)
    if snapshot is not None:
        decision.update(
            mode="exploratory",
            gate2="INCONCLUSIVE",
            data="INCONCLUSIVE",
            transformer="INCONCLUSIVE",
        )
    for v in models.values():
        v.pop("counts", None)
    support = {}
    for row in rows:
        for aspect in {t["aspect"] for t in row["tags"]}:
            support[aspect] = support.get(aspect, 0) + 1
    write(
        directory + "/metrics.json",
        dict(
            version=version,
            metrics=res,
            support=support,
            rare=[k for k, v in support.items() if v < 10],
        ),
    )
    log.update(
        "P07",
        "DONE",
        "-",
        f"Kết quả phát triển lô {stamp}."
        if snapshot is None
        else f"Thăm dò lô {stamp}, Gate 2 chưa đủ lượt lặp.",
        directory + "/metrics.json",
    )
    chartfile = directory + "/curve.svg"
    (log.D / chartfile).write_text(chart(res), encoding="utf8")
    mean = sum(s["used"]) / len(rows)
    h = json.loads((log.D / "evidence/hardware-20261221-144915.json").read_bytes())[
        "results"
    ]["H4"]
    report = [
        "# Kết quả phát triển BeautyBERT",
        "",
        f"Lô {stamp}. {len(rows)} mẫu. Có hỗ trợ bằng luật và {sum(r.get('source') == 'codex-assisted-v1' for r in rows)} mẫu được gợi ý bởi Codex. Người duyệt có thể bị ảnh hưởng bởi gợi ý. Kiểm tra lặp cùng người, chưa có test độc lập.",
        "",
        "| Mô hình | Micro-F1 cặp | Macro-F1 khía cạnh | Macro-F1 cực tính |",
        "|---|---:|---:|---:|",
    ]
    for k, v in models.items():
        report.append(
            f"| {k} | {v['pair']:.3f} | {v['aspect']:.3f} | {v['sentiment']:.3f} |"
        )
    if snapshot is not None:
        g = gate(s["rows"])
        report[0] = "# BeautyBERT · Kết quả thăm dò"
        report.insert(
            2,
            f"Gate 2 chưa đạt. Có {g['repeat']} lượt kiểm tra trong {len(s['blind'])} lượt dự kiến, dưới 10% của {len(rows)} mẫu hợp lệ. F1 khía cạnh khi tự gán lại là {g['aspect_f1']:.3f}, nhất quán cực tính trên khía cạnh trùng là {g['sentiment_agreement']:.1%}. Không dùng lượt lặp hoặc bản nháp để huấn luyện hay tính điểm mô hình.\n",
        )
        report += [
            "",
            "| Mô hình | Da mặt | Son | Dầu gội | Đỉnh CUDA MiB | Thời gian 3 fold (s) |",
            "|---|---:|---:|---:|---:|---:|",
        ]
        for k, v in models.items():
            report.append(
                f"| {k} | "
                + " | ".join(
                    f"{v['groups'][g]['pair']:.3f}" for g in ("skin", "makeup", "hair")
                )
                + f" | {v['peak_mib']:.0f} | {v['elapsed_s']:.1f} |"
            )
    report += ["", "![Đường học](curve.svg)", "", "## Lỗi và chi phí"]
    best = models[decision["best"]]
    for issue, count in best["errors"].items():
        report.append(
            f"- {issue} có {count} câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp."
        )
    report += [
        "Các nhóm lỗi có thể trùng nhau. Phủ định, teencode là dấu hiệu theo luật. So lại các nhãn hiếm và kiểm tra lặp. Chưa kết luận ảnh hưởng tiêu cực giữa các ngành.",
        "Chi phí gán nhãn gồm cả thời gian kiểm tra và bỏ qua. Ước tính một epoch LoRA dùng tốc độ H4 kỹ thuật, chưa gồm tách từ.",
    ]
    for n in (1000, 3000, 5000):
        report.append(
            f"- {n} câu khoảng {mean * n / 3600:.2f} giờ kiểm duyệt và {n / h['rows_s']:.1f} giây H4."
        )
    report += [
        "",
        "## Quyết định",
        f"Dữ liệu {decision['data']} · Transformer {decision['transformer']} · Máy {decision['hardware']}.",
        f"So với B0, khoảng chênh 95% theo bootstrap sản phẩm {decision['vs_B0']}. Chênh {decision['comparison']} là {decision['delta_ci']}. So sánh thăm dò sau chọn mô hình.",
        "Nếu có tín hiệu, đề xuất tăng nhãn nhóm yếu, đo trên test riêng và so học riêng với học chung. Nếu chưa đủ bằng chứng, kiểm tra nguồn và độ nhất quán trước. Không tự triển khai tiếp.",
    ]
    file = directory + "/report.md"
    (log.D / file).write_text("\n".join(report), encoding="utf8")
    log.update("P08", "DONE", "-", "Đã đo đường học, lỗi và chi phí.", chartfile, file)
    write(directory + "/decision.json", decision)
    log.update(
        "P09",
        "DONE",
        decision["transformer"],
        "Dừng. Xem ba kết luận riêng trong báo cáo.",
        file,
        directory + "/decision.json",
    )


def advance():
    events = log.read()
    log.check(events)
    state = json.loads(log.build(events)["STATE.json"])
    if state["next"] == "STOP":
        return True
    snapshot = (ROOT / "data/session.json").read_bytes()
    exploratory = closed_pilot(snapshot)
    s = json.loads(snapshot)
    if len(s["used"]) != 6 or not all(0 <= t <= 900 for t in s["used"]):
        raise ValueError("Invalid time")
    rows = s["rows"]
    g = gate(rows)
    n = len(rows)
    i = s["session"]
    done = i == 6 and (
        s["used"][5] >= 900 or (s["blind"] and g["repeat"] == len(s["blind"]))
    )
    if not done and not exploratory:
        note = f"Phiên {i}/6 · {n} lượt · {g['valid']} hợp lệ · {sum(s['used']) / 60:.1f}/90 phút. Tiếp tục trong Studio."
        second = [r for r in rows if r["session"] == 2]
        checkpoint = i == 2 and len(second) == 10
        if checkpoint:
            mid = gate(second)["short_median"]
            timing = f"{mid:.1f}s" if mid is not None else "chưa đo được"
            note += f" Sau 10 câu phiên 2, đổi {sum(bool(r['edited']) for r in second)} gợi ý. Trung vị câu ngắn {timing}."
        marker = f"Phiên {i}/6 · {n} lượt ·"
        if (
            n
            and (checkpoint or n % 30 == 0 or s["used"][i - 1] >= 900)
            and marker not in state["steps"]["P06"].get("note", "")
        ):
            log.update("P06", "WAITING_USER", "-", note)
        return False
    key = hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()[:12]
    file = f"evidence/gate2-{key}.json"
    write(file, dict(gate=g, minutes=sum(s["used"]) / 60))
    if exploratory:
        log.verify_local()
        log.update(
            "P06",
            "DONE",
            "INCONCLUSIVE",
            f"Đã duyệt 300 câu. Kiểm tra lại {g['repeat']}/{len(s['blind'])}, dừng theo yêu cầu. Chỉ phân tích thăm dò.",
            file,
            "evidence/p06-close.json",
        )
        run(s, snapshot)
        return True
    if not g["passed"]:
        log.update(
            "P06",
            "BLOCKED",
            "INCONCLUSIVE",
            "Gate 2 chưa đạt. Không tăng thời gian kiểm duyệt.",
            file,
        )
        return True
    log.verify_local()
    log.update("P06", "DONE", "GO", "Đủ nhãn theo tiêu chí vận hành.", file)
    run(s)
    return True


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--watch", action="store_true")
    opt = ap.parse_args()
    while True:
        try:
            if advance() or not opt.watch:
                break
        except Exception as e:
            current = json.loads(log.build(log.read())["STATE.json"])["next"]
            if current in ("P07", "P08", "P09"):
                log.update(
                    current,
                    "BLOCKED",
                    "INCONCLUSIVE",
                    "Lỗi thực thi "
                    + type(e).__name__
                    + ". Xem log riêng trước khi tiếp tục.",
                )
            raise
        time.sleep(10)
