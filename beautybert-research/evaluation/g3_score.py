"""Nested product-CV scorecard. Select the two pipelines before outer scoring."""

import json
import sys

import numpy as np
from sklearn.metrics import f1_score

from evaluation.g3 import LOCAL, OUT, D, diagnose, folds, inputs, progress, save, slices
from evaluation.p10 import bootstrap, counts, measures, score, tune
from evaluation.polarity import conditional, sets

LIMITS = {
    "pair": 0.75,
    "aspect": 0.78,
    "sentiment": 0.65,
    "negative": 0.60,
    "neutral": 0.50,
    "minimum": 0.68,
}


def polarity_thresholds(y, s):
    return np.array([tune(y[:, j::3], s[:, j::3])[1] for j in range(3)])


def choose(y, raw, mask):
    """Only inner validation rows are accepted here."""
    table = {}
    truth = y.reshape(-1, 3)
    valid = truth.any(1)
    for name, s in raw.items():
        s = np.where(mask, s, 0)
        cond = conditional(s).reshape(-1, 3)
        cm = float(
            f1_score(truth[valid], cond[valid], average="macro", zero_division=0)
        )
        for suffix, threshold in [
            ("", np.repeat(tune(y, s)[1], 3)),
            ("_per", polarity_thresholds(y, s)),
        ]:
            p = s >= np.tile(threshold, 14)
            pair = measures(y, p)["f1"]
            macro = float(
                np.mean([measures(y[:, j::3], p[:, j::3])["f1"] for j in range(3)])
            )
            table[name + suffix] = dict(
                source=name,
                t=threshold.tolist(),
                pair=pair,
                macro_pair=macro,
                conditional=cm,
                objective=0.5 * pair + 0.25 * (macro + cm),
            )
    for label, lex in [("pho_selected", False), ("lex_selected", True)]:
        candidates = [
            k for k, v in table.items() if v["source"].startswith("lex") == lex
        ]
        best = max(candidates, key=lambda k: table[k]["objective"])
        table[label] = dict(**table[best], chosen=best)
    return table


def combine_scores(stage, name, tr, te):
    scores = {}
    for part in ["context", "neural"] if stage == "P13" else ["context"]:
        with np.load(LOCAL / f"{part}_{name}.npz") as data:
            if not np.array_equal(data["te"], te) or not np.array_equal(data["tr"], tr):
                raise ValueError("Fold drift")
            for k in data.files:
                if k in ("tr", "te"):
                    continue
                s = data[k]
                if s.shape != (len(te), 42) or not np.isfinite(s).all():
                    raise ValueError(k)
                if stage == "P12" and k not in [
                    "lex",
                    "base",
                    "separate",
                    "sample",
                    "effective",
                    "focal",
                    "context",
                    "hard",
                    "span",
                    "lex_context",
                    "lex_hard",
                ]:
                    continue
                scores[k] = s
    if stage == "P13":
        scores["joint_mean"] = (scores["lora_joint"] + scores["multi_joint"]) / 2
    return scores


def outer_predictions(stage, rows, data, y):
    mask = data["mask"]
    logits = {}
    pred = {}
    choices = []
    for i, (tr, te) in enumerate(folds(rows)):
        inner = {}
        seen = np.zeros(len(tr), int)
        for j, (a, b) in enumerate(folds([rows[k] for k in tr])):
            seen[b] += 1
            raw = combine_scores(stage, f"{i}_{j}", tr[a], tr[b])
            for k, s in raw.items():
                inner.setdefault(k, np.zeros_like(y[tr], float))[b] = s
        if not np.all(seen == 1):
            raise ValueError("Incomplete OOF")
        table = choose(y[tr], inner, mask[tr])
        choices.append(table)
        test = combine_scores(stage, f"{i}_outer", tr, te)
        for k, v in table.items():
            s = test[v["source"]]
            pred.setdefault(k, np.zeros_like(y, bool))[te] = (
                s >= np.tile(v["t"], 14)
            ) & mask[te]
            logits.setdefault(k, np.zeros_like(y, float))[te] = s
    return pred, logits, choices


