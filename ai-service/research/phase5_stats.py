"""Paired family estimates and development-only planning sensitivities."""

from collections import Counter, defaultdict
from math import ceil, comb, sqrt
from random import Random
from statistics import NormalDist, mean, quantiles, stdev


def samples_by_family(values, strata, seed, draws):
    groups = defaultdict(list)
    for family, value in sorted(values.items()):
        groups[strata[family]].append(value)
    if not groups or min(map(len, groups.values())) < 2:
        return
    random = Random(seed)
    for _ in range(draws):
        yield [value for group in groups.values() for value in random.choices(group, k=len(group))]


def ci95(samples):
    if len(samples) < 2 or min(samples) == max(samples):
        return None
    bounds = quantiles(samples, n=40, method="inclusive")
    return [bounds[0], bounds[-1]]


def family_effect(eligible, value, strata, protocol):
    per_family = defaultdict(list)
    for family, control, candidate in eligible:
        per_family[family].append(value(control) - value(candidate))
    pairs = {family: mean(values) for family, values in per_family.items()}
    return {
        "tasks": sum(map(len, per_family.values())),
        "families": len(pairs),
        "mean": mean(pairs.values()) if pairs else None,
        "ci95": ci95(
            [
                mean(draw)
                for draw in samples_by_family(
                    pairs, strata, protocol.bootstrap_seed, protocol.bootstrap_draws
                )
            ]
        ),
    }


def discordance(pairs):
    counts = Counter((bool(a), bool(b)) for a, b in pairs)
    control, candidate = counts[True, False], counts[False, True]
    n = control + candidate
    return {
        "both_succeed": counts[True, True],
        "both_fail": counts[False, False],
        "control_only": control,
        "candidate_only": candidate,
        "exact_mcnemar_p_zero_difference": (
            min(1.0, 2 * sum(comb(n, i) for i in range(min(control, candidate) + 1)) / (2**n))
            if counts
            else None
        ),
    }


def contrast(rows, reference, strata, representatives, protocol):
    by_task = defaultdict(dict)
    for row in rows:
        by_task[row["task"]][row["policy"]] = row
    eligible = [
        (arms[reference]["family"], arms[reference], arms["E-adaptive"])
        for arms in by_task.values()
        if not arms[reference]["score"]["protocol"]
    ]
    feasible = [p for p in eligible if p[1]["score"]["basket_task"] and p[1]["score"]["feasible"]]
    unknown = sum(r["simulated_attempts"] is None for _, *arms in eligible for r in arms)

    def cost(row):
        return row["simulated_attempts"]

    def success(row):
        return row["score"]["success"]

    def claimed(row):
        return row["score"]["claimed"]

    def valid_verified(row):
        return claimed(row) and row["score"]["valid"]

    cost_effect = family_effect(eligible, cost, strata, protocol) if not unknown else None
    lower, upper = defaultdict(list), defaultdict(list)
    if unknown:
        for family, h, e in eligible:
            h_cost, e_cost = cost(h), cost(e)
            lower[family].append(
                (0 if h_cost is None else h_cost) - (2 * e["cap"] if e_cost is None else e_cost)
            )
            upper[family].append(
                (2 * h["cap"] if h_cost is None else h_cost) - (0 if e_cost is None else e_cost)
            )
    ratios = paired_cost_per_success(eligible, strata, protocol) if not unknown else None
    return {
        "cost_H_or_static_minus_adaptive": cost_effect,
        "unknown_cost_rows": unknown,
        "cost_per_success_reference_minus_adaptive": ratios,
        "cost_mean_bounds_with_unknown": (
            [mean(map(mean, lower.values())), mean(map(mean, upper.values()))] if unknown else None
        ),
        "success_adaptive_minus_reference": family_effect(
            [(f, e, h) for f, h, e in eligible], success, strata, protocol
        ),
        "verified_coverage_adaptive_minus_reference": family_effect(
            [(f, e, h) for f, h, e in feasible], claimed, strata, protocol
        ),
        "valid_verified_coverage_adaptive_minus_reference": family_effect(
            [(f, e, h) for f, h, e in feasible], valid_verified, strata, protocol
        ),
        "representative_success_discordance": discordance(
            [(success(h), success(e)) for f, h, e in eligible if h["task"] == representatives[f]]
        ),
    }


def paired_cost_per_success(eligible, strata, protocol):
    families = defaultdict(lambda: [0, 0, 0, 0])
    for family, h, e in eligible:
        for index, value in enumerate(
            (
                h["simulated_attempts"],
                h["score"]["success"],
                e["simulated_attempts"],
                e["score"]["success"],
            )
        ):
            families[family][index] += value

    def difference(values):
        h_cost, h_success, e_cost, e_success = map(sum, zip(*values, strict=True))
        return h_cost / h_success - e_cost / e_success if h_success and e_success else None

    if not families:
        return None
    replicates = [
        difference(draw)
        for draw in samples_by_family(
            families, strata, protocol.bootstrap_seed, protocol.bootstrap_draws
        )
    ]
    undefined = replicates.count(None)
    return {
        "mean": difference(families.values()),
        "ci95": ci95(replicates) if not undefined else None,
        "bootstrap_draws": len(replicates),
        "undefined_bootstrap_draws": undefined,
    }


def planning(rows):
    """Normal-approximation sensitivity using archived development differences only."""
    families = defaultdict(list)
    for row in rows:
        if row["cap"] == 14 and not row["protocol"]:
            families[row["family"]].append(row)
    changes = [mean(r["attempts_saved"] for r in family) for family in families.values()]
    pilot_sd = stdev(changes)
    z = NormalDist().inv_cdf(0.975) + NormalDist().inv_cdf(0.8)
    center = mean(changes)
    residuals = [value - center for value in changes]
    random = Random(31)
    empirical = {}
    for n in (48, 96, 192):
        draws = [random.choices(residuals, k=n) for _ in range(4000)]
        critical = NormalDist().inv_cdf(0.975)
        bounds = [mean(draw) - critical * stdev(draw) / sqrt(n) for draw in draws]
        empirical[str(n)] = {
            str(gap): sum(bound + gap > 0 for bound in bounds) / len(bounds)
            for gap in (0.25, 0.5, 1.0)
        }
    return {
        "development_families": len(families),
        "development_mean": mean(changes),
        "development_sd": pilot_sd,
        "representative_discordance": discordance(
            [
                (r["control_success"], r["adaptive_success"])
                for family in families.values()
                for r in [min(family, key=lambda r: r["task"])]
            ]
        ),
        "cost_required_families": {
            str(sd): {str(gap): ceil((z * sd / gap) ** 2) for gap in (0.25, 0.5, 1.0)}
            for sd in (0.75, pilot_sd, 2.0)
        },
        "cost_gap_from_null_for_80pct_at_96": z * pilot_sd / sqrt(96),
        "empirical_residual_simulation": {
            "seed": 31,
            "draws": 4000,
            "method": "centered dev family differences plus true gap, normal critical value and draw SD",
            "power_by_n_and_gap_from_null": empirical,
        },
        "ni_required_eligible_families_at_true_zero_difference": {
            str(q): {str(margin): ceil(z**2 * q / margin**2) for margin in (0.02, 0.03, 0.05)}
            for q in (0.05, 0.10, 0.20, 0.35)
        },
        "zero_event_upper95_at_96": 1 - 0.05 ** (1 / 96),
        "zero_event_families_for_upper95_below_1pct": 299,
    }
