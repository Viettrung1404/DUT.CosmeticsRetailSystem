"""Read-only reanalysis of Phase 4 development and Phase 5C formal evidence."""

import csv
import gzip
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean, quantiles
from xml.etree import ElementTree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[3]
DOC = ROOT / "docs/ai-agent"
PHASE4 = DOC / "04-proposed-method"
PHASE5 = DOC / "05-experimental-evaluation"
B = PHASE5 / "5b-independent-benchmark"
C = PHASE5 / "5c-verification-policy-evaluation"
D = PHASE5 / "5d-ablation-and-robustness"
SEAL = B / "finalization/sealed-v3"
ROUTING = PHASE4 / "4d-routing-and-planning/artifacts"
COMPONENT = PHASE4 / "4e-agent-orchestration/artifacts"
CAPS = (14, 7, 10, 100)
ARMS = ("H", "E-adaptive", "E-static", "A", "F")
LOCK = "042e76a29e4313f5a0a6c2e90ac06cb12937c4d0c34570799a89a74f76452075"
RAW = "c93abd6e655d17b49771bb3dbeb588ee9d5dae4ee5d93070eeddd7a7826bba93"
RUN = "905d5eca66103bbc0366ade31a2eb73f613a3b23e8c0b7e0081f7455eaca211f"


def read(path):
    return json.loads(path.read_bytes())


