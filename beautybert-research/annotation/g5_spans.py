"""Compact manual coding of numbered clauses. No model suggestions."""

import re
import sys

from annotation.g5 import DATA, DOC, checked, frozen, locked, parse_tags, sha, subset

SHORT = dict(
    zip(
        "psbfrchladekty",
        [
            "price",
            "scent",
            "pack",
            "feel",
            "reaction",
            "clean",
            "scalp",
            "loss",
            "absorb",
            "moisture",
            "effect",
            "color",
            "lasting",
            "apply",
        ],
    )
)


def chunks(text):
    return [m[0].strip() for m in re.finditer(r"[^,.;!?\n…|@]+", text) if m[0].strip()]


def show(name, start, stop):
    frozen()
    for i, r in enumerate(subset(name)[start:stop], start):
        print(
            i,
            r["group"][0],
            "".join(str(j) + ":" + c + " " for j, c in enumerate(chunks(r["text"]))),
        )


def render(r, code):
    if code in ("x", "n", "v"):
        return {"x": "hard", "n": "none", "v": "service"}[code]
    clauses = chunks(r["text"])
    out = []
    for item in code.split():
        item, _, phrase = item.partition(":")
        match = re.fullmatch(r"([a-z])([-+0])(\d+)(~?)", item)
        if not match:
            raise ValueError("bad clause code")
        a, c, index, implicit = match.groups()
        fragment = clauses[int(index)]
        if phrase:
            phrase = phrase.replace("_", " ")
            if phrase not in fragment:
                raise ValueError("phrase outside clause")
            fragment = phrase
        offset = 0
        for word in clauses[: int(index)]:
            offset = r["text"].index(word, offset) + len(word)
        start = r["text"].index(fragment, offset)
        pattern = r"\s+".join(map(re.escape, fragment.split()))
        matches = list(re.finditer(pattern, r["text"]))
        occurrence = next(j for j, m in enumerate(matches, 1) if m.start() == start)
        out.append(SHORT[a] + c + implicit + fragment + "@" + str(occurrence))
    spec = "|".join(out)
    checked(r, parse_tags(r["text"], spec)["tags"])
    return spec


def compile_spans(name):
    frozen()
    rows = subset(name)
    inp = DATA / (name + ".clauses")
    lines = inp.read_text(encoding="utf8").splitlines()
    specs = []
    errors = []
    for i, line in enumerate(lines):
        try:
            j, code = line.strip().split(" ", 1)
            if int(j) != i:
                raise ValueError("order")
            specs.append(f"{i} " + render(rows[i], code))
        except (ValueError, KeyError, IndexError, StopIteration) as e:
            errors.append((i, str(e)))
    if errors:
        raise ValueError(errors)
    print(name, len(lines), "/", len(rows))
    if len(lines) == len(rows):
        dest = DATA / (name + ".txt")
        contents = "\n".join(specs) + "\n"
        if dest.exists() and dest.read_text(encoding="utf8") != contents:
            raise ValueError("locked")
        if not dest.exists():
            dest.write_text(contents, encoding="utf8")
        locked(
            DOC / (name + "_source.json"),
            {
                "clauses": sha(inp),
                "spec": sha(dest),
                "keys": SHORT,
                "method": "codex manually selected text clauses without predictions",
            },
        )


if __name__ == "__main__":
    if len(sys.argv) > 2:
        show(sys.argv[1], int(sys.argv[2]), int(sys.argv[3]))
    else:
        compile_spans(sys.argv[1])
