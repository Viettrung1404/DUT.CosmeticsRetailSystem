"""Draw Phase 5D evidence panels from the read-only aggregates."""

from html import escape
from itertools import pairwise

from analyze import ARMS, D, read

COLORS = ("#116c61", "#b34b2d", "#6d4e9c", "#31699a", "#746a35")


def main():
    a = read(D / "ablations.json")
    data = read(D / "formal-reanalysis.json")
    m = read(D / "mechanism-counts.json")
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1380 1040" width="1380" height="1040" role="img">',
        "<title>GlowUp Phase 5D evidence</title>",
        "<style>text{font-family:Arial,sans-serif;fill:#22324c}.headline{font-weight:bold;font-size:25px}.title{font-weight:bold;font-size:18px}.small{font-size:13px}</style>",
    ]

    def rect(x, y, w, h, fill):
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}"/>')

    def text(x, y, value, cls="small"):
        parts.append(f'<text x="{x}" y="{y}" class="{cls}">{escape(str(value))}</text>')

    def bar(x, y, value, baseline, fill):
        rect(x, y, 255 * value / baseline, 12, fill)

    def line(x1, y1, x2, y2, color):
        parts.append(
            f'<line x1="{x1}" x2="{x2}" y1="{y1}" y2="{y2}" stroke="{color}" stroke-width="2"/>'
        )

    def dot(x, y, color):
        parts.append(f'<circle cx="{x}" cy="{y}" r="5" fill="{color}"/>')

    rect(0, 0, 1380, 1040, "#f1f4f8")
    text(28, 36, "GlowUp Phase 5D · Ablation and robustness", "headline")
    for i, arm in enumerate(ARMS):
        rect(30 + 138 * i, 51, 10, 10, COLORS[i])
        text(46 + 138 * i, 61, arm)
    panels = [(28, 83), (700, 83), (28, 407), (700, 407), (28, 731), (700, 731)]
    titles = (
        "Development Block A · Strict successes / 23",
        "Formal cap 14 · Eligible tool dispatches",
        "Formal cap 14 · Cost versus strict success",
        "Formal caps · Verified coverage / 64 feasible tasks",
        "Mechanism · T1 preview breakdown at cap 14",
        "Mechanism · M1 selected operations at cap 14",
    )
    for (x, y), title in zip(panels, titles, strict=True):
        rect(x, y, 652, 292, "white")
        text(x + 16, y + 30, title, "title")
    x, y = panels[0]
    for i, (arm, v) in enumerate(a["components"].items()):
        pos = y + 53 + 26 * i
        n = v["strict_success"]["numerator"]
        text(x + 17, pos + 10, arm)
        bar(x + 175, pos, n, 23, "#376e9c" if arm != "solver-off" else "#a84837")
        text(x + 464, pos + 10, f"{n}/23 · {v['simulated_attempts_all']} attempts incl. controls")

    x, y = panels[1]
    for j, tool in enumerate(("preview", "detail", "directory", "stock", "ingredients")):
        text(x + 17, y + 62 + 42 * j, tool)
        for i, arm in enumerate(ARMS):
            n = data["14"][arm]["tool_dispatch_counts"].get(tool, 0)
            yy = y + 49 + j * 42 + 5 * i
            rect(x + 145, yy, 430 * n / 280, 4, COLORS[i])
        if tool == "preview":
            text(x + 22, y + 79, "H 225 · E-adaptive/E-static 259")

    x, y = panels[2]
    line(x + 75, y + 229, x + 576, y + 229, "#bcc8d6")
    line(x + 75, y + 57, x + 75, y + 229, "#bcc8d6")
    for j in range(6):
        yy = y + 229 - j * 32
        line(x + 75, yy, x + 576, yy, "#e0e6ed")
        text(x + 24, yy + 4, f"{j * 10}%")
    for i, arm in enumerate(ARMS):
        c = data["14"][arm]["cohort"]
        xx = x + 76 + ((c["simulated_attempts_eligible"] / 96) - 9.8) * 237
        yy = y + 229 - 320 * c["strict_success"]["value"]
        dot(xx, yy, COLORS[i])
        text(x + 90 + 108 * i, y + 259, f"{arm}: {c['simulated_attempts_eligible'] / 96:.2f}")
    text(x + 75, y + 279, "X: simulated attempts per eligible task. Y: strict task success.")

    x, y = panels[3]
    caps = (7, 10, 14, 100)
    for j, cap in enumerate(caps):
        text(x + 100 + j * 145, y + 263, f"{cap}" + (" diagnostic" if cap == 100 else ""))
    for i, arm in enumerate(ARMS):
        pts = [
            (
                x + 110 + 145 * j,
                y + 225 - 245 * data[str(cap)][arm]["cohort"]["verified_coverage"]["value"],
            )
            for j, cap in enumerate(caps)
        ]
        for p, q in pairwise(pts):
            line(*p, *q, COLORS[i])
        for xx, yy in pts:
            dot(xx, yy, COLORS[i])
    text(x + 95, y + 279, "Coverage uses 64 feasible tasks at each cap.")

    x, y = panels[4]
    for j, stage in enumerate(("T1/not_final_bound/preview", "T1/final_bound/preview")):
        text(x + 17, y + 53 + j * 110, stage.replace("/", " · "))
        for i, arm in enumerate(ARMS[:3]):
            n = data["14"][arm]["eligible_stage_admission_tools"][stage]["dispatches"]
            yy = y + 66 + j * 110 + i * 19
            text(x + 17, yy + 11, arm)
            bar(x + 130, yy, n, 225, COLORS[i])
            text(x + 403, yy + 10, n)
    text(x + 17, y + 276, "Each preview dispatch accounts for two simulated attempts.")

    x, y = panels[5]
    for j, tool in enumerate(("preview", "detail", "ingredients", "stock")):
        text(x + 17, y + 65 + j * 49, tool)
        for i, arm in enumerate(("E-static", "E-adaptive")):
            n = m["14"][arm]["selected_operations"][tool]
            yy = y + 54 + j * 49 + i * 15
            bar(x + 170, yy, n, 225, COLORS[2 - i])
            text(x + 435, yy + 10, n)
    text(x + 17, y + 274, "388 decisions per selector; E-adaptive changed order at 22 entries.")
    parts.append("</svg>")
    (D / "phase5d-charts.svg").write_text("\n".join(parts) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
