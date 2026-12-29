"""Small synthetic challenge set, kept separate from model selection."""
import argparse
import json
import time
import numpy as np

from beauty_oof.blocks import directory
from beauty_oof.candidate import infer, matrix, folder
from beauty_oof.evaluate import variants

CASES = [
    ("skin","Kem thấm nhanh, thơm nhưng gây kích ứng","absorb.pos scent.pos reaction.neg"),
    ("fragrance","Ban đầu thơm, về sau hắc","scent.pos scent.neg"),
    ("skin","Không gây kích ứng","reaction.pos"),
    ("skin","Gây kích ứng","reaction.neg"),
    ("skin","Chưa biết có kích ứng không",""),
    ("skin","Shop bọc kỹ nhưng vòi bơm bị kẹt","pack.neg"),
    ("makeup","Màu đỏ đất","color.neu"),
    ("makeup","Màu đỏ đất đẹp","color.pos"),
]


def main(mode):
    rng = np.random.default_rng(123)
    z = {k:rng.random((5,57)) for k in ("lex","phr","local","asl")}
    z.update(pair=rng.random((5,57,4)),pair_regions=rng.random((5,57,20)))
    x = next(v for k,v,_ in variants(z,["pair"]) if k=="pair_CDE")
    np.testing.assert_array_equal(x,matrix(z["pair"],z["lex"],z["phr"],z["pair_regions"]))
    rows = [dict(group=g,text=t) for g,t,_ in CASES]
    start = time.perf_counter()
    first = infer(rows,mode)
    elapsed = time.perf_counter()-start
    second = infer(rows,mode)
    if first!=second:
        raise ValueError("Prediction reload mismatch")
    results = []
    for (g,t,gold),items in zip(CASES,first,strict=True):
        for item in items:
            ev = item["evidence"]
            if ev and ev["text"]!=t[ev["start"]:ev["end"]]:
                raise ValueError("Incorrect offsets")
        actual = sorted(v["aspect"]+"."+v["sent"] for v in items)
        expected = sorted(gold.split())
        results.append(dict(group=g,text=t,expected=expected,actual=actual,match=actual==expected))
    report = dict(reload=True,seconds_including_load=elapsed,cases=results)
    (directory()/folder(mode)/"smoke.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
    print(json.dumps(results,ensure_ascii=False))


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode",choices=["pair","control"],default="control")
    main(parser.parse_args().mode)