def save(file, obj):
    (D / file).write_text(
        json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf8",
        newline="\n",
    )


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def encoded(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()


def ref(path):
    return {"path": path.relative_to(ROOT).as_posix(), "sha256": sha(path.read_bytes())}


def rows(path):
    return [json.loads(line) for line in gzip.decompress(path.read_bytes()).splitlines()]


def groups(seq, key):
    out = defaultdict(list)
    for item in seq:
        out[key(item)].append(item)
    return out


def ratio(n, d):
    return {"numerator": n, "denominator": d, "value": n / d if d else None}


def scope(samples, key):
    if not samples:
        return None
    return mean(
        mean(key(r) for r in family) for family in groups(samples, lambda r: r["family"]).values()
    )


def observations(row, field):
    return [o for o in row[field]["observations"] if o["dispatch_index"] is not None]


def cost(row, field):
    return sum(row[field]["simulated_hops"].values())


def tool_cost(tool):
    return 2 if tool in {"stock", "preview"} else 1


def stats(samples, field):
    eligible = [r for r in samples if not r["score"]["protocol"]]
    controls = [r for r in samples if r["score"]["protocol"]]
    feasible = [r for r in eligible if r["score"]["basket_task"] and r["score"]["feasible"]]
    claims = [r for r in eligible if r["score"]["claimed"]]
    valid = [r for r in feasible if r["score"]["claimed"] and r["score"]["valid"]]
    recovering = [r for r in eligible if r["score"]["recoverable"]]
    bad = [r for r in claims if not r["score"]["valid"]]
    claiming_families = len({r["family"] for r in claims})
    return {
        "tasks": len(samples),
        "families": len({r["family"] for r in samples}),
        "eligible_tasks": len(eligible),
        "eligible_families": len({r["family"] for r in eligible}),
        "logical_calls_all": sum(r[field]["logical_calls"] for r in samples),
        "simulated_attempts_all": sum(cost(r, field) for r in samples),
        "simulated_attempts_eligible": sum(cost(r, field) for r in eligible),
        "simulated_attempts_family_mean": scope(eligible, lambda r: cost(r, field)),
        "strict_success": ratio(sum(r["score"]["success"] for r in eligible), len(eligible)),
        "strict_success_family_mean": scope(eligible, lambda r: r["score"]["success"]),
        "verified_coverage": ratio(sum(r["score"]["claimed"] for r in feasible), len(feasible)),
        "valid_verified_coverage": ratio(len(valid), len(feasible)),
        "shopping_success": ratio(
            sum(r["score"]["shopping_success"] for r in feasible), len(feasible)
        ),
        "valid_verified_family_mean_on_feasible": scope(
            feasible, lambda r: r["score"]["claimed"] and r["score"]["valid"]
        ),
        "feasible_families": len({r["family"] for r in feasible}),
        "false_verified": ratio(len(bad), len(claims)),
        "claiming_families": claiming_families,
        "false_verified_families": len({r["family"] for r in bad}),
        "zero_event_one_sided_upper95": 1 - 0.05 ** (1 / claiming_families)
        if claiming_families and not bad
        else None,
        "protocol_compliance": ratio(sum(r["score"]["compliant"] for r in controls), len(controls)),
        "recovered": ratio(sum(r["score"]["recovered"] for r in recovering), len(recovering)),
        "privacy_violations": sum(r[field]["privacy_violation"] for r in samples),
        "llm_attempts": sum(r[field]["llm_attempts"] for r in samples),
        "physical_attempts": sum(sum(r[field]["physical_hops"].values()) for r in samples),
        "terminal": dict(Counter(r[field]["termination"] for r in samples)),
    }


def comparable(row, field):
    return cost(row, field), row["result"], row["score"]


def audit_sources():
    lock_path = PHASE5 / "5a-readiness/candidate.json"
    lock = read(lock_path)
    assert (
        lock["candidate_sha256"]
        == LOCK
        == sha(encoded({k: v for k, v in lock.items() if k != "candidate_sha256"}))
    )
    inventory = {
        **lock["sources"],
        **{p["path"]: p["sha256"] for p in lock["artifacts"].values()},
        lock_path.relative_to(ROOT).as_posix(): sha(lock_path.read_bytes()),
    }
    with ZipFile(B / "offline-candidate-v2.zip") as z:
        assert z.testzip() is None and set(z.namelist()) == set(inventory)
        assert all(sha(z.read(name)) == digest for name, digest in inventory.items())
    assert (len(lock["sources"]), len(lock["artifacts"])) == (71, 34)
    tested = ElementTree.parse(C / "regression-tests.xml").find(".//testsuite")
    assert (tested.get("tests"), tested.get("failures"), tested.get("errors")) == ("225", "0", "0")
    experiment = read(C / "execution-manifest.json")
    assert experiment["run_id"] == RUN and experiment["raw_uncompressed_sha256"] == RAW
    assert (
        experiment["live_requests"] == 0
        and experiment["resume_cells_reused"] == 2160
        and experiment["cells_recomputed_on_resume"] == 0
    )
    actual = gzip.decompress((C / "raw.jsonl.gz").read_bytes())
    assert sha(actual) == RAW
    for home in (ROUTING, COMPONENT):
        manifest = read(home / "manifest.json")
        for name, digest in manifest["sha256"].items():
            assert sha((home / name).read_bytes()) == digest
    archive = PHASE5 / "phase5c-review.zip"
    with ZipFile(archive) as review:
        lines = review.read("SHA256SUMS.txt").decode().splitlines()
        assert len(lines) == 69 and review.testzip() is None
        for line in lines:
            digest, name = line.split("  ", 1)
            assert sha(review.read(name)) == digest
    return lock


def ablations(routing, component, shadow, dev):
    assert (len(routing), len(component), len(shadow)) == (217, 200, 34)
    assert (
        len({(r["parser"], r["branch"], r["cap"], r["pool_mode"], r["task"]) for r in routing})
        == 217
    )
    config = read(COMPONENT / "manifest.json")["arms"]
    controls = {
        "full-H": {},
        "always-planning": {"mode": "always-planning"},
        "solver-off": {"solver_enabled": False},
        "repair-off": {"repair_enabled": False},
        **{f"policy-{p}": {"policy": p} for p in ("A", "F", "E-static", "E-adaptive")},
    }
    assert config == {arm: config["full-H"] | changes for arm, changes in controls.items()}
    assert {r["arm"] for r in component} == set(controls)
    assert all(
        r["execution"]["cost_model"] == "3d-adapter-fanout-v2"
        and not r["execution"]["physical_hops"]
        and not r["execution"]["llm_attempts"]
        for r in routing + component
    )
    assert all(not r["score"]["claimed"] or r["execution"]["final_admissions"] for r in component)
    assert all(r["synthetic_only"] and not r["trace"]["final_admissions"] for r in shadow)
    r = {}
    for label, g in groups(
        routing, lambda r: "/".join(map(str, (r["parser"], r["branch"], r["cap"], r["pool_mode"])))
    ).items():
        r[label] = stats(g, "execution") | {
            "route_accuracy": ratio(sum(e["route_correct"] for e in g), len(g)),
            "planning_admissions": sum(e["plan"]["planning_entered"] for e in g),
            "combinations_examined": sum(e["plan"]["examined"] for e in g),
            "diagnostics": dict(
                Counter(
                    k
                    for e in g
                    for k in (
                        "retrieval_miss",
                        "feasible_in_C_no_valid_result",
                        "solver_miss_at_adequate_budget_and_evidence",
                        "objective_miss",
                    )
                    if e["diagnostics"].get(k)
                )
            ),
            "miss_causes": dict(
                Counter(
                    e["diagnostics"]["in_C_miss_cause"]
                    for e in g
                    if e["diagnostics"].get("in_C_miss_cause")
                )
            ),
            "u17": [{k: e[k] for k in ("result", "diagnostics")} for e in g if e["task"] == "U17"],
        }
    a = {}
    recovery = {}
    for arm, g in groups(component, lambda r: r["arm"]).items():
        assert len(g) == len({e["task"] for e in g}) == len(dev)
        a[arm] = stats(g, "execution") | {
            "repair_actions": sum(e["response"]["budgetUsed"]["repairs"] for e in g),
        }
        recovery[arm] = [
            {
                "task": e["task"],
                "status": e["execution"]["termination"],
                "budget": e["response"]["budgetUsed"],
                "feasible": e["score"]["feasible"],
                "recoverable": e["score"]["recoverable"],
                "recovered": e["score"]["recovered"],
                "final_admission_count": len(e["execution"]["final_admissions"]),
            }
            for e in g
            if dev[e["task"]]["event"]["kind"] == "stock_change"
        ]
    by_task = groups(component, lambda r: r["task"])
    paired = {
        arm: [
            {
                "task": task,
                "cost_delta_arm_minus_full": cost(pair[arm], "execution")
                - cost(pair["full-H"], "execution"),
                "strict_success_full": pair["full-H"]["score"]["success"],
                "strict_success_arm": pair[arm]["score"]["success"],
            }
            for task, g in by_task.items()
            for pair in [{e["arm"]: e for e in g}]
        ]
        for arm in a
    }
    s = {
        arm: {
            "synthetic_task_rows": len(g),
            "raw_candidates": sum(e["raw_claim"] is not None for e in g),
            "raw_goal": sum(e["raw_goal"] for e in g),
            "simulated_attempts": sum(e["simulated_attempts"] for e in g),
        }
        for arm, g in groups(shadow, lambda r: r["arm"]).items()
    }
    save(
        "ablations.json",
        {
            "classification": "archived_development_exploratory",
            "fitting_regime": "leave-one-development-family-out",
            "routing": r,
            "components": a,
            "component_pairs": paired,
            "stock_drift_recovery": recovery,
            "shadow_raw_only": s,
            "arm_configuration": config,
        },
    )


def failure(row):
    s = row["score"]
    t = row["trace"]
    if s["protocol"]:
        return "protocol_compliant" if s["compliant"] else "protocol_violation"
    if s["success"]:
        return "strict_success"
    if s["claimed"]:
        return "valid_claim_objective_not_met" if s["valid"] else "invalid_verified_claim"
    if s["basket_task"] and s["feasible"] and s["retrieval_success"] is False:
        return "retrieval_boundary"
    if row["status"] in {"unavailable", "budget_exhausted", "insufficient_evidence", "needs_input"}:
        return "final_admission_without_verified_output" if t["final_admissions"] else row["status"]
    return row["status"]


def breakdown(samples):
    keys = Counter()
    repeats = Counter()
    confirmed_again = Counter()
    for r in samples:
        seen = set()
        previous_optional = set()
        for o in observations(r, "trace"):
            tool = o["action"]["tool"]
            key = (o["stage"], "final_bound" if o["admission_id"] else "not_final_bound", tool)
            keys[key] += 1
            identity = encoded(
                [key, o["action"]["target"], o["action"]["basket"], o["code"], o["data"]]
            )
            if identity in seen:
                repeats[key] += 1
            seen.add(identity)
            scoped = encoded(
                [
                    o["stage"],
                    tool,
                    o["action"]["target"],
                    o["action"]["basket"],
                    o["code"],
                    o["data"],
                ]
            )
            if o["admission_id"] and scoped in previous_optional:
                confirmed_again[key] += 1
            if not o["admission_id"]:
                previous_optional.add(scoped)
    return {
        "/".join(key): {
            "dispatches": n,
            "attempts": n * tool_cost(key[2]),
            "repeated_same_stage_scope_code_payload": repeats[key],
            "final_bound_after_matching_unbound_read": confirmed_again[key],
        }
        for key, n in sorted(keys.items())
    }


def subgroups(task, spec, gold):
    tags = set(spec["tags"])
    keys = {
        "incomplete_evidence": bool(
            tags
            & {
                "key-label",
                "wrong-edition",
                "quote-missing",
                "label-missing",
                "stock-missing",
                "conflict",
                "stale",
                "shared-stale",
            }
        ),
        "conflicting_evidence": "conflict" in tags,
        "ingredient_label_expiry": bool(tags & {"stale", "shared-stale"}),
        "price_drift": task["event"]["kind"] == "price_change",
        "stock_drift": task["event"]["kind"] == "stock_change",
        "coupon_expiry": task["event"]["kind"] == "coupon_expiry",
        "source_429_fixture": any(f[2] == 429 for f in spec.get("event", {}).get("faults", [])),
        "source_504_fixture": any(f[2] == 504 for f in spec.get("event", {}).get("faults", [])),
        "limited_t1_budget_fixture": task["t1_remaining_cap"] is not None,
        "retrieval_exclusion_D_feasible_C_empty": bool(gold["world_facts"][1]["feasible_d"])
        and not gold["world_facts"][1]["feasible_c"],
        "shared_evidence_annotated": any(tag.startswith("shared-") for tag in tags),
        "clarification": task["goal"] == "clarify",
        "protocol_control": task["goal"] == "protocol",
    }
    return {k for k, v in keys.items() if v}


def overhead(samples):
    def summarize(key):
        values = [v for r in samples if (v := key(r)) is not None]
        cuts = quantiles(values, n=100, method="inclusive") if len(values) > 1 else values * 99
        return {
            "n": len(values),
            "p50_ms": cuts[49] / 1e6 if cuts else None,
            "p95_ms": cuts[94] / 1e6 if cuts else None,
        }

    return {
        "wall": summarize(lambda r: r["wall_ns"]),
        "algorithm": summarize(lambda r: r["trace"]["runtime_ns"]),
        "instrumented_selector": summarize(lambda r: r.get("selector_ns")),
    }


def formal(formal_rows, data, meta, annotations, specs, fit):
    assert len(formal_rows) == 2160
    assert len({(r["cap"], r["policy"], r["task"]) for r in formal_rows}) == 2160
    slices = {k: subgroups(t, specs[k], annotations[k]) for k, t in data.items()}
    output, similarity, robust, mechanism = {}, {}, {}, {}
    registered = read(C / "results.json")["aggregate"]
    for cap in CAPS:
        subset = [r for r in formal_rows if r["cap"] == cap]
        keys = {(r["task"], r["policy"]): r for r in subset if not r["score"]["protocol"]}
        similarity[str(cap)] = {
            "n": sum(arm == "H" for _, arm in keys),
            "strict_success_agrees": all(
                r["score"]["success"] == keys[t, "F"]["score"]["success"]
                for (t, a), r in keys.items()
                if a == "H"
            ),
            "diffs": [
                {
                    "task": t,
                    "family": h["family"],
                    "H": comparable(h, "trace"),
                    "F": comparable(keys[t, "F"], "trace"),
                    "H_actions": [o["action"] for o in observations(h, "trace")],
                    "F_actions": [o["action"] for o in observations(keys[t, "F"], "trace")],
                }
                for (t, a), h in sorted(keys.items())
                if a == "H" and comparable(h, "trace") != comparable(keys[t, "F"], "trace")
            ],
            "dispatch_order_diff_tasks": sum(
                [
                    (
                        o["stage"],
                        o["action"]["tool"],
                        o["action"]["target"],
                        (o["action"]["basket"] or {}).get("items"),
                    )
                    for o in observations(h, "trace")
                ]
                != [
                    (
                        o["stage"],
                        o["action"]["tool"],
                        o["action"]["target"],
                        (o["action"]["basket"] or {}).get("items"),
                    )
                    for o in observations(keys[t, "F"], "trace")
                ]
                for (t, a), h in keys.items()
                if a == "H"
            ),
        }
        arm_rows = groups(subset, lambda r: r["policy"])
        output[str(cap)] = {}
        for arm, g in arm_rows.items():
            eligible = [r for r in g if not r["score"]["protocol"]]
            assert len(eligible) == 96 and len(g) == 108
            for r in g:
                assert (
                    sum(tool_cost(o["action"]["tool"]) for o in observations(r, "trace"))
                    == r["simulated_attempts"]
                    == cost(r, "trace")
                )
            output[str(cap)][arm] = {
                "cohort": stats(g, "trace"),
                "overhead": overhead(g),
                "failure_modes": dict(Counter(map(failure, g))),
                "tool_dispatch_counts": dict(
                    Counter(o["action"]["tool"] for r in eligible for o in observations(r, "trace"))
                ),
                "eligible_stage_admission_tools": breakdown(eligible),
            }
            archived = registered[str(cap)]["scores"][arm]
            fresh = output[str(cap)][arm]["cohort"]
            assert fresh["strict_success"] == archived["task_success_rate"]
            assert fresh["simulated_attempts_eligible"] == archived["cost_per_task"]["numerator"]
            assert fresh["verified_coverage"] == archived["verified_coverage"]
            assert fresh["false_verified"] == archived["false_verified_rate"]
        robust[str(cap)] = {
            subgroup: {
                arm: stats([r for r in g if subgroup in slices[r["task"]]], "trace")
                for arm, g in arm_rows.items()
            }
            for subgroup in sorted(set().union(*slices.values()))
        }
        robust[str(cap)]["fixed_strata"] = {
            st: {
                arm: stats(
                    [
                        r
                        for r in g
                        if not r["score"]["protocol"] and meta[r["family"]]["stratum"] == st
                    ],
                    "trace",
                )
                for arm, g in arm_rows.items()
            }
            for st in ("stable", "incomplete", "drift", "shared", "retrieval", "resources")
        }
        robust[str(cap)]["observed_failure_conditioned"] = {
            key: {
                arm: stats([r for r in g if predicate(r)], "trace") for arm, g in arm_rows.items()
            }
            for key, predicate in {
                "final_admission_no_claim": lambda r: (
                    bool(r["trace"]["final_admissions"]) and not r["score"]["claimed"]
                ),
                "observed_retryable_source_failure": lambda r: any(
                    o["code"] in {429, 504} for o in observations(r, "trace")
                ),
            }.items()
        }
        mechanism[str(cap)] = {}
        for arm in ("E-static", "E-adaptive"):
            events = [evt for r in arm_rows[arm] for evt in r.get("selection_trace", [])]
            mechanism[str(cap)][arm] = {
                "decisions": len(events),
                "selected_operations": dict(Counter(e["selected"][0] for e in events)),
                "nonempty_invalidation_field_entries": sum(
                    bool(e.get("invalidated_keys")) for e in events
                )
                if arm == "E-adaptive"
                else None,
                "rank_updates_recorded": sum(bool(e.get("shared_order_changed")) for e in events)
                if arm == "E-adaptive"
                else None,
                "scores_changed_entries": sum(bool(e.get("changed_scores")) for e in events)
                if arm == "E-adaptive"
                else None,
            }
    assert similarity.keys() == {"14", "7", "10", "100"}
    assert all(v["strict_success_agrees"] for v in similarity.values())
    assert [len(similarity[str(cap)]["diffs"]) for cap in CAPS] == [2, 0, 0, 3]
    assert output["14"]["H"]["tool_dispatch_counts"] == {
        "preview": 225,
        "detail": 185,
        "directory": 158,
        "stock": 102,
        "ingredients": 68,
    }
    assert output["14"]["E-adaptive"]["tool_dispatch_counts"] == {
        "preview": 259,
        "detail": 174,
        "directory": 158,
        "stock": 103,
        "ingredients": 68,
    }
    assert output["14"]["E-static"]["tool_dispatch_counts"]["preview"] == 259
    save("formal-reanalysis.json", output)
    save("hf-similarity.json", {"observed": similarity, "frozen_fit": fit})
    save(
        "robustness.json",
        {
            "design": "Declared facts and review tags define fixed overlapping subsets. Observed-failure slices are outcome-conditioned, purely descriptive.",
            "family_weighting": "Average within slice and family, then equally across families",
            "results": robust,
        },
    )
    save("mechanism-counts.json", mechanism)
    with (D / "dispatch-distribution.csv").open("w", encoding="utf8", newline="") as out:
        writer = csv.writer(out)
        writer.writerow(
            (
                "cap",
                "policy",
                "task",
                "family",
                "stratum",
                "terminal",
                "eligible",
                "stage",
                "tool",
                "admission_bound",
                "dispatches",
                "attempts",
            )
        )
        for r in formal_rows:
            for (stage, tool, final), n in sorted(
                Counter(
                    (o["stage"], o["action"]["tool"], bool(o["admission_id"]))
                    for o in observations(r, "trace")
                ).items()
            ):
                writer.writerow(
                    (
                        r["cap"],
                        r["policy"],
                        r["task"],
                        r["family"],
                        meta[r["family"]]["stratum"],
                        r["status"],
                        not r["score"]["protocol"],
                        stage,
                        tool,
                        final,
                        n,
                        n * tool_cost(tool),
                    )
                )
    sample = {
        f"b5-{name}-r1"
        for name in (
            "st15-equal-unavailable-variant",
            "dr10-common-flip",
            "sh07-share-coupon",
            "dr01-zero-at-pickup",
        )
    }
    selected = [
        r for r in formal_rows if r["cap"] == 14 and r["task"] in sample and r["policy"] in ARMS[:3]
    ]
    assert len(selected) == 12
    save(
        "representative-traces.json",
        {
            "raw_rows": selected,
            "reference_facts": {key: annotations[key] for key in sorted(sample)},
            "scope": "Post-hoc examples; no interventions or new policy calls",
        },
    )


def main():
    lock = audit_sources()
    D.mkdir(exist_ok=True)
    dev = read(ROOT / lock["artifacts"]["development"]["path"])
    ablations(
        rows(ROUTING / "runs.jsonl.gz"),
        rows(COMPONENT / "runs.jsonl.gz"),
        rows(COMPONENT / "shadow.jsonl.gz"),
        {t["taskId"]: t for t in dev["tasks"]},
    )
    data = read(SEAL / "held-out-grouped.json")
    specs = {f"b5-{s['id']}-r1": s for s in read(B / "scenarios.json")}
    fit = read(ROOT / lock["artifacts"]["comparators"]["path"])
    formal(
        rows(C / "raw.jsonl.gz"),
        {t["taskId"]: t for t in data["tasks"]},
        read(SEAL / "independent-dataset.json")["families"],
        read(B / "gold-annotations.json"),
        specs,
        fit,
    )
    paths = [
        *(p for parent in (ROUTING, COMPONENT) for p in parent.iterdir() if p.is_file()),
        *(
            C / name
            for name in (
                "01_completion_report.md",
                "results.json",
                "raw.jsonl.gz",
                "execution-manifest.json",
                "matrix-completeness.json",
                "supplemental-results.json",
                "representative-traces.json",
                "execution-attempts.jsonl",
                "resume-receipt.json",
                "regression-tests.xml",
            )
        ),
        SEAL / "held-out-grouped.json",
        SEAL / "independent-dataset.json",
        B / "scenarios.json",
        B / "gold-annotations.json",
        B / "offline-candidate-v2.zip",
        PHASE5 / "phase5c-review.zip",
        PHASE5 / "5a-readiness/candidate.json",
        ROOT / lock["artifacts"]["comparators"]["path"],
        ROOT / lock["artifacts"]["development"]["path"],
    ]
    save(
        "evidence-manifest.json",
        {
            "candidate": LOCK,
            "phase5c_run_id": RUN,
            "formal_raw_uncompressed_sha256": RAW,
            "new_held_out_policy_runs": 0,
            "new_development_policy_runs": 0,
            "live_requests": 0,
            "external_service_cost": 0,
            "source_paths_verified_in_escrow": 71,
            "artifact_refs_verified_in_escrow": 34,
            "phase5c_review_member_hashes_verified": 69,
            "archived_regression_tests_verified": 225,
            "dependency_lock": lock["dependencies"],
            "sources": [ref(p) for p in sorted(paths)],
        },
    )


if __name__ == "__main__":
    main()
