"""Generate selection scores on training families. No blind reviews."""

from annotation.g41b_verify import sample
from annotation.g41b import tagged
from evaluation.g41b_features import (
    cohort,
    corrected,
    extended,
    read,
    persist,
    cols,
    context,
    fit,
    external_block,
    predict_fold,
    model_scores,
)
from evaluation.g41b_models import (
    branches,
    stack,
    scores,
    levels,
    extra_features,
    auxiliary,
)
import numpy as np


def generate():
    rows, d, y, known, ai, _ = cohort()
    train = tagged("train")
    val = sample()
    old = known + ai + corrected()
    f = read("features")
    f["texts"] = np.arange(len(rows + old + train) + 60)
    te = np.arange(len(f["texts"]), len(f["texts"]) + len(val))
    data = extended(f, val)
    main = dict(enumerate(rows + known))
    b = model_scores(data, main, te)
    b.update(predict_fold(data, main, te))
    b.update({"new_" + k: v for k, v in fit(data, context(data), main, te).items()})
    base = external_block(b, [r["group"] for r in val])
    ext = {}
    for k, items, dev in [
        ("aug", known + ai, extra_features()["span"]),
        ("corrected", old, auxiliary()),
        ("joint", old + train, read("joint")["x"]),
        ("tiki", train, read("tiki")["x"]),
    ]:
        tr = dict(enumerate(items, len(rows) + (len(old) if k == "tiki" else 0)))
        ext[k] = (dev[: len(rows)], cols(data, tr, te))
    _, _, oof = next(branches(rows))
    return scores(oof["pho"], base["pho"], y, d["mask"], levels(rows), levels(val), ext)


if __name__ == "__main__":
    persist("selection", generate)
