"""Re-fit with the larger Tiki extension. Only score the new Lazada cohort after selection."""

import numpy as np
from annotation.g41b_return import rows as external
from annotation.g41b_verify import labeled
from annotation.g41b import tagged, DOC, sha, locked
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


def main():
    rows, d, y, known, ai, _ = cohort()
    target = external()
    train = tagged("train")
    addition = labeled()
    old = known + ai + corrected()
    if {r["family"] for r in rows + old + train + addition} & {
        r["family"] for r in target
    }:
        raise ValueError("leakage")
    locked(
        DOC / "return_inputs.json",
        dict(
            split=sha(DOC / "return_split.json"),
            tiki=sha(DOC / "train.json"),
            selection=sha(DOC / "verify.json"),
            n=len(train + addition),
        ),
    )
    persist("re_features", lambda: extended(d, old + train + addition + target))
    f = read("re_features")
    n = len(rows)
    start = n + len(old + train + addition)
    te = np.arange(start, start + len(target))

    def base():
        tr = dict(enumerate(rows + known))
        b = model_scores(f, tr, te)
        b.update(predict_fold(f, tr, te))
        b.update({"new_" + k: v for k, v in fit(f, context(f), tr, te).items()})
        return external_block(b, [r["group"] for r in target])

    persist("re_base", base)
    for name, items in [
        ("large", old + train + addition),
        ("joint", old + train),
        ("aug", known + ai),
        ("corrected", old),
    ]:
        ids = dict(enumerate(items, n))
        ix = np.r_[np.arange(n), te] if name == "large" else te
        persist("re_" + name, lambda: dict(x=cols(f, ids, ix)))
    z = read("re_large")["x"]
    lev = levels(rows)
    for key, folds, oof in branches(rows):

        def dev():
            out = read("dev" + key)
            large = np.zeros_like(out["joint"])
            for tr, ts, x, w in folds:
                large[ts] = scores(
                    x,
                    w,
                    y[tr],
                    d["mask"][tr],
                    lev[tr],
                    lev[ts],
                    dict(large=(z[tr], z[ts])),
                )["large"]
            return dict(**out, large=large)

        persist("re_dev" + key, dev)
        if key == "42":

            def ext():
                base = read("re_base")
                a = dict(
                    aug=extra_features()["span"][:n],
                    corrected=auxiliary()[:n],
                    joint=read("joint")["x"][:n],
                )
                ext = {k: (v, read("re_" + k)["x"]) for k, v in a.items()}
                ext["large"] = (z[:n], z[n:])
                out = scores(
                    oof["pho"], base["pho"], y, d["mask"], lev, levels(target), ext
                )
                for k in ["lex", "pho"]:
                    out[k + "_stack"] = stack(oof[k], y, d["mask"], base[k])["stack"]
                out["sep"] = base["lex_sep"]
                return out

            persist("re_ext", ext)


if __name__ == "__main__":
    main()
