"""Render a standalone SVG from the audited formal aggregate."""

import html
import json
import sys
from collections import Counter
from itertools import pairwise
from pathlib import Path

ARMS = ("H", "E-adaptive", "E-static", "A", "F")
CAPS = (7, 10, 14, 100)
COLORS = ("#14645c", "#b64928", "#7a4c99", "#27679e", "#787238")


def main(directory):
    results = json.loads((directory / "results.json").read_bytes())
    scores = results["aggregate"]
    points = results["additional"]["14"]["comparisons"]["H"]["detail"]["family_means"]
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="1170" viewBox="0 0 1320 1170" role="img" aria-labelledby="title desc">',
        '<title id="title">GlowUp Phase 5C formal verification policy evaluation</title>',
        '<desc id="desc">Cost quality scatter, family paired differences, cap sensitivity, verified coverage, and terminal outcomes.</desc>',
        '<rect width="1320" height="1170" fill="#f5f6f8"/>',
        "<style>text{font-family:Arial,sans-serif;fill:#172239}.head{font-size:24px;font-weight:bold}.section{font-size:18px;font-weight:bold}.axis{font-size:13px}.label{font-size:14px}</style>",
    ]

    def text(x, y, content, cls="label", anchor="start"):
        parts.append(
            f'<text x="{x}" y="{y}" class="{cls}" text-anchor="{anchor}">{html.escape(str(content))}</text>'
        )

    def line(x1, y1, x2, y2, color="#cad1dc", width=1):
        parts.append(
            f'<path d="M{x1},{y1} L{x2},{y2}" stroke="{color}" stroke-width="{width}" fill="none"/>'
        )

    def rect(x, y, w, h, fill):
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}"/>')

    def circle(x, y, r, color):
        parts.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{color}"/>')

    text(34, 38, "GlowUp Phase 5C · Offline Block V", "head")
    for i, arm in enumerate(ARMS):
        circle(43 + 145 * i, 70, 6, COLORS[i])
        text(55 + 145 * i, 75, arm)
    panels = ((34, 105), (680, 105), (34, 463), (680, 463))
    for x, y in panels:
        rect(x, y, 606, 324, "white")

    text(52, 135, "Cap 14 · Cost versus strict task success", "section")
    text(698, 135, "Cap 14 · H minus E-adaptive within families", "section")
    text(52, 493, "Resource caps · Eligible simulated attempts / task", "section")
    text(698, 493, "Resource caps · Verified coverage on feasible tasks", "section")
    for x, y in panels:
        line(x + 61, y + 258, x + 564, y + 258)
        line(x + 61, y + 52, x + 61, y + 258)

    def value(cap, arm, metric):
        return scores[str(cap)]["scores"][arm][metric]["value"]

    cost = [value(14, a, "cost_per_task") for a in ARMS]
    success = [value(14, a, "task_success_rate") for a in ARMS]
    x0, y0 = 95, 363
    scale_cost = max(cost) * 1.1
    for j in range(6):
        y = y0 - j * 40
        line(x0, y, x0 + 500, y)
        text(x0 - 9, y + 4, f"{20 * j}%", "axis", "end")
    for i, a in enumerate(ARMS):
        circle(x0 + 500 * cost[i] / scale_cost, y0 - 200 * success[i], 8, COLORS[i])
        text(115 + 98 * i, 391, f"{a}: {cost[i]:.2f}", "axis", "middle")
    text(95, 415, "X shows attempts/task. Y shows strict success on eligible tasks.", "axis")

    b = Counter(points.values())
    slots = sorted(b)
    width = 490 / len(slots)
    for i, v in enumerate(slots):
        h = 179 * b[v] / max(b.values())
        x = 745 + i * width
        rect(
            x + 2,
            363 - h,
            max(2, width - 4),
            h,
            "#14645c" if v > 0 else "#b64928" if v < 0 else "#969baa",
        )
        if len(slots) < 22 or i % 2 == 0:
            text(x + width / 2, 382, f"{v:g}", "axis", "middle")
        if len(slots) < 22:
            text(x + width / 2, 358 - h, b[v], "axis", "middle")
    text(743, 415, "Positive values mean fewer simulated attempts for E-adaptive.", "axis")

    for panel, metric in ((2, "cost_per_task"), (3, "verified_coverage")):
        x, y = panels[panel]
        top = max(value(c, a, metric) for c in CAPS for a in ARMS) * 1.1 if panel == 2 else 1
        for j in range(5):
            pos = y + 258 - j * 50
            line(x + 61, pos, x + 564, pos)
            tick = f"{top * j / 4:.1f}" if panel == 2 else f"{25 * j}%"
            text(x + 51, pos + 4, tick, "axis", "end")
        for i, cap in enumerate(CAPS):
            text(
                x + 110 + 140 * i,
                y + 284,
                str(cap) + (" (diagnostic)" if cap == 100 else ""),
                "axis",
                "middle",
            )
        for i, arm in enumerate(ARMS):
            dots = [
                (x + 110 + 140 * j, y + 258 - 200 * value(c, arm, metric) / top)
                for j, c in enumerate(CAPS)
            ]
            for left, right in pairwise(dots):
                line(*left, *right, COLORS[i], 2)
            for xx, yy in dots:
                circle(xx, yy, 4, COLORS[i])

    rect(34, 805, 1252, 337, "white")
    text(53, 836, "Cap 14 · Terminal distribution across all 108 rows per policy", "section")
    terms = sorted({k for arm in ARMS for k in scores["14"]["scores"][arm]["terminations"]})
    palette = (
        "#555f7b",
        "#9b624f",
        "#9b4135",
        "#797896",
        "#396381",
        "#c8a558",
        "#c1ccd6",
        "#5b8861",
        "#2a6967",
        "#917891",
    )
    for i, arm in enumerate(ARMS):
        y = 864 + 42 * i
        text(54, y + 16, arm)
        x = 162
        for j, status in enumerate(terms):
            v = scores["14"]["scores"][arm]["terminations"].get(status, 0)
            if v:
                w = 1070 * v / 108
                rect(x, y, w, 24, palette[j])
                if w > 22:
                    text(x + w / 2, y + 17, v, "axis", "middle")
                x += w
    for j, label in enumerate(terms):
        x, y = 57 + 300 * (j % 4), 1087 + 20 * (j // 4)
        rect(x, y - 10, 11, 11, palette[j])
        text(x + 15, y, label, "axis")
    parts.append("</svg>")
    (directory / "block-v-charts.svg").write_text("\n".join(parts) + "\n", encoding="utf8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
