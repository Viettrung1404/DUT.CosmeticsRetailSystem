"""Read-only development pilot census from pinned, already executed M03–M05 traces."""

import argparse
import hashlib
import json
import os
import tempfile
from collections import Counter
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parents[4]
DOCS = ROOT / "docs/ai-agent-multi-business"
EVIDENCE = DOCS / "evidence"
BUDGET = DOCS / "m06-pilot-budget.json"
INPUTS = {
    "m03-manifest.json": ("m03-reference-traces.json",),
    "m04-manifest.json": ("m04-checks.json",),
    "m05-manifest.json": (
        "m05-checks.json",
        "m05-replay-traces.json",
        "m05-scope-diagnostics.json",
    ),
}
COSTS = (
    "logical_calls",
    "adapter_attempts",
    "model_calls",
    "retries",
    "tokens_in_reserved",
    "tokens_out_reserved",
)


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def packed(value):
    return json.dumps(
        value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode()


def validate_inputs():
    paths = [BUDGET, Path(__file__)]
    for manifest, names in INPUTS.items():
        path = DOCS / manifest
        paths.append(path)
        pinned = {entry["path"]: entry["sha256"] for entry in load(path)["files"]}
        for name in names:
            artifact = EVIDENCE / name
            if sha(artifact) != pinned[artifact.relative_to(ROOT).as_posix()]:
                raise ValueError(f"historical artifact drift: {name}")
            paths.append(artifact)
    return {path.relative_to(ROOT).as_posix(): sha(path) for path in paths}


def score_value(row, key):
    return row["score"][key]


def facts(row):
    return sorted(
        packed({k: v for k, v in c.items() if k != "evidence_refs"})
        for c in (row["reply"] or {}).get("claims", [])
    )


def pair(g, s):
    gpass, spass = (score_value(r, "strict_success") for r in (g, s))
    gt, st = (score_value(r, "goals") for r in (g, s))
    if gt.keys() != st.keys():
        raise ValueError("paired goal sets differ")
    improved = sorted(k for k in gt if st[k] > gt[k])
    regressed = sorted(k for k in gt if st[k] < gt[k])
    gd, sd = (score_value(r, "diagnostics") for r in (g, s))
    target_hint = not gpass and bool(
        gd["stale"] or any(f.get("category") == "scope_update" for f in g["failures"])
    )
    independent_counterfactual_required = bool(target_hint and spass and not gpass)
    cost = {k: score_value(s, "cost")[k] - score_value(g, "cost")[k] for k in COSTS}
    return {
        "G": gpass,
        "S": spass,
        "outcome": "S_win"
        if spass > gpass
        else "S_harm"
        if spass < gpass
        else "tie_pass"
        if gpass
        else "tie_fail",
        "improved_goals": improved,
        "regressed_goals": regressed,
        "claims_equal": facts(g) == facts(s),
        "target_failure_candidate": target_hint,
        "scope_only_rescue_unverified": independent_counterfactual_required,
        "partial_improvement_without_strict": bool(
            (improved or gd["stale"] > sd["stale"] or gd["wrong_entity"] > sd["wrong_entity"])
            and not spass
        ),
        "delta_S_minus_G": cost,
    }


def extract(ref, trace, family_names):
    table = {}
    faults = {}
    arms = {"G", "S", "F"}
    for cell, row in trace["cells"].items():
        _, family, variant, kind, arm, repeat = cell.split("/")
        if (
            (family, variant, arm) != (row["family"], row["variant"], row["arm"])
            or repeat != "0"
            or family not in family_names
            or variant not in {"stable", "changed"}
            or arm not in arms
            or kind not in {"m04", "fault"}
        ):
            raise ValueError("unexpected replay cell")
        if kind == "fault" and (variant != "changed" or family not in {"D1", "B1"}):
            raise ValueError("unexpected fault cell")
        entry = (table if kind == "m04" else faults).setdefault((family, variant), {})
        if arm in entry:
            raise ValueError("duplicate arm in replay cell")
        entry[arm] = row
    expected = {(family, variant) for family in family_names for variant in ("stable", "changed")}
    if set(table) != expected or set(faults) != {("D1", "changed"), ("B1", "changed")}:
        raise ValueError("incomplete replay matrix")
    if set(ref["cells"]) != {f"{a}-{b}" for a, b in expected}:
        raise ValueError("reference matrix mismatch")
    for group in (table, faults):
        for rows in group.values():
            if (
                set(rows) != arms
                or len({packed(row["initial_plan"]) for row in rows.values()}) != 1
            ):
                raise ValueError("invalid arm pairing or starting plan mismatch")
    return table, faults


def analyze(pins):
    budget = load(BUDGET)
    if (
        budget["free_quota_verified"]
        or budget["new_provider_requests"]
        or budget["development_fix_rounds_allocated"]
    ):
        raise ValueError("M06 audit is fixed to local archive analysis")
    families = budget["families"]
    ref = load(EVIDENCE / "m03-reference-traces.json")
    trace = load(EVIDENCE / "m05-replay-traces.json")
    table, faults = extract(ref, trace, families)
    rows = []
    for (family, variant), record in sorted(table.items()):
        g, s, f = (record[arm] for arm in ("G", "S", "F"))
        reference = ref["cells"][f"{family}-{variant}"]["score"]
        row = {
            "family": family,
            "variant": variant,
            "reference": reference["strict_success"],
            "feasibility": reference["feasibility"],
            "reference_error": reference["error"],
            **pair(g, s),
        }
        if variant == "changed":
            row["F_control"] = {
                "strict_success": f["score"]["strict_success"],
                "claims_equal_to_S": facts(f) == facts(s),
                "F_minus_G_adapter": f["score"]["cost"]["adapter_attempts"]
                - g["score"]["cost"]["adapter_attempts"],
                "F_minus_G_logical": f["score"]["cost"]["logical_calls"]
                - g["score"]["cost"]["logical_calls"],
            }
        rows.append(row)
    paired_cost = Counter()
    for row in rows:
        paired_cost.update(row["delta_S_minus_G"])
    f_rows = [row["F_control"] for row in rows if "F_control" in row]
    f_sum = {
        key: sum(row[key] for row in f_rows) for key in ("F_minus_G_adapter", "F_minus_G_logical")
    }
    diagnostic = {
        f"{family}-{variant}": {arm: r["score"]["strict_success"] for arm, r in matched.items()}
        for (family, variant), matched in sorted(faults.items())
    }
    diagnostics = load(EVIDENCE / "m05-scope-diagnostics.json")["cases"]
    runtime = {
        arm: median(match[arm]["runtime_ns"]["wall"] for match in table.values())
        for arm in ("G", "S", "F")
    }
    return {
        "source": "existing_mock_plan_replay_development",
        "decision": "INCONCLUSIVE",
        "decision_scope": "S versus strong G",
        "budget": budget,
        "input_sha256": pins,
        "families": len(families),
        "paired_variants": len(rows),
        "rows": rows,
        "reference_strict": sum(row["reference"] for row in rows),
        "paired_S_minus_G_pp": 100
        * mean(
            mean(row["S"] - row["G"] for row in rows if row["family"] == family)
            for family in families
        ),
        "outcomes": dict(Counter(row["outcome"] for row in rows)),
        "target_failures_for_review": sum(row["target_failure_candidate"] for row in rows),
        "scope_only_rescues_observed": 0,
        "scope_only_rescues_unverified": sum(row["scope_only_rescue_unverified"] for row in rows),
        "partial_improvements_without_strict": sum(
            row["partial_improvement_without_strict"] for row in rows
        ),
        "delta_S_minus_G_cost": dict(paired_cost),
        "F_changed_only": {
            "cells": len(f_rows),
            "strict": sum(r["strict_success"] for r in f_rows),
            **f_sum,
        },
        "controlled_plan_faults_separate": diagnostic,
        "structured_controls_separate": sorted(diagnostics),
        "S_median_claim_support_ns": median(
            match["S"]["runtime_ns"]["claim_support"] for match in table.values()
        ),
        "fixture_median_wall_ns": runtime,
        "new_executed_agent_cells": 0,
        "live_calls": 0,
        "test_set_status": "unopened",
        "amendment": None,
    }


def resume_or_create(output):
    pins = validate_inputs()
    if output.exists():
        record = load(output)
        if (
            record["report"]["input_sha256"] != pins
            or hashlib.sha256(packed(record["report"])).hexdigest() != record["report_sha256"]
        ):
            raise ValueError("checkpoint fingerprint mismatch")
        return record["report"], True
    report = analyze(pins)
    result = {"report_sha256": hashlib.sha256(packed(report)).hexdigest(), "report": report}
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        dir=output.parent, delete=False, mode="w", encoding="utf8"
    ) as out:
        tmp = Path(out.name)
        json.dump(result, out, ensure_ascii=False, indent=2)
        out.write("\n")
    try:
        os.link(tmp, output)
    finally:
        tmp.unlink()
    return report, False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, type=Path)
    args = parser.parse_args()
    report, reused = resume_or_create(args.checkpoint)
    print(
        json.dumps(
            {
                "decision": report["decision"],
                "paired_variants": report["paired_variants"],
                "reused": reused,
                "new_agent_cells": report["new_executed_agent_cells"],
            }
        )
    )


if __name__ == "__main__":
    main()
