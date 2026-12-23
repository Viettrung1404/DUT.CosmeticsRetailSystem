"""Separate unscored model selection set, never used for fitting."""

import random, re, sys
from collections import Counter
from pathlib import Path
from annotation.g41b import (
    batch,
    DATA,
    DOC,
    rank,
    parse_tags,
    checked,
    sha,
    locked,
    load,
)


def sample():
    rows = batch("other")
    blind = batch("blind")
    result = []
    rng = random.Random(412)
    for g in ("skin", "makeup"):
        pool = [r for r in rows if r["group"] == g]
        rng.shuffle(pool)
        result += pool[:20] + sorted(pool[20:], key=rank, reverse=True)[:20]
    if {r["family"] for r in result} & {r["family"] for r in blind}:
        raise ValueError("overlap")
    path = DATA / "verify.json"
    locked(path, result)
    locked(
        DOC / "verification_batch.json",
        dict(
            sha=sha(path),
            code=sha(Path(__file__)),
            plan=sha(DOC / "VERIFY.md"),
            rows=len(result),
        ),
    )
    return result


def labeled():
    rows = sample()
    path = DATA / "verify.txt"
    out = []
    for i, line in enumerate(path.read_text(encoding="utf8").splitlines()):
        k, s = line.split(" ", 1)
        if int(k) != i:
            raise ValueError(i)
        try:
            a = parse_tags(rows[i]["text"], s)
            checked(rows[i], a["tags"])
        except Exception as err:
            raise ValueError(f"{i}: {err}") from err
        out.append(dict(**rows[i], **a, source="codex_contextual_tiki_validation"))
    if len(out) != 80:
        raise ValueError("incomplete")
    dest = DATA / "verify_tags.json"
    locked(dest, out)
    locked(
        DOC / "verify.json",
        dict(
            tags=sha(dest),
            spec=sha(path),
            kinds=dict(Counter(r["kind"] for r in out)),
            support=dict(
                Counter(
                    c
                    for r in out
                    for a, c in {(t["aspect"], t["sent"]) for t in r["tags"]}
                )
            ),
        ),
    )
    return out


if __name__ == "__main__":
    if len(sys.argv) > 1:
        for i, r in enumerate(sample()):
            print(i, re.sub(r"\s+", " ", r["text"]))
    else:
        print(len(labeled()))
