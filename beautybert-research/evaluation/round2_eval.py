"""Pre-specified development-only comparison after a real completed review."""

import numpy as np

from annotation.round2 import LIMIT, repeats, summary
from annotation.round2_batch import verify_batch
from annotation.round2_data import DIR, DOC, advance, load, save, sha
from annotation.server import TAX, checked, gate
from evaluation.check_p10 import audit
from evaluation.context import encode
from evaluation.evidence import words
from evaluation.g3 import LOCAL, folds, inputs, slices, splits
from evaluation.g3_models import model_scores
from evaluation.g3_score import decide, metrics
from evaluation.p10 import bootstrap, counts, tune

METHODS = (
    "context",
    "lex_attention",
    "lex",
    "lex_context",
    "lex_span",
    "lex_mean",
    "lex_hard",
)


def approved(session, rows, hints):
    main = []
    blind = []
    index = {r["id"]: r for r in rows}
    for r in session["rows"]:
        if not r["blind"] and blind:
            raise ValueError("Late primary")
        if (
            any(r[k] != v for k, v in index[r["id"]].items())
            or r["version"] != TAX["version"]
        ):
            raise ValueError("Source drift")
        if r["kind"] not in ["product", "none", "service", "hard", "skip"] or bool(
            checked(r, r["tags"])
        ) != (r["kind"] == "product"):
            raise ValueError("Bad record")
        if r["blind"]:
            if (
                r["source"] != "blind"
                or r["suggestions"]
                or r.get("suggested_kind") is not None
            ):
                raise ValueError("Exposed suggestion")
            blind.append(r)
        else:
            if (
                r["source"] != "codex-assisted-r2"
                or r["suggestions"] != hints[r["id"]]["tags"]
                or r["suggested_kind"] != hints[r["id"]]["kind"]
            ):
                raise ValueError("Suggestion provenance")
            main.append(r)
    if [r["id"] for r in main] != [r["id"] for r in rows[: len(main)]]:
        raise ValueError("Order")
    if [r["id"] for r in blind] != repeats(main)[: len(blind)]:
        raise ValueError("Blind sample")
    valid = [r for r in main if r["kind"] not in ("hard", "skip")]
    consistency = gate(main + [r for r in blind if r["kind"] not in ("hard", "skip")])
    stats = summary(session)
    stats.update(
        usable_repeats=consistency["repeat"],
        aspect_f1=consistency["aspect_f1"],
        sentiment_agreement=consistency["sentiment_agreement"],
    )
    return valid, stats


def extended(data, extra):
    texts = [r["text"] for r in extra]
    enc = encode(texts)
    word = words(texts, enc["spans"])
    enc["spans"][:, 0] += len(data["texts"])
    result = {k: np.concatenate([data[k], enc[k]]) for k in ("word6", "word9", "spans")}
    result["lex"] = np.concatenate([data["lex"], word])
    return result


def assess(rows, d, y, scores):
    out = {}
    raw = {}
    thresholds = []
    for i, (tr, te) in enumerate(folds(rows)):
        inner = {m: np.zeros_like(y[tr], float) for m in METHODS}
        for j, (_, b) in enumerate(folds([rows[t] for t in tr])):
            for m in METHODS:
                inner[m][b] = scores[f"{i}_{j}"][m]
        cut = {m: tune(y[tr], s * d["mask"][tr])[1] for m, s in inner.items()}
        thresholds.append(cut)
        for m in METHODS:
            s = scores[f"{i}_outer"][m]
            if not np.isfinite(s).all():
                raise ValueError("Invalid scores")
            out.setdefault(m, np.zeros_like(y, bool))[te] = (s >= cut[m]) & d["mask"][
                te
            ]
            raw.setdefault(m, np.zeros_like(y, float))[te] = s
    strata = slices(rows, d)
    table = {m: metrics(rows, y, out[m], raw[m], strata) for m in METHODS}
    return table, out, thresholds


