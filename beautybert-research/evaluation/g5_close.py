"""Gate 5 independent checks, uncertainty and product-level decisions."""

import json
from datetime import datetime

import numpy as np

from annotation.g5 import (
    DATA,
    DIR,
    DOC,
    EXP,
    frozen,
    labels,
    load,
    locked,
    nonoverlap,
    sha,
    subset,
    training,
)
from evaluation.g5_stack import PRIMARY, data, report, summarize
from evaluation.g41_audit import LIMITS4, audit_sets, digest
from evaluation.g41b_sensitivity import independent
from evaluation.pilot import CLASSES, bins, truth


def decision(dev, external):
    everything = {**dev, **external}
    failed = {}
    for key, b in everything.items():
        m = b["metrics"][PRIMARY]
        gaps = [k for k, t in LIMITS4.items() if m[k] < t]
        if not all(b["pairs"]):
            gaps.append("missing_class")
        if gaps:
            failed[key] = gaps
    low = [
        k
        for k, b in external.items()
        if b["metrics"][PRIMARY]["interval"][1] < LIMITS4["pair"]
    ]
    insufficient = len(low) == 2 or any(external[k]["families"] >= 15 for k in low)
    gain = all(b["metrics"]["full_language"]["delta"][0] > 0 for b in external.values())
    return {
        "status": "DONE",
        "primary": PRIMARY,
        "failed": failed,
        "below_upper": low,
        "decision": "GO"
        if not failed
        else ("NO_GO" if insufficient else "INCONCLUSIVE"),
        "advantage": "GO" if gain else "INCONCLUSIVE",
        "deployed": False,
        "paid": False,
        "user_minutes": 0,
    }


def score(rows, p, s, reference=None):
    y = bins([truth(r) for r in rows], CLASSES)
    b = summarize(rows, y, p, s, PRIMARY)
    if reference is not None and b != reference:
        raise ValueError("changed metrics")
    audit = audit_sets(rows, p, s, b, PRIMARY)
    for k in p:
        m, info = independent(rows, y, p[k], s[k])
        for field, val in m.items():
            np.testing.assert_allclose(b["metrics"][k][field], val)
        if k == PRIMARY:
            audit.update(info)
    fam = np.array([r["family"] for r in rows])
    audit["class_families"] = [
        len(set(fam[y[:, j::3].astype(bool).any(1)])) for j in range(3)
    ]
    loo = []
    for f in sorted(set(fam)):
        ix = fam != f
        v, _ = independent(
            [r for r in rows if r["family"] != f], y[ix], p[PRIMARY][ix], s[PRIMARY][ix]
        )
        loo.append(v)
    audit["loo"] = {
        "low": min(m["pair"] for m in loo),
        "high": max(m["pair"] for m in loo),
        "pair_pass": sum(int(m["pair"] >= 0.8) for m in loo),
        "all_pass": sum(int(all(m[k] >= t for k, t in LIMITS4.items())) for m in loo),
    }
    return b, audit


def alignment(target):
    import torch

    from evaluation.evidence import targets
    from evaluation.g5_base import read
    from evaluation.g5_train import SEEDS, BeautyHead, tensors

    d = read("features")
    dev, _, _, extra = training()
    n = len(dev + extra)
    x, v, *_ = tensors(d, dev + extra, dev + extra + target)
    x = x[n:]
    v = v[n:]
    ids = d["spans"][:, 0] >= n
    spans = d["spans"][ids].copy()
    spans[:, 0] -= n
    gold = targets(spans, dict(enumerate(target))).reshape(-1, 14, 3).max(2)
    g = np.zeros((len(target), v.size(1), 14))
    g[v.cpu().numpy()] = gold
    weights = []
    raw = []
    with torch.no_grad():
        for seed in SEEDS:
            path = EXP / ("head_" + str(seed) + ".pt")
            digest(path, load(DOC / "training.json")["checkpoints"][str(seed)])
            ck = torch.load(path, map_location=x.device, weights_only=True)
            net = BeautyHead(x.shape[-1]).to(x.device)
            net.load_state_dict(ck["model"])
            pred, _, _, w = net.eval()(x - ck["center"], v, "evidence")
            weights.append(w.cpu().numpy())
            raw.append(pred.sigmoid().cpu().numpy())
    np.testing.assert_allclose(
        np.mean(raw, axis=0), data("external")[1]["direct"], atol=1e-5
    )
    valid = g.max(1) > 0
    size = v.cpu().numpy().sum(1)[:, None]
    out = {}
    cut = len(subset("p17"))
    for name, sl in [("p17", slice(None, cut)), ("p20", slice(cut, None))]:
        a = valid[sl]

        def hit(w, sl=sl, a=a):
            return float(
                np.take_along_axis(g[sl], w[sl].argmax(1)[:, None, :], axis=1)[:, 0, :][
                    a
                ].mean()
            )

        out[name] = {
            "support": int(a.sum()),
            "hits": hit(np.mean(weights, axis=0)),
            "by_seed": [hit(w) for w in weights],
            "uniform": float((g.sum(1) / size)[sl][a].mean()),
            "eligible": sum(len({t["aspect"] for t in r["tags"]}) for r in target[sl]),
        }
    return out


