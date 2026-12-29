"""Select once on dev, then lock the return-to-source predictions."""

from pathlib import Path
import unicodedata, re
import numpy as np
from annotation.g41b import DOC, DATA, EXP, load, sha, locked
from annotation.g41b_return import rows as future
from evaluation.g41b_models import (
    adjust,
    levels,
    read,
    predict,
    summarize,
    report,
    eligible,
    restrict,
    read_result,
    CLASSES,
)
from evaluation.g41b_language import guard
from evaluation.g3 import inputs


def fold_accents(t):
    return "".join(
        c
        for c in unicodedata.normalize(
            "NFD", t.lower().replace("đ", "d").replace("Đ", "D")
        )
        if not unicodedata.combining(c)
    )


PHRASES = {
    (
        "price",
        "pos",
    ): r"gia (?:tot|mem|re|phai chang|hop ly|hop li|sinh vien|ok)|re hon|dang tien|gia ca hop ly",
    (
        "price",
        "neg",
    ): r"gia (?:hoi |kha |qua )?(?:chat|dat|mac)|mac qua|phi tien|khong dang tien",
    (
        "scent",
        "pos",
    ): r"mui (?:huong )?(?:rat |sieu )?(?:thom|de chiu)|thom (?:lam|nhe|mat)|huong thom de chiu",
    (
        "scent",
        "neg",
    ): r"mui (?:huong )?(?:hoi |qua |rat )?(?:hac|nong|kho chiu|kho ngui|hoi qua)|khong thich mui|mui (?:nhu |giong )?(?:hoa chat|thuoc tay) qua",
    (
        "color",
        "pos",
    ): r"(?:len |son )?mau (?:son )?(?:rat |sieu )?(?:chuan|dep|xinh|tu nhien)|hong tu nhien",
    (
        "color",
        "neg",
    ): r"lech mau|mau (?:khong dung|khong giong|khong dep|qua dam|xau|qua nhat)|khong hop mau",
    ("lasting", "pos"): r"(?:lau|khong|kho) (?:bi )?(?:troi|phai)|bam mau (?:tot|lau)",
    ("lasting", "neg"): r"(?:de|nhanh|mau) (?:bi )?(?:troi|phai)|khong (?:ben|bam) mau",
    (
        "feel",
        "pos",
    ): r"mem (?:min|mai|moi|muot|toc)|khong (?:he |lam |bi |gay )?(?:bet|dinh|kho moi|kho toc|nhon|rit)|duong moi tot",
    (
        "feel",
        "neg",
    ): r"(?:hoi|bi|gay|lam) (?:bet|rit|kho moi|kho toc|kho da|nhon|von)|(?:kho moi|nhon rit|bet dinh) (?:qua|lam)",
    ("absorb", "pos"): r"(?:tham|tham thau|ngam) (?:rat |kha )?(?:nhanh|tot)|de tham",
    (
        "absorb",
        "neg",
    ): r"(?:tham|tham thau|ngam) (?:rat |kha )?(?:lau|cham|kem)|lau tham|khong tham vao da",
    (
        "scalp",
        "pos",
    ): r"(?:giam|do|het|bot|sach) (?:han )?(?:gau|ngua da dau)|tri gau (?:tot|hieu qua)",
    ("scalp", "neg"): r"khong (?:giam|het|do|sach) gau|gau nhieu hon",
    (
        "loss",
        "pos",
    ): r"(?:ngan|bot|giam|do|het) (?:gay )?(?:toc )?rung|toc (?:bot|do|it) rung|moc toc con",
    ("loss", "neg"): r"rung (?:nhieu|hon)|khong (?:giam|bot|do) (?:gay )?rung",
    (
        "reaction",
        "pos",
    ): r"khong (?:gay |bi |he |thay )*(?:kich ung|di ung|noi mun|rat da)",
    ("reaction", "neg"): r"(?:bi|gay) (?:kich ung|di ung|noi mun|nong rat|cham chich)",
}