def metrics(rows, y, p, logits, ix):
    res = measures(y, p)
    res.update(score(sets(y), sets(p), sets(conditional(logits))))
    res["polarities"] = [measures(y[:, j::3], p[:, j::3]) for j in range(3)]
    res["negative"] = res["polarities"][1]["f1"]
    res["neutral"] = res["polarities"][2]["f1"]
    res["groups"] = {
        k: measures(y[ix[k]], p[ix[k]])["f1"] for k in ["skin", "makeup", "hair"]
    }
    res["minimum"] = min(res["groups"].values())
    return res


def decide(summary, control, ci):
    checks = {
        k: dict(value=summary[k], target=t, met=bool(summary[k] >= t))
        for k, t in LIMITS.items()
    }
    gain = summary["pair"] - control["pair"]
    return dict(
        A="GO" if all(c["met"] for c in checks.values()) else "INCONCLUSIVE",
        checks=checks,
        B="GO" if gain >= 0.03 - 1e-12 and ci[0] > 0 else "INCONCLUSIVE",
        gain=gain,
        delta95=ci,
    )


def run(stage):
    rows, data, y = inputs()
    pred, raw, choices = outer_predictions(stage, rows, data, y)
    ix = slices(rows, data)
    summary = {name: metrics(rows, y, p, raw[name], ix) for name, p in pred.items()}
    p10 = np.load(OUT / "polarity.npz")
    lex = json.loads((D.parent / "P10/lexical.json").read_bytes())
    if (
        not np.array_equal(pred["base"], p10["word6Joint"])
        or abs(summary["lex"]["pair"] - lex["pair"]) > 1e-10
    ):
        raise ValueError(
            (
                "P10 replay mismatch",
                int((pred["base"] != p10["word6Joint"]).sum()),
                summary["lex"]["pair"],
            )
        )
    results = dict(metrics=summary, selection=choices)
    for k in ["lex", "base", "base_per", "lex_selected", "pho_selected"]:
        print(k, *(round(summary[k][v], 4) for v in LIMITS))
    np.savez(LOCAL / (stage + ".npz"), **pred)
    if stage == "P13":
        logs = json.loads((LOCAL / "neural.json").read_bytes())
        if len(logs) != 12 or not all(v["lora"]["adapter_grad"] for v in logs.values()):
            raise ValueError("Adapter fits")
        results["training"] = logs
        p = pred["pho_selected"]
        control = max(
            [k for k in pred if k.startswith("lex")], key=lambda k: summary[k]["pair"]
        )
        comparisons = {
            k: bootstrap(rows, {"counts": counts(y, p)}, {"counts": counts(y, q)})
            for k, q in {
                "P10": p10["selected"],
                "word6Joint": p10["word6Joint"],
                **{k: v for k, v in pred.items() if k.startswith("lex")},
            }.items()
        }
        results.update(
            comparisons=comparisons,
            control=control,
            errors=diagnose(y, p),
            slices={
                k: dict(
                    n=int(m.sum()),
                    **{
                        a: measures(y[m], pred[a][m])
                        for a in sorted(
                            {"pho_selected", "lex_selected", "base", control}
                        )
                    },
                )
                for k, m in ix.items()
            },
            folds=[measures(y[te], p[te]) for _, te in folds(rows)],
        )
        decision = decide(
            summary["pho_selected"], summary[control], comparisons[control]
        )
        print(control, decision)
        save(D / "decision.json", dict(control=control, **decision))
    save(D / (stage + ".json"), results)
    if stage == "P12":
        progress(
            "P12",
            "DONE",
            "Đã so sánh phân cực, ngữ cảnh và cân bằng lớp trên cùng fold.",
            ["P12.json"],
        )
        progress(
            "P13",
            "IN_PROGRESS",
            "Đánh giá có đối chứng theo sản phẩm, bao gồm đa nhiệm và LoRA.",
        )
    else:
        progress(
            "P13",
            "DONE",
            "Đã chấm các đối chứng khả dụng. E03 bị chặn quyền truy cập.",
            ["P13.json"],
        )
        progress(
            "Gate3",
            "IN_PROGRESS",
            "Đối chiếu ngưỡng và khoảng bất định.",
            ["decision.json"],
        )


if __name__ == "__main__":
    stage = sys.argv[1]
    if stage not in ["P12", "P13"] or progress() != stage:
        raise ValueError("Stage order")
    run(stage)
