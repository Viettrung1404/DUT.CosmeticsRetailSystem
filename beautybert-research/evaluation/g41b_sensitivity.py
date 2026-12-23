"""Independent six-metric check and diagnostics. Does not change the locked criterion."""

from collections import Counter
from pathlib import Path
import numpy as np
from annotation.g41b import DOC, EXP, DATA, tagged, batch, load, locked, sha
from annotation.g41b_return import rows as future, tags
from evaluation.g41b_models import CLASSES, truth
from evaluation.g41b_final import propose
from evaluation.g41b_freeze import proposed
from evaluation.g41_audit import LIMITS4
from evaluation.g3 import inputs


def f1(y, p):
    return 2 * np.sum(y & p) / max(1, int(y.sum() + p.sum()))


def independent(rows, y, p, s):
    groups = np.asarray([r["group"] for r in rows])
    y = y.astype(bool).reshape(-1, 14, 3)
    p = p.astype(bool).reshape(y.shape)
    a = y.any(2)
    b = p.any(2)
    keep = a.any(0)
    conditional = np.eye(3, dtype=bool)[s.reshape(y.shape).argmax(2)]
    af = np.array([f1(a[:, j], b[:, j]) for j in range(14)])
    metrics = dict(
        pair=f1(y, p),
        aspect=np.mean(af[keep]),
        sentiment=np.mean([f1(y[a][:, j], conditional[a][:, j]) for j in range(3)]),
        negative=f1(y[:, :, 1], p[:, :, 1]),
        neutral=f1(y[:, :, 2], p[:, :, 2]),
        minimum=min(f1(y[groups == g], p[groups == g]) for g in set(groups)),
    )
    return metrics, dict(
        supported=int(keep.sum()),
        union=int((keep | b.any(0)).sum()),
        union_f1=float(af[keep | b.any(0)].mean()),
    )


def check():
    out = dict(script=sha(Path(__file__)), results={})
    dev, _, yd = inputs()
    for prefix in ("", "return_"):
        ext = bool(prefix)
        name = "Lazada" if ext else "Tiki"
        chosen = load(DOC / (prefix + "frozen.json"))["primary"]
        rec = load(DOC / ("return_dev.json" if ext else "comparison.json"))
        for key in ("42", "137"):
            p, s = (propose if ext else proposed)(dev, key)[:2]
            metrics, _ = independent(dev, yd, p[chosen], s[chosen])
            for k, v in metrics.items():
                np.testing.assert_allclose(v, rec[key]["metrics"][chosen][k])
        whole = tags() if ext else tagged("blind")
        ix = [i for i, r in enumerate(whole) if r["kind"] != "hard"]
        items = [whole[i] for i in ix]
        y = np.array([[c in set(truth(r)) for c in CLASSES] for r in items], bool)
        file = load(DOC / (prefix + "holdout.json"))
        m = file["metrics"][chosen]
        with np.load(EXP / (prefix + "predictions.npz")) as z:
            p = z[chosen][ix]
            s = z["score_" + chosen][ix]
            excluded_predictions = int(z[chosen].sum() - p.sum())
        metrics, extra = independent(items, y, p, s)
        for k, v in metrics.items():
            np.testing.assert_allclose(v, m[k])
        fam = np.array([r["family"] for r in items])
        loo = []
        for a in sorted(set(fam)):
            f = fam != a
            v, _ = independent([r for r in items if r["family"] != a], y[f], p[f], s[f])
            loo.append(v)
        low = {k: float(min(r[k] for r in loo)) for k in metrics}
        high = {k: float(max(r[k] for r in loo)) for k in metrics}
        stats = dict(
            extra,
            valid=len(items),
            groups=dict(Counter(r["group"] for r in items)),
            excluded=len(whole) - len(ix),
            excluded_predictions=excluded_predictions,
            primary=chosen,
            pair_ci=m["interval"],
            all_pass=all(metrics[k] >= t for k, t in LIMITS4.items()),
            loo=dict(
                lines=len(loo),
                minimum=low,
                maximum=high,
                all_pass=sum(
                    int(all(r[k] >= t for k, t in LIMITS4.items())) for r in loo
                ),
                pair_pass=sum(int(r["pair"] >= LIMITS4["pair"]) for r in loo),
            ),
            support_families=[len(set(fam[y[:, c::3].any(1)])) for c in range(3)],
            delta_prior=file["metrics"]["precision"]["delta"],
            delta_lex=file["metrics"]["lex_stack_apart"]["delta"],
        )
        out["results"][name] = stats
    locked(DOC / "sensitivity.json", out)
    return out


if __name__ == "__main__":
    print(check())
