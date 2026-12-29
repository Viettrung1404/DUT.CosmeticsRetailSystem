"""Local, single-user, resumable annotation. QA is isolated from the timed pilot."""

import argparse
import hashlib
import json
import random
import re
import secrets
import statistics
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TAX = json.loads((ROOT / "configs/taxonomy.json").read_bytes())
DOC = ROOT.parent / "docs/beautybert"


def closed_pilot(snapshot, record_path=DOC / "evidence/p06-close.json"):
    if not record_path.exists():
        return False
    record = json.loads(record_path.read_bytes())
    if (
        record["mode"] != "exploratory"
        or hashlib.sha256(snapshot).hexdigest() != record["session_sha256"]
    ):
        raise ValueError(
            "Snapshot differs from the signed-off pilot. Inspect before proceeding."
        )
    return True


def rules(row):
    found = []
    for pattern, aspect, sent in [
        ("thấm nhanh", "absorb", "pos"),
        ("mùi hơi nồng|mùi nồng", "scent", "neg"),
        ("thơm nhẹ|mùi dễ chịu", "scent", "pos"),
        ("giá rẻ", "price", "pos"),
        ("nhanh trôi|dễ trôi", "lasting", "neg"),
        ("lên màu đẹp", "color", "pos"),
        ("hơi khô|hơi rít", "feel", "neg"),
        ("sạch gàu", "scalp", "pos"),
    ]:
        if aspect not in TAX["common"] and aspect not in TAX[row["group"]]:
            continue
        m = re.search(pattern, row["text"], re.I)
        if m and not re.search(
            r"\b(không|ko|chưa|chẳng|k)\s*$", row["text"][: m.start()], re.I
        ):
            found.append(
                dict(
                    start=m.start(),
                    end=m.end(),
                    aspect=aspect,
                    sent=sent,
                    implicit=False,
                )
            )
    return sorted(found, key=lambda x: x["start"])


def checked(row, tags):
    seen = set()
    for t in tags:
        a, b = t["start"], t["end"]
        if not (
            type(a) is int
            and type(b) is int
            and 0 <= a < b <= len(row["text"])
            and row["text"][a:b].strip()
            and t["aspect"] in TAX["common"] | TAX[row["group"]]
            and t["sent"] in ("pos", "neg", "neu")
            and isinstance(t["implicit"], bool)
            and (a, b, t["aspect"]) not in seen
        ):
            raise ValueError("Vui lòng kiểm tra nhãn trùng hoặc vị trí đoạn trích.")
        seen.add((a, b, t["aspect"]))
    return tags


def gate(rows):
    main = [r for r in rows if not r["blind"]]
    real = [r for r in main if r["kind"] not in ("hard", "skip")]
    keyed = {r["id"]: r for r in real}
    blind = [r for r in rows if r["blind"] and r["id"] in keyed]
    times = [r["seconds"] for r in real if len(r["text"]) <= 120]
    m = statistics.median(times) if times else None

    def pairs(r):
        return {(t["aspect"], t["sent"]) for t in r["tags"]}

    hit = total = agree = 0
    for r in blind:
        a, b = pairs(r), pairs(keyed[r["id"]])
        x, y = {t[0] for t in a}, {t[0] for t in b}
        hit += len(x & y)
        total += len(x) + len(y)
        agree += sum(
            {t for t in a if t[0] == k} == {t for t in b if t[0] == k} for k in x & y
        )
    f1 = 2 * hit / total if total else None
    acc = agree / hit if hit else None
    unsure = sum(r["kind"] == "hard" for r in main) / max(1, len(main))
    groups = len({r["group"] for r in real})
    ok = (
        len(real) >= 150
        and groups == 3
        and m is not None
        and m <= 20
        and unsure <= 0.15
        and len(blind) >= len(real) * 0.10
        and (f1 or 0) >= 0.8
        and (acc or 0) >= 0.8
    )
    return dict(
        valid=len(real),
        groups=groups,
        short_median=m,
        hard_fraction=unsure,
        repeat=len(blind),
        aspect_f1=f1,
        sentiment_agreement=acc,
        passed=ok,
    )


def load_prelabels(rows, batch, path):
    """Private hints for this snapshot only. Never mix with accepted labels."""
    if not path.exists():
        return {}
    hints = json.loads(path.read_bytes())
    if (
        hints["batch"] != hashlib.sha256(batch).hexdigest()
        or hints["source"] != "codex-assisted-v1"
    ):
        raise ValueError("Wrong prelabel batch")
    byid = {row["id"]: row for row in rows}
    for key, item in hints["items"].items():
        row = byid[key]
        if item["kind"] not in ("product", "service", "none") or bool(item["tags"]) != (
            item["kind"] == "product"
        ):
            raise ValueError("Invalid prelabel kind")
        checked(row, item["tags"])
    return hints["items"]