def compare(extra):
    rows, d, y = inputs()
    if {r["product"] for r in extra} & {r["product"] for r in rows}:
        raise ValueError("Product overlap")
    if audit() != load(DOC.parent / "P10/audit.json"):
        raise ValueError("P10 drift")
    old = {}
    for name, tr, te in splits(rows):
        with np.load(LOCAL / f"context_{name}.npz") as z:
            if not np.array_equal(te, z["te"]) or not np.array_equal(tr, z["tr"]):
                raise ValueError("Fold drift")
            old[name] = {m: z[m] for m in METHODS}
    baseline, p0, _ = assess(rows, d, y, old)
    history = load(DOC.parent / "Gate3/P13.json")["metrics"]
    for m in METHODS:
        if abs(history[m]["pair"] - baseline[m]["pair"]) > 1e-9:
            raise ValueError("Historical score mismatch")
    combined = extended(d, extra)
    scores = {}
    for name, tr, te in splits(rows):
        train = {i: rows[i] for i in tr}
        train.update({len(rows) + i: r for i, r in enumerate(extra)})
        s = model_scores(combined, train, te)
        scores[name] = {m: s[m] for m in METHODS}
    after, p, t = assess(rows, d, y, scores)

    def diff(a, b):
        return bootstrap(rows, {"counts": counts(y, a)}, {"counts": counts(y, b)})

    ctl = max(METHODS[1:], key=lambda m: after[m]["pair"])
    result = decide(after["context"], after[ctl], diff(p["context"], p[ctl]))
    np.savez(DIR / "after.npz", **p)
    return dict(
        before=baseline,
        after=after,
        thresholds=t,
        extra=len(extra),
        evaluation=len(rows),
        delta95={m: diff(p[m], p0[m]) for m in METHODS},
        control=ctl,
        decision=result,
    )


def run():
    if advance() != "R5":
        return
    state = load(DIR / "session.json")
    rows, hints = verify_batch()
    valid, stats = approved(state, rows, hints)
    if not (
        sum(state["used"]) >= LIMIT
        or (
            len(rows) == stats["main"]
            and state["session"] == 6
            and len(state["blind"]) == stats["repeat"]
        )
    ):
        raise ValueError("Still reviewing")
    if load(DOC / "live.json") != summary(state):
        raise ValueError("Live data changed")
    save(DOC / "quality.json", dict(stats, session_sha256=sha(DIR / "session.json")))
    advance(
        "R5",
        "IN_PROGRESS",
        "Đo hiệu suất nhãn và kiểm tra khả năng so sánh.",
        ["quality.json"],
    )
    if not valid or len({r["group"] for r in valid}) != 3:
        result = dict(
            decision=dict(A="INCONCLUSIVE", B="INCONCLUSIVE"),
            reason="Chưa đủ ba ngành đã kiểm duyệt.",
        )
    else:
        result = compare(valid)
    save(DOC / "results.json", result)
    advance(
        "R5",
        "DONE",
        "Đã phân tích nhãn đã duyệt. Không thêm lượt lặp vào train.",
        ["results.json", "quality.json"],
    )
    verdict = result["decision"]
    reliable = (
        stats["main"] == 60
        and stats["usable_repeats"] >= 6
        and (stats["aspect_f1"] or 0) >= 0.8
        and (stats["sentiment_agreement"] or 0) >= 0.8
    )
    final = {k: verdict[k] for k in ("A", "B")}
    save(
        DOC / "gate.json",
        dict(
            final,
            repeat_check=reliable,
            scope="Thăm dò, lô 299 đã được dùng khi chọn câu bổ sung. Chưa có test độc lập.",
        ),
    )
    advance(
        "Gate3R",
        "DONE",
        f"3A {final['A']}, 3B {final['B']}. Dừng trước P14.",
        ["gate.json", "results.json"],
        "GO" if set(final.values()) == {"GO"} else "INCONCLUSIVE",
    )


def safe_run():
    try:
        run()
    except Exception as e:
        import traceback

        (DIR / "run_error.log").write_text(traceback.format_exc(), encoding="utf8")
        if load(DOC / "STATE.json")["next"] == "R5":
            advance(
                "R5",
                "BLOCKED",
                f"Lỗi {type(e).__name__}. Xem log cục bộ, không thay kết quả cũ.",
            )
        raise


if __name__ == "__main__":
    safe_run()