def language(rows, s):
    out = guard(rows, s, False)
    for i, r in enumerate(rows):
        t = fold_accents(r["text"])
        t = re.sub(r"\b(?:ko|hok|khg|k|khong)\b", "khong", t)
        t = re.sub(r"\s+", " ", t)
        flags = set()
        for k, rx in PHRASES.items():
            for m in re.finditer(r"\b(?:" + rx + r")\b", t):
                left = re.split(r"[,.;?!]|\bnhung\b", t[: m.start()])[-1][-24:]
                if re.search(
                    r"\b(?:ko|khong|chua|khong he|khong bi|khong lam|khong gay|bot|giam|het|do)\s*$",
                    left,
                ):
                    continue
                if re.search(
                    r"\b(?:chua biet|mong la|hy vong|hi vong|hiem khi|loai khac)\b",
                    left,
                ):
                    continue
                flags.add(k)
        for a, c in flags:
            j = CLASSES.index((a, c))
            k = CLASSES.index((a, "pos" if c == "neg" else "neg"))
            if out[i, k] < 0.65 or s[i, j] >= 0.08:
                out[i, j] = max(0.74, out[i, j])
            if CLASSES[k] not in flags and out[i, k] < 0.55:
                out[i, k] *= 0.45
    return np.where(eligible([r["group"] for r in rows]), out, 0)


CANDIDATES = ("full_language", "mix_language", "full", "mix")


def propose(rows, key):
    ext = key == "external"
    raw = read("re_ext" if ext else "re_dev" + key)
    lev = levels(rows)
    old = raw["corrected"]
    b = (old + raw["joint"]) / 2
    c = (old + raw["large"]) / 2
    s = {
        k: adjust(v, lev)
        for k, v in dict(precision=old, joint=b, full=c, mix=(b + c) / 2).items()
    }
    s["polarity"] = guard(rows, s["joint"], False)
    for k in ("full", "mix"):
        s[k + "_language"] = language(rows, s[k])
    p = predict(rows, s)
    mask = eligible([r["group"] for r in rows])
    for k in ("pho_stack", "lex_stack"):
        s[k] = raw[k]
        p[k] = (raw[k] >= 0.38) & mask
    s["lex_stack_apart"] = s["lex_stack"]
    p["lex_stack_apart"] = (
        restrict(p["lex_stack"], s["lex_stack"], raw["sep"])
        if ext
        else read_result("fourth" + key)[0]["lex_stack_apart"]
    )
    return p, s


def choose(table):
    def performance(k):
        m = [table[key]["metrics"][k] for key in ("42", "137")]
        if not all(all(v["checks"].values()) for v in m):
            return (-1, -1)
        return min(v["neutral"] for v in m), min(v["pair"] for v in m)

    best = max(CANDIDATES, key=performance)
    return best if performance(best)[0] >= 0 else None


def freeze():
    if not (DOC / "return_frozen.json").exists() and (DATA / "return.txt").exists():
        raise ValueError("Already labelled")
    rows, _, y = inputs()
    table = dict(
        script=sha(Path(__file__)),
        features=sha(Path(__file__).with_name("g41b_reverse.py")),
        inputs=sha(DOC / "return_inputs.json"),
        protocol=sha(DOC / "RETURN.md"),
        files={p.name: sha(p) for p in DOC.glob("cache_re_*.json")},
    )
    results = {}
    for key in ("42", "137"):
        p, s = propose(rows, key)
        results[key] = (p, s)
        table[key] = summarize(rows, y, p, s, "polarity")
        report(table[key])
        old = load(DOC / "comparison.json")[key]["metrics"]
        for k in ("precision", "joint", "polarity", "pho_stack", "lex_stack_apart"):
            if old[k]["pair"] != table[key]["metrics"][k]["pair"]:
                raise ValueError(k)
    best = choose(table)
    table["selected"] = best
    print("selected", best)
    if best:
        for key, (p, s) in results.items():
            table[key] = summarize(rows, y, p, s, best)
    locked(DOC / "return_dev.json", table)
    if not best:
        return
    p, s = propose(future(), "external")
    path = EXP / "return_predictions.npz"
    arr = {**p, **{"score_" + k: v for k, v in s.items()}}
    if path.exists():
        with np.load(path) as z:
            if set(z.files) != set(arr):
                raise ValueError("drift")
            for k, v in arr.items():
                np.testing.assert_array_equal(z[k], v)
    else:
        with path.with_suffix(".tmp").open("wb") as fp:
            np.savez(fp, **arr)
        path.with_suffix(".tmp").replace(path)
    locked(
        DOC / "return_frozen.json",
        dict(
            primary=best,
            predictions=sha(path),
            comparison=sha(DOC / "return_dev.json"),
            split=sha(DOC / "return_split.json"),
        ),
    )


if __name__ == "__main__":
    freeze()
