"""Replay Gate 3R in a private cache without replacing the automatic run."""

import json

import numpy as np

from annotation.round2_batch import verify_batch
from annotation.round2_data import DIR, DOC, load, sha
from evaluation.check_p10 import audit
from evaluation.g3 import LOCAL, inputs, splits
from evaluation.round2_eval import METHODS, approved, assess, extended, model_scores

CACHE = LOCAL.parent / "round2_replay"


def validate():
    if audit() != load(DOC.parent / "P10/audit.json"):
        raise ValueError("P10 drift")
    if load(DOC / "STATE.json")["next"] != "STOP":
        raise ValueError("Incomplete run")
    valid, stats = approved(load(DIR / "session.json"), *verify_batch())
    if dict(stats, session_sha256=sha(DIR / "session.json")) != load(
        DOC / "quality.json"
    ):
        raise ValueError("Session drift")
    if len(valid) != 60:
        raise ValueError("Expected 60 reviewed rows")
    for k, h in load(DOC / "split.json")["sha256"].items():
        if sha(DIR / f"{k}.json") != h:
            raise ValueError("Split drift")
    for line in (DOC / "ledger.jsonl").read_text(encoding="utf8").splitlines():
        for name, h in json.loads(line)["files"].items():
            if sha(DOC / name) != h:
                raise ValueError(name)
    return valid


def replay():
    valid = validate()
    rows, d, y = inputs()
    if {r["product"] for r in rows} & {r["product"] for r in valid}:
        raise ValueError("Overlap")
    CACHE.mkdir(exist_ok=True)
    batch = sha(DIR / "session.json")
    feats = None
    old = {}
    new = {}
    for name, tr, te in splits(rows):
        path = CACHE / f"{name}.npz"
        if not path.exists():
            if feats is None:
                feats = extended(d, valid)
            train = {i: rows[i] for i in tr}
            train.update({len(rows) + i: r for i, r in enumerate(valid)})
            scores = model_scores(feats, train, te)
            with path.with_suffix(".tmp").open("wb") as fp:
                np.savez(
                    fp, tr=tr, te=te, session=batch, **{m: scores[m] for m in METHODS}
                )
            path.with_suffix(".tmp").replace(path)
            print(name, flush=True)
        for source, target in [(LOCAL / f"context_{name}.npz", old), (path, new)]:
            with np.load(source) as f:
                if target is new and f["session"].item() != batch:
                    raise ValueError("Cache drift")
                np.testing.assert_array_equal(f["tr"], tr)
                np.testing.assert_array_equal(f["te"], te)
                target[name] = {m: f[m] for m in METHODS}
    reference = load(DOC / "results.json")
    before, old_pred, old_t = assess(rows, d, y, old)
    after, pred, t = assess(rows, d, y, new)
    if (
        before != reference["before"]
        or after != reference["after"]
        or t != reference["thresholds"]
    ):
        raise ValueError("Metric drift")
    with np.load(DIR / "after.npz") as saved, np.load(LOCAL / "P13.npz") as baseline:
        for m in METHODS:
            np.testing.assert_array_equal(saved[m], pred[m])
            np.testing.assert_array_equal(baseline[m], old_pred[m])
    print("Replay matches all 7 methods before and after.")
    return rows, d, y, valid, old_pred, pred, old_t, new


if __name__ == "__main__":
    replay()
