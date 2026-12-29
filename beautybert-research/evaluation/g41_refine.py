"""Adaptive development round 3. No access to the blind labels."""

import re
from pathlib import Path
import numpy as np
from annotation.g41 import DOC, EXP, batch, load, locked, sha
from evaluation.g41_eval import (
    read_result,
    save_result,
    summarize,
    report,
    evaluate_unused,
    relative,
    eligible,
    stack,
    combine,
    replay,
    make_block,
    grouped,
    CLASSES,
)
from evaluation.g41_local import cues, STANCE, CUT
from evaluation.g41_features import save_once

FORM = re.compile(
    r"\b(?:gel|đặc sệt|loãng|sền sệt|sánh|lỏng|trong suốt|trắng đục|dạng (?:nước|sữa|dầu|kem|bột|thạch)|(?:chất kem|kem|serum|tinh chất|dầu gội) (?:có )?màu \w+)\b"
)


def levels(rows):
    out = np.zeros((len(rows), 14))
    for i, r in enumerate(rows):
        text = r["text"].lower()
        found = {}
        for a, start, end, strong in cues(text):
            found[a] = max(found.get(a, 0), 2 if strong else 1)
        for m in FORM.finditer(text):
            left = CUT.split(text[: m.start()])[-1][-20:]
            right = CUT.split(text[m.end() :])[0][:20]
            if re.search(
                r"\b(nắp|vỏ|tem|vòi|tay|khóa|chân|lỗ|gọi là|tên)\s*$", left
            ) or right.startswith(" lẻo"):
                continue
            if m[0] == "gel" and not re.search(
                r"dạng|chất|kiểu|kết cấu|trong|lỏng|đặc|nước|sệt", left + " " + right
            ):
                continue
            found["feel"] = max(
                found.get("feel", 0), 1 if STANCE.search(left + " " + right) else 3
            )
        for j, (a, _) in enumerate(CLASSES[::3]):
            out[i, j] = found.get(a, 0)
    return out


def auxiliary():
    if sha(EXP / "corrected.npz") != load(DOC / "auxiliary.json")["corrected"]:
        raise ValueError("input")
    with np.load(EXP / "corrected.npz") as a:
        return np.dstack(
            [relative(a["pho"][:, :, j]) for j in range(3)]
            + [relative(a["lex"][:, :, 0])]
            + [
                relative(a[k])
                for k in (
                    "two_stage0",
                    "two_stage1",
                    "two_stage2_sep",
                    "lexical1",
                    "lexical2_sep",
                )
            ]
        )


def filter_descriptions(s, level):
    x = s.copy().reshape(-1, 14, 3)
    for j, (a, _) in enumerate(CLASSES[::3]):
        l = level[:, j]
        q = x[:, j, 2]
        stance = x[:, j, :2].max(1)
        direct = (l == 3) | ((l == 2) & (a in ("price", "feel")) & (stance < 0.6))
        support = ((l >= 2) & (q >= 0.10)) | ((l == 1) & (q >= 0.18))
        q[(l == 0) & (stance > 0.5)] *= 0.7
        q[direct | support] = np.maximum(q[direct | support], 0.3)
    return x.reshape(s.shape)


def main():
    rows, d, y, _, _, _, _, cache = replay()
    future = batch("challenge") + batch("blind")
    aux = auxiliary()
    level = levels(rows + future)
    mask = np.vstack([d["mask"], eligible([r["group"] for r in future])])

    def fold(x, z, tr, te):
        def add(base, idx):
            l = level[idx]
            return np.dstack(
                [base, aux[idx], np.repeat(l, 3, axis=1), np.repeat(l >= 2, 3, axis=1)]
            )

        u, v = add(x, tr), add(z, te)
        full = stack(u[:, :, :-2], y[tr], mask[tr], v[:, :, :-2])["stack"]
        spec = stack(u[:, 2::3], y[tr, 2::3], mask[tr, 2::3], v[:, 2::3])["stack"]
        return dict(full=full, spec=spec)

    result = dict(
        script=sha(Path(__file__)),
        plan=sha(DOC / "REFINE.md"),
        second=sha(DOC / "second.json"),
        aux=sha(DOC / "auxiliary.json"),
        hashes={},
    )
    for key in ("42", "137", "_external"):
        ext = key == "_external"
        if not ext:
            seed = int(key)

            def prepare():
                parts = []
                oof = []
                for i, (tr, te) in enumerate(grouped(rows, seed)):
                    inner = combine(
                        [
                            (b, make_block(f"{i}_{j}", tr[a], tr[b], cache, rows, seed))
                            for j, (a, b) in enumerate(
                                grouped([rows[k] for k in tr], seed)
                            )
                        ],
                        len(tr),
                    )
                    outer = make_block(f"{i}_outer", tr, te, cache, rows, seed)
                    oof.append((te, outer))
                    parts.append((te, fold(inner["pho"], outer["pho"], tr, te)))
                out = combine(parts, len(rows))
                if seed == 42:
                    with np.load(EXP / "external.npz") as z:
                        external = fold(
                            combine(oof, len(rows))["pho"],
                            z["pho"],
                            np.arange(299),
                            np.arange(299, len(mask)),
                        )
                    out.update({"ext_" + k: v for k, v in external.items()})
                return out

            save_once("refine" + key, prepare)
        path = EXP / ("refine" + ("42" if ext else key) + ".npz")
        result["hashes"]["raw" + key] = sha(path)
        with np.load(path) as h:
            prefix = "ext_" if ext else ""
            full, spec = h[prefix + "full"], h[prefix + "spec"]
        if (
            sha(EXP / ("second" + key + ".npz"))
            != load(DOC / "second.json")["hashes"][key]
        ):
            raise ValueError(key)
        p, s = read_result("second" + key)
        idx = slice(299, None) if ext else slice(299)
        s["rechecked"] = full
        s["blend"] = (2 * s["mix"] + full) / 3
        s["special"] = s["blend"].copy()
        s["special"][:, 2::3] = (s["blend"][:, 2::3] + spec) / 2
        s["refine"] = filter_descriptions(s["special"], level[idx])
        for name in ("rechecked", "blend", "special", "refine"):
            p[name] = mask[idx] & (s[name] >= np.tile([0.38, 0.33, 0.25], 14))
        result["hashes"][key] = save_result("third" + key, p, s)
        block = (
            evaluate_unused("third_external", "refine")
            if ext
            else summarize(rows, y, p, s, "refine")
        )
        result["challenge" if ext else key] = block
        report(block)
    locked(DOC / "third.json", result)


if __name__ == "__main__":
    main()