def process():
    f = frozen()
    digest(DOC / "dev.json", f["dev"])
    d = load(DOC / "dev.json")
    digest(DOC / "training.json", d["training"])
    digest(
        DOC / "network.json", load(DOC / "training.json")["folds"]["external"]["config"]
    )
    digest(DIR / "reserve.json", load(DOC / "split.json")["reserve"])
    dev, _, _, extra = training()
    blocks = {}
    audits = {}
    for key in ("42", "137"):
        digest(EXP / ("cv" + key + ".npz"), d["hashes"][key])
        blocks[key], audits[key] = score(dev, *data("cv" + key), d[key])
    targets = {k: labels(k) for k in ("p17", "p20")}
    p, s = data("external")
    ext = {}
    offset = 0
    for name, rows in targets.items():
        nonoverlap(dev + extra, rows)
        keep = DATA / (name + "_keep.json")
        digest(keep, load(DOC / "split.json")["subsets"][name]["keep"])
        for clean in (False, True):
            if clean and all(load(keep)):
                continue
            label = name + ("_unique" if clean else "")
            ids = [
                i
                for i, (r, ok) in enumerate(zip(rows, load(keep), strict=True))
                if r["kind"] != "hard" and (ok or not clean)
            ]
            ix = np.array(ids) + offset
            b, audits[label] = score(
                [rows[i] for i in ids],
                {k: v[ix] for k, v in p.items()},
                {k: v[ix] for k, v in s.items()},
            )
            locked(DOC / (label + ".json"), b)
            if not clean:
                ext[name] = b
                report(b)
        offset += len(rows)
    if offset != len(p[PRIMARY]):
        raise ValueError("index")
    locked(DOC / "audit.json", audits)
    locked(DOC / "alignment.json", alignment(targets["p17"] + targets["p20"]))
    gate = decision(blocks, ext)
    locked(DOC / "gate.json", gate)
    print(gate)
    return gate


def update(gate):
    phases = {
        "SPLIT": ["PLAN.md", "split.json"],
        "P18": ["network.json", "training.json"],
        "P19": ["dev.json", "frozen.json"],
        "P17": ["p17_source.json", "p17_labels.json", "p17.json", "p17_unique.json"],
        "P20": ["p20_source.json", "p20_labels.json", "p20.json"],
        "Gate5": ["audit.json", "alignment.json", "gate.json"],
    }
    path = DOC / "ledger.jsonl"
    entries = (
        [json.loads(line) for line in path.read_text(encoding="utf8").splitlines()]
        if path.exists()
        else []
    )
    if [e["id"] for e in entries] != list(phases)[: len(entries)]:
        raise ValueError("history")
    steps = {}
    for i, (k, files) in enumerate(phases.items()):
        entry = {
            "id": k,
            "status": "DONE",
            "decision": gate["decision"] if k == "Gate5" else None,
            "files": {f: sha(DOC / f) for f in files},
        }
        if i < len(entries):
            if any(entries[i][a] != b for a, b in entry.items()):
                raise ValueError(k)
            entry = entries[i]
        else:
            entry["time"] = (
                datetime.fromtimestamp((DOC / files[-1]).stat().st_mtime)
                .astimezone()
                .isoformat()
            )
            with path.open("a", encoding="utf8") as fp:
                fp.write(json.dumps(entry) + "\n")
        steps[k] = entry
    locked(
        DOC / "STATE.json",
        dict(**gate, steps=steps, updated=entry["time"], next="REVIEW"),
    )


if __name__ == "__main__":
    update(process())
