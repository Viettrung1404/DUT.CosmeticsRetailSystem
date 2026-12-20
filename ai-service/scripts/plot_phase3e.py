"""Render Phase 3E plots with matplotlib==3.10.8."""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
from matplotlib import pyplot as plt

RESULTS = (
    Path(__file__).resolve().parents[2] / "docs/ai-agent/03-baseline/3e-pilot-evaluation/results"
)


def read(name):
    return json.loads((RESULTS / name).read_text(encoding="utf8"))


def budget_plot():
    metrics = read("metrics.json")
    fig, axes = plt.subplots(1, 2, figsize=(9, 3.8), layout="constrained")
    caps = [7, 10, 14]
    for policy, marker, style in (("A", "o", "-"), ("F", "s", "-"), ("H", "x", "--")):
        rows = [metrics[f"B0-{policy}/{cap}"] for cap in caps]
        axes[0].plot(
            caps,
            [r["task_success_rate"]["numerator"] for r in rows],
            marker=marker,
            linestyle=style,
            label=policy,
        )
        axes[1].plot(
            caps,
            [r["simulated_request_cost"] for r in rows],
            marker=marker,
            linestyle=style,
            label=policy,
        )
    axes[0].set_ylabel("Successful tasks (out of 23)")
    axes[1].set_ylabel("Simulated requests (all 25 tasks)")
    for ax in axes:
        ax.set_xlabel("Logical tool cap")
        ax.set_xticks(caps)
        ax.grid(axis="y", alpha=0.25)
    axes[0].legend(title="Policy")
    fig.suptitle("Development pilot · B0 with gold slots")
    fig.savefig(RESULTS / "budget-sensitivity.png", dpi=180)
    plt.close(fig)


def power_plot():
    rows = [r for r in read("power.json") if r["endpoint"] == "paired_binary_noninferiority"]
    fig, ax = plt.subplots(figsize=(7, 4.1), layout="constrained")
    for margin, label in ((0.03, "3 pp margin"), (0.05, "5 pp margin")):
        series = [r for r in rows if r["margin"] == margin]
        ax.plot(
            [100 * r["discordance"] for r in series],
            [r["n80_normal"] for r in series],
            marker="o",
            label=label,
        )
    ax.axhline(96, color="gray", linestyle="--", label="96 evaluable families")
    ax.set_xlabel("Assumed rate of discordant pairs (%)")
    ax.set_ylabel("Evaluable families for 80% power")
    ax.set_title("Paired non-inferiority sensitivity · scenario assumptions")
    ax.set_xticks([2, 5, 10, 20])
    ax.grid(axis="y", alpha=0.25)
    ax.legend()
    fig.savefig(RESULTS / "sample-size-sensitivity.png", dpi=180)
    plt.close(fig)


if __name__ == "__main__":
    budget_plot()
    power_plot()
