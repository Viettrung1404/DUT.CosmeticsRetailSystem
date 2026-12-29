"""Isolated blind P16 review queue. No model output or prior labels in the UI."""

import argparse
import random
from collections import Counter, defaultdict
from http.server import HTTPServer
from pathlib import Path

from annotation.round2_data import DIR, ROOT, load, private, save, sha, unique_mask
from annotation.server import Handler, Pilot, checked
from evaluation.lora_probe import dataset
from evaluation.round2_replay import validate

DOC = ROOT.parent / "docs/beautybert/Gate4"
DATA = ROOT / "data/gate4"
EXP = ROOT / "experiments/gate4"
GROUPS = ("skin", "makeup", "hair")


def locked(path, data):
    if path.exists():
        if load(path) != data:
            raise ValueError(f"Changed {path.name}")
    else:
        save(path, data)


def partition(rows, old):
    rng = random.Random(401)
    groups = defaultdict(list)
    banned = {r["family"] for r in old}
    for r in rows:
        if r["family"] not in banned:
            groups[r["family"]].append(r)
    new = []
    for g in GROUPS:
        choices = sorted(
            k for k, v in groups.items() if v[0]["group"] == g and len(v) >= 2
        )
        for k in rng.sample(choices, 5):
            new.extend(rng.sample(sorted(groups[k], key=lambda r: r["id"]), 2))
    rng.shuffle(new)
    families = {r["family"] for r in new}
    ids = {r["id"] for r in old}
    rest = [r for r in rows if r["family"] not in families and r["id"] not in ids]
    for name in ("family", "product", "id"):
        if {r[name] for r in old + rest} & {r[name] for r in new}:
            raise ValueError(name)
    if len(families) != 15 or len(set(r["id"] for r in new)) != 30:
        raise ValueError("Batch")
    return new, rest


def prepare():
    extra = validate()
    old = dataset() + extra
    pool = load(DIR / "eligible.json")
    new, rest = partition(pool, old)
    if (
        any(private(r["text"]) for r in new)
        or not unique_mask([r["text"] for r in old + new]).all()
    ):
        raise ValueError("Privacy or overlap")
    DATA.mkdir(exist_ok=True)
    EXP.mkdir(exist_ok=True)
    locked(DATA / "holdout.json", new)
    split = dict(
        seed=401,
        total=len(new),
        groups=dict(Counter(r["group"] for r in new)),
        families=len(set(r["family"] for r in new)),
        source=sha(DIR / "eligible.json"),
        heldout=sha(DATA / "holdout.json"),
        remaining=len(rest),
        labeled=len(old),
        reserve_read=False,
        plan=sha(DOC / "PLAN.md"),
    )
    locked(DOC / "split.json", split)
    return new, rest


def inspect(rows, s):
    if (
        s["session"] != 6
        or s["blind"] != [r["id"] for r in rows]
        or len(s["rows"]) > len(rows)
    ):
        raise ValueError("Queue")
    usable = []
    for r, item in zip(s["rows"], rows):
        if (
            any(r[k] != v for k, v in item.items())
            or not r["blind"]
            or r["source"] != "blind"
            or r["suggestions"]
            or r.get("suggested_kind") is not None
        ):
            raise ValueError("Not blind")
        if r["kind"] not in ("product", "none", "service", "hard", "skip") or bool(
            checked(r, r["tags"])
        ) != (r["kind"] == "product"):
            raise ValueError("Tags")
        if r["kind"] not in ("hard", "skip"):
            usable.append(r)
    n = len(s["rows"])
    status = "DONE" if n == len(rows) or s["used"][5] >= 900 else "WAITING_USER"
    return dict(
        status=status,
        saved=n,
        usable=len(usable),
        seconds=round(s["used"][5], 2),
        size=len(rows),
    ), usable


class Review(Pilot):
    def __init__(self, rows, path, qa=False):
        super().__init__(rows, path, qa)
        if not path.exists():
            self.s.update(session=6, blind=[r["id"] for r in rows])
            self.save()
        self.publish()

    def publish(self):
        info, _ = inspect(self.rows, self.s)
        if not self.qa:
            save(DOC / "live.json", info)

    def act(self, d):
        if d["op"] == "next":
            raise ValueError("One batch only")
        data = super().act(d)
        if d["op"] in ("record", "undo", "pause") or self.s["used"][5] >= 900:
            self.publish()
        return data


class Local(Handler):
    def do_GET(self):
        if (
            self.path == "/"
            and self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"
        ):
            template = Path(__file__).with_name("index.html").read_text(encoding="utf8")
            code = Path(__file__).with_name("blind12.js").read_text(encoding="utf8")
            for a, b in [
                ("GATE 3", "P16"),
                ("Kiểm tra độ nhất quán", "P16 · Sản phẩm mới"),
                ("Tự gán lại", "Đánh giá độc lập"),
                (
                    "Câu lặp chỉ để đo độ nhất quán.",
                    "Không có gợi ý. Chọn Thiếu thông tin nếu chỉ khen chung hoặc chưa dùng.",
                ),
                ("Quay lại Codex để xem tổng kết.", "Đã lưu riêng cho P16."),
            ]:
                if a not in code:
                    raise ValueError("Template")
                code = code.replace(a, b)
            marker = "setInterval(clock,500)"
            if template.count(marker) != 1:
                raise ValueError("Template")
            html = template.replace(marker, code + "\n" + marker).replace(
                "beautybert-local.jsonl", "p16.jsonl"
            )
            return self.send(html.encode(), "text/html")
        return super().do_GET()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--qa", action="store_true")
    args = ap.parse_args()
    DATA.mkdir(exist_ok=True)
    batch = (
        [dict(id="demo", group="skin", text="🙂 Gel thấm nhanh.")]
        if args.qa
        else prepare()[0]
    )
    srv = HTTPServer(("127.0.0.1", 4204 if args.qa else 4203), Local)
    srv.pilot = Review(
        batch, DATA / ("qa.json" if args.qa else "session.json"), args.qa
    )
    srv.serve_forever()
