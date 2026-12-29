"""Run the second, assisted review on a separate loopback port and session."""

import argparse
import random
import time
from http.server import HTTPServer
from pathlib import Path

from annotation.round2_batch import verify_batch
from annotation.round2_data import DIR, DOC, advance, load, save
from annotation.server import Handler, Pilot, gate

LIMIT = 1800


def launch_analysis():
    from threading import Thread

    from evaluation.round2_eval import safe_run

    Thread(target=safe_run, name="gate3-recheck", daemon=True).start()


def repeats(rows):
    rng = random.Random(42)
    ids = []
    for group in ["skin", "makeup", "hair"]:
        valid = [
            r["id"]
            for r in rows
            if r["group"] == group
            and r["kind"] not in ("hard", "skip")
            and not r["blind"]
        ]
        ids.extend(rng.sample(valid, min(2, len(valid))))
    rng.shuffle(ids)
    return ids


def summary(state):
    rows = state["rows"]
    result = gate(rows)
    result.pop("passed")
    main = [r for r in rows if not r["blind"]]
    valid = [r for r in main if r["kind"] not in ("hard", "skip")]
    result.update(
        main=len(main),
        edited=sum(bool(r["edited"]) for r in main),
        seconds=round(sum(state["used"]), 2),
        pairs={
            k: sum(
                len({t["aspect"] for t in r["tags"] if t["sent"] == k}) for r in valid
            )
            for k in ("pos", "neg", "neu")
        },
    )
    return result


class Followup(Pilot):
    def suggestion(self, row):
        source, kind, tags = super().suggestion(row)
        return (
            ("codex-assisted-r2" if source == "codex-assisted-v1" else source),
            kind,
            tags,
        )

    def tick(self):
        if self.last is None:
            return
        now = time.monotonic()
        delta = min(max(0, now - self.last), 20, max(0, LIMIT - sum(self.s["used"])))
        self.s["used"][self.s["session"] - 1] += delta
        self.s["spent"] += delta
        self.last = (
            now if sum(self.s["used"]) < LIMIT and now - self.last < 20 else None
        )

    def act(self, d):
        op = d["op"]
        s = self.s
        if d.get("revision", s["revision"]) != s["revision"]:
            raise ValueError("Hãy tải lại trang để tiếp tục.")
        if op == "start":
            if not self.current() or sum(s["used"]) >= LIMIT:
                raise ValueError("Đã hết lượt.")
            self.last = time.monotonic()
            d = dict(d, op="read")
        elif op == "next":
            if self.current() or s["session"] != 1 or sum(s["used"]) >= LIMIT:
                raise ValueError("Chưa đến lượt kiểm tra mù.")
            s.update(
                blind=repeats(s["rows"]),
                session=6,
                draft=None,
                spent=0,
                revision=s["revision"] + 1,
            )
            self.last = None
            self.save()
            d = {"op": "read"}
        result = super().act(d)
        if op == "record" and s["session"] == 1 and len(s["rows"]) == 10 and self.last:
            self.last = None
            result = super().act({"op": "read"})
        result["limit"] = LIMIT
        result["main"] = sum(not r["blind"] for r in s["rows"])
        result["finished"] = sum(s["used"]) >= LIMIT or (
            s["session"] == 6 and not self.current()
        )
        if (
            not self.qa
            and (op in ("record", "undo", "next", "pause") or result["finished"])
            and load(DOC / "STATE.json")["next"] == "R4"
        ):
            save(DOC / "live.json", summary(s))
            if result["finished"]:
                advance(
                    "R4",
                    "DONE",
                    "Đã kết thúc thời gian kiểm duyệt. Chỉ phân tích nhãn thực đã lưu.",
                    ["live.json"],
                )
                launch_analysis()
        return result


class LocalHandler(Handler):
    def run(self):
        if (
            self.command == "GET"
            and self.path == "/"
            and self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"
        ):
            template = Path(__file__).with_name("index.html").read_text(encoding="utf8")
            extra = Path(__file__).with_suffix(".js").read_text(encoding="utf8")
            marker = "setInterval(clock,500)"
            if template.count(marker) != 1:
                raise RuntimeError("Studio changed")
            html = template.replace(marker, extra + "\n" + marker).replace(
                "beautybert-local.jsonl", "beautybert-round2.jsonl"
            )
            return self.send(html.encode(), "text/html")
        return super().run()

    do_GET = run
    do_POST = run


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--qa", action="store_true")
    qa = ap.parse_args().qa
    if qa:
        rows = [
            dict(
                id=str(i),
                index=i,
                group=["skin", "makeup", "hair"][i % 3],
                text="🌿 Mùi thơm nhưng giá hơi cao.",
                product=i,
                family=i,
            )
            for i in range(6)
        ]
        hints = {
            r["id"]: dict(
                kind="product",
                tags=[
                    dict(start=2, end=10, aspect="scent", sent="pos", implicit=False)
                ],
            )
            for r in rows
        }
    else:
        rows, hints = verify_batch()
    server = HTTPServer(("127.0.0.1", 4199 if qa else 4198), LocalHandler)
    server.pilot = Followup(
        rows, DIR / ("qa.json" if qa else "session.json"), qa, hints
    )
    if not qa and load(DOC / "STATE.json")["next"] == "R5":
        launch_analysis()
    server.serve_forever()
