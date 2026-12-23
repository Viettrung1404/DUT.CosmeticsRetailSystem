"""Final development protocol. Do not read the new annotations before freezing."""

from pathlib import Path
import numpy as np
from annotation.g41 import DOC, DATA, EXP, load, sha, locked, batch
from evaluation.g3 import inputs, CLASSES
from evaluation.g41_eval import (
    read_result,
    save_result,
    summarize,
    report,
    evaluate_unused,
    eligible,
)
from evaluation.g41_refine import levels


def adjust(score, level):
    x = score.copy().reshape(-1, 14, 3)
    for j, (a, _) in enumerate(CLASSES[::3]):
        l = level[:, j]
        q = x[:, j, 2]
        stance = x[:, j, :2].max(1)
        # Scores are not probabilities. Require higher confidence without local evidence.
        required = np.where(l >= 2, 0.15, 0.45)
        required = np.where(stance > 0.70, np.maximum(required, 0.50), required)
        if a == "price":
            required = np.where((l >= 2) & (stance < 0.7), 0.025, required)
        if a == "feel":
            required = np.where(l == 3, 0, np.where(l == 2, 0.38, required))
        if a == "scent":
            required = np.where((l >= 2) & (stance < 0.5), 0.075, required)
        # Preserve ordering within accepted and rejected sets.
        q[:] = np.clip(0.25 + q - required, 0, 1)
    return x.reshape(score.shape)


def choose(table):
    def rank(k):
        m = [table[seed]["metrics"][k] for seed in ("42", "137")]
        return (
            min(sum(r["checks"].values()) for r in m),
            min(r["neutral"] for r in m),
            min(r["pair"] for r in m),
        )

    return (
        "precision"
        if rank("precision")[0] == 6
        else max(("refine", "precision"), key=rank)
    )


def main():
    rows, d, y = inputs()
    third = load(DOC / "third.json")
    table = dict(
        script=sha(Path(__file__)),
        plan=sha(DOC / "PRECISION.md"),
        previous=sha(DOC / "third.json"),
        hashes={},
    )
    for key in ("42", "137", "_external"):
        if sha(EXP / ("third" + key + ".npz")) != third["hashes"][key]:
            raise ValueError(key)
        p, s = read_result("third" + key)
        ext = key == "_external"
        items = batch("challenge") + batch("blind") if ext else rows
        allowed = eligible([r["group"] for r in items])
        s["precision"] = adjust(s["special"], levels(items))
        s["higher"] = s["special"]
        for name, t in [("precision", 0.25), ("higher", 0.45)]:
            p[name] = allowed & (s[name] >= np.tile([0.38, 0.33, t], 14))
        table["hashes"][key] = save_result("fourth" + key, p, s)
        block = (
            evaluate_unused("fourth_external", "precision")
            if ext
            else summarize(rows, y, p, s, "precision")
        )
        table["challenge" if ext else key] = block
        print(key)
        report(
            dict(
                block,
                metrics={
                    k: block["metrics"][k] for k in ("refine", "higher", "precision")
                },
            )
        )
    locked(DOC / "fourth.json", table)
    selected = choose(table)
    if not (DOC / "frozen.json").exists() and any(
        (DATA / x).exists() for x in ("blind.txt", "blind_tags.json")
    ):
        raise ValueError("Already labelled")
    locked(
        DOC / "frozen.json",
        dict(
            primary=selected,
            protocol=sha(DOC / "PRECISION.md"),
            scores=sha(DOC / "fourth.json"),
            batch=sha(DATA / "blind.json"),
            predictions=sha(EXP / "fourth_external.npz"),
        ),
    )
    print(selected)


if __name__ == "__main__":
    main()