def merge_draft(draft, hint):
    # A saved edit, including a deliberate deletion, takes priority. Only
    # supplement the in-progress draft from the original rules-based client.
    if not draft or draft.get("reviewed") or draft["kind"] != "product" or not hint:
        return draft
    tags = list(draft["tags"])
    for t in hint["tags"]:
        if not any(
            t["start"] < u["end"] and u["start"] < t["end"] for u in draft["tags"]
        ):
            tags.append(t)
    return dict(kind="product", tags=tags)


class Pilot:
    def __init__(self, rows, path, qa=False, hints=None):
        self.path = path
        self.closed = path == ROOT / "data/session.json" and closed_pilot(
            path.read_bytes() if path.exists() else b""
        )
        self.rows = rows
        self.qa = qa
        self.hints = hints or {}
        self.byid = {r["id"]: r for r in rows}
        self.last = None
        self.token = secrets.token_hex(16)
        self.s = (
            json.loads(path.read_bytes())
            if path.exists()
            else dict(
                rows=[],
                session=1,
                used=[0.0] * 6,
                spent=0.0,
                draft=None,
                blind=[],
                revision=0,
            )
        )
        if not qa and self.s.get("batch", self.fingerprint()) != self.fingerprint():
            raise RuntimeError("Pilot changed")

    def fingerprint(self):
        return hashlib.sha256(
            json.dumps([TAX, self.rows], sort_keys=True).encode()
        ).hexdigest()

    def save(self):
        self.s.setdefault("batch", self.fingerprint())
        p = self.path.with_suffix(".tmp")
        p.write_text(json.dumps(self.s, ensure_ascii=False), encoding="utf8")
        p.replace(self.path)

    def current(self):
        s = self.s
        if s["session"] < 6:
            i = len(s["rows"])
            return self.rows[i] if i < len(self.rows) else None
        i = sum(x["blind"] for x in s["rows"])
        return self.byid[s["blind"][i]] if i < len(s["blind"]) else None

    def suggestion(self, row):
        if self.s["session"] == 6 or not row:
            return "blind", None, []
        hint = self.hints.get(row["id"])
        if hint:
            return "codex-assisted-v1", hint["kind"], hint["tags"]
        tags = rules(row)
        return ("rules" if tags else "manual"), None, tags

    def tick(self):
        if self.last is None:
            return
        now = time.monotonic()
        s = self.s
        i = s["session"] - 1
        delta = min(now - self.last, 20, 900 - s["used"][i])
        s["used"][i] += delta
        s["spent"] += delta
        self.last = now if s["used"][i] < 900 and now - self.last < 20 else None

    def act(self, d):
        s = self.s
        op = d["op"]
        if self.closed and op != "read":
            raise ValueError("Đã kết thúc kiểm duyệt. Tải lại trang để xem tổng kết.")
        i = s["session"] - 1
        self.tick()
        if d.get("revision", s["revision"]) != s["revision"]:
            raise ValueError("Đã thay đổi ở tab khác. Tải lại trang.")
        row = self.current()
        if op == "start" and row and s["used"][i] < 900:
            self.last = time.monotonic()
        elif op == "pause":
            self.last = None
        elif (
            op == "next"
            and i < 5
            and (s["used"][i] >= 900 or not row or d.get("confirm"))
        ):
            self.last = None
            if not row:
                s["session"] = 5
            s["session"] += 1
            if s["session"] == 6:
                candidates = [
                    r["id"] for r in s["rows"] if r["kind"] not in ("hard", "skip")
                ]
                s["blind"] = random.Random(42).sample(
                    candidates, round(len(candidates) * 0.125)
                )
                s["draft"] = None
                s["spent"] = 0
        elif op in ("draft", "record", "undo"):
            if self.last is None:
                raise ValueError("Đã tạm dừng hoặc hết phiên. Hãy kiểm tra đồng hồ.")
            if op == "undo":
                if not s["rows"] or s["rows"][-1]["session"] != i + 1:
                    raise ValueError("Không có câu vừa lưu trong phiên này.")
                old = s["rows"].pop()
                s["spent"] += old["seconds"]
                s["draft"] = {
                    "tags": old["tags"],
                    "kind": old["kind"],
                    "reviewed": True,
                }
            else:
                if not row or d["id"] != row["id"]:
                    raise ValueError("Mẫu đã thay đổi.")
                tags = checked(row, d["tags"])
                kind = d["kind"]
                if kind not in ("product", "service", "none", "hard", "skip"):
                    raise ValueError("Loại câu không hợp lệ.")
                if op == "draft":
                    s["draft"] = dict(tags=tags, kind=kind, reviewed=True)
                else:
                    if kind == "product" and not tags:
                        raise ValueError(
                            "Bôi đen ít nhất một ý hoặc chọn loại câu khác."
                        )
                    if kind != "product":
                        tags = []
                    source, suggested_kind, suggestions = self.suggestion(row)
                    mixed = sorted(
                        {
                            a["aspect"]
                            for a in tags
                            for b in tags
                            if a["aspect"] == b["aspect"]
                            and {a["sent"], b["sent"]} == {"pos", "neg"}
                        }
                    )
                    s["rows"].append(
                        dict(
                            **row,
                            version=TAX["version"],
                            kind=kind,
                            tags=tags,
                            mixed=mixed,
                            seconds=s["spent"],
                            blind=i == 5,
                            session=i + 1,
                            suggestions=suggestions,
                            source=source,
                            suggested_kind=suggested_kind,
                            edited=tags != suggestions
                            or (suggested_kind is not None and kind != suggested_kind),
                        )
                    )
                    s["spent"] = 0
                    s["draft"] = None
                    if (
                        not self.current()
                        or (i == 0 and len(s["rows"]) == 30)
                        or (i == 1 and sum(r["session"] == 2 for r in s["rows"]) == 10)
                    ):
                        self.last = None
            s["revision"] += 1
        elif op not in ("read", "pulse"):
            raise ValueError("Không thể thực hiện thao tác.")
        if op == "next":
            s["revision"] += 1
        if op != "read" or self.last is not None or not self.path.exists():
            self.save()
        row = self.current()
        source, suggested_kind, suggestions = self.suggestion(
            row if self.last else None
        )
        draft = s["draft"] if self.last else None
        if self.last and s["session"] != 6:
            draft = merge_draft(draft, self.hints.get(row["id"]))
        second = [r for r in s["rows"] if r.get("session") == 2]
        return dict(
            token=self.token,
            closed=self.closed,
            qa=self.qa,
            revision=s["revision"],
            active=self.last is not None,
            session=s["session"],
            used=s["used"],
            count=len(s["rows"]),
            size=len(self.rows),
            audit=gate(s["rows"]),
            row=row if self.last else None,
            available=bool(row) and not self.closed,
            draft=draft,
            assisted=bool(row and s["session"] != 6 and row["id"] in self.hints),
            second_count=len(second),
            second_median=gate(second)["short_median"],
            second_edited=sum(bool(r["edited"]) for r in second),
            remaining=len(s["blind"]) - sum(x["blind"] for x in s["rows"]),
            suggestions=suggestions,
            suggested_kind=suggested_kind,
            taxonomy=TAX,
        )


