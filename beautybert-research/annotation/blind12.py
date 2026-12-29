"""Frozen 12-review intra-rater check. No earlier tags or hints in client state."""

import argparse
import random
from http.server import HTTPServer
from pathlib import Path

from annotation.round2_data import DIR, load, save, sha
from annotation.server import ROOT, Handler, Pilot, checked
from evaluation.lora_probe import dataset
from evaluation.round2_audit import reliability
from evaluation.round2_replay import validate

DOC = ROOT.parent / "docs/beautybert/Gate3S"
PRIVATE = ROOT / "data/blind12"
FIELDS = ("id", "group", "product", "family", "index", "text")


def choose(rows, excluded):
    rng = random.Random(42)
    selected = []
    for g in ("skin", "makeup", "hair"):
        options = sorted(
            (r for r in rows if r["group"] == g and r["id"] not in excluded),
            key=lambda r: r["id"],
        )
        selected.extend(rng.sample(options, 4))
    rng.shuffle(selected)
    return [{k: r[k] for k in FIELDS} for r in selected]


def prepare():
    valid = dataset() + validate()
    old = {
        r["id"]
        for p in [ROOT / "data/session.json", DIR / "session.json"]
        for r in load(p)["rows"]
        if r["blind"]
    }
    if len(valid) != 359 or len(old) != 15:
        raise ValueError("Cohort drift")
    batch = choose(valid, old)
    PRIVATE.mkdir(exist_ok=True)
    path = PRIVATE / "batch.json"
    if path.exists():
        if load(path) != batch:
            raise ValueError("Queue drift")
    else:
        save(path, batch)
    record = dict(
        eligible=len(valid) - len(old),
        excluded=len(old),
        seed=42,
        n=len(batch),
        batch=sha(path),
    )
    if (DOC / "sample.json").exists():
        if load(DOC / "sample.json") != record:
            raise ValueError("Manifest")
    else:
        save(DOC / "sample.json", record)
    return batch, {r["id"]: r for r in valid}


def report(batch, ref, state):
    if (
        state["session"] != 6
        or state["blind"] != [r["id"] for r in batch]
        or len(state["rows"]) > len(batch)
    ):
        raise ValueError("Queue")
    usable = []
    for row, expected in zip(state["rows"], batch):
        if (
            not row["blind"]
            or row["source"] != "blind"
            or row["suggestions"]
            or row.get("suggested_kind")
            or any(row[k] != v for k, v in expected.items())
        ):
            raise ValueError("Not blind")
        if bool(checked(row, row["tags"])) != (row["kind"] == "product"):
            raise ValueError("Tags")
        if row["kind"] not in ("skip", "hard"):
            usable.append(row)
    n = len(state["rows"])
    end = n == len(batch) or state["used"][5] >= 900
    data = dict(
        status="DONE" if end else "WAITING_USER",
        saved=n,
        usable=len(usable),
        seconds=round(sum(state["used"]), 2),
    )
    if end:
        data.update(reliability([ref[r["id"]] for r in usable] + usable))
        data["repeat_check"] = (
            len(usable) == len(batch)
            and (data["aspect_f1"] or 0) >= 0.80
            and (data["sent_agreement"] or 0) >= 0.8
        )
    return data


class Blind(Pilot):
    def __init__(self, batch, ref, path, qa=False):
        super().__init__(batch, path, qa)
        self.ref = ref
        if not self.path.exists():
            self.s.update(session=6, blind=[r["id"] for r in batch])
            self.save()
        self.publish()

    def publish(self):
        info = report(self.rows, self.ref, self.s)
        if not self.qa:
            save(DOC / "blind.json", info)

    def act(self, d):
        if d["op"] == "next":
            raise ValueError("Chỉ có một lượt mù.")
        data = super().act(d)
        if d["op"] in ["record", "pause", "undo"] or self.s["used"][5] >= 900:
            self.publish()
        return data


class BlindHandler(Handler):
    def do_GET(self):
        if (
            self.path == "/"
            and self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"
        ):
            template = Path(__file__).with_name("index.html").read_text(encoding="utf8")
            marker = "setInterval(clock,500)"
            if template.count(marker) != 1:
                raise RuntimeError("Template")
            extra = Path(__file__).with_suffix(".js").read_text(encoding="utf8")
            html = template.replace(marker, extra + "\n" + marker).replace(
                "beautybert-local.jsonl", "blind12.jsonl"
            )
            return self.send(html.encode(), "text/html")
        return super().do_GET()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--qa", action="store_true")
    args = parser.parse_args()
    PRIVATE.mkdir(exist_ok=True)
    if args.qa:
        batch = [dict(id="qa", group="skin", text="🌿 Chất gel trong, thấm nhanh.")]
        ref = {
            "qa": dict(
                **batch[0], blind=False, tags=[dict(aspect="absorb", sent="pos")]
            )
        }
    else:
        batch, ref = prepare()
    server = HTTPServer(("127.0.0.1", 4202 if args.qa else 4201), BlindHandler)
    server.pilot = Blind(
        batch, ref, PRIVATE / ("qa.json" if args.qa else "session.json"), args.qa
    )
    server.serve_forever()