class Handler(BaseHTTPRequestHandler):
    def send(self, b, mime="application/json", code=200):
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def run(self):
        host = "127.0.0.1:" + str(self.server.server_port)
        if (
            self.headers.get("Host") != host
            or self.headers.get("Origin", "http://" + host) != "http://" + host
        ):
            return self.send(b"{}", code=403)
        p = self.server.pilot
        if self.command == "GET" and self.path == "/":
            return self.send(
                Path(__file__).with_name("index.html").read_bytes(), "text/html"
            )
        if self.path != "/api":
            return self.send(b"{}", code=404)
        try:
            d = {"op": "read"}
            if self.command == "POST":
                d = json.loads(
                    self.rfile.read(
                        min(65536, int(self.headers.get("Content-Length", 0)))
                    )
                )
                if d.get("token") != p.token:
                    return self.send(b"{}", code=403)
            if d["op"] == "export":
                return self.send(
                    (
                        "".join(
                            json.dumps(x, ensure_ascii=False) + "\n"
                            for x in p.s["rows"]
                        )
                    ).encode(),
                    "application/x-ndjson",
                )
            self.send(json.dumps(p.act(d)).encode())
        except (ValueError, KeyError, TypeError) as e:
            self.send(json.dumps(dict(error=str(e))).encode(), code=400)

    do_GET = do_POST = run


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--qa", action="store_true")
    args = ap.parse_args()
    if args.qa:
        rows = [
            dict(
                id=str(i),
                group="skin",
                family=str(i),
                product=str(i),
                text="🌿 Kem thấm nhanh nhưng mùi hơi nồng. Da mình thấy hơi khô.",
            )
            for i in range(4)
        ]
    else:
        b = (ROOT / "data/pilot.json").read_bytes()
        if (
            hashlib.sha256(b).hexdigest()
            != json.loads((DOC / "data-audit/selection.json").read_bytes())["sha256"]
        ):
            raise RuntimeError("Pilot changed")
        rows = json.loads(b)
    addr = ("127.0.0.1", 4197 if args.qa else 4196)
    httpd = HTTPServer(addr, Handler)
    httpd.pilot = Pilot(
        rows,
        ROOT / ("data/qa.json" if args.qa else "data/session.json"),
        args.qa,
        {} if args.qa else load_prelabels(rows, b, ROOT / "data/prelabels-v1.json"),
    )
    httpd.serve_forever()
