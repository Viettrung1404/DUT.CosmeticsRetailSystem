"""Read only product and review identifiers, title and comment from pinned sources."""

import csv
import io
import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

from annotation.g41b import ARCHIVE
from annotation.round2_data import SOURCE, sha
from scripts.audit import digest, root

HERE = Path(__file__).resolve().parent
HOME = root / "data" / "corpus-v1"
DOC = root.parent / "docs" / "beautybert" / "Corpus"
LAZ = root / "data/audit/lazada.json"
TIKI = root / "data/g41b/6.zip"
MATCH = re.compile(
    r"\b(dầu gội|son|lipice|dưỡng môi|lipstick|kem dưỡng|serum|sữa rửa mặt|tẩy trang|kem chống nắng|nước hoa|sữa tắm|body lotion|dưỡng thể|tinh chất|toner|kem trị|gel rửa mặt|dầu thơm|mặt nạ|kem nền|kẻ mắt|phấn phủ|mascara|kem body|sữa dưỡng|dưỡng da|chống nắng|tẩy tế bào|dầu dưỡng|kem ủ)\b"
)


def nfc(text):
    return unicodedata.normalize("NFC", (text or "").strip())


def products():
    if sha(LAZ) != SOURCE or sha(TIKI) != ARCHIVE:
        raise ValueError("Source snapshot changed")
    for i, row in enumerate(json.loads(LAZ.read_text(encoding="utf8"))):
        if i < 105 or i >= 210:
            yield (
                "L" + str(i),
                str(row["product_id"]),
                row["product_information"]["product_info"],
                [(str(v["review_id"]), nfc(v["comment"])) for v in row["reviews"]],
            )
    grouped = defaultdict(list)
    titles = {}
    with zipfile.ZipFile(TIKI) as z, z.open("labelled_dataset.csv") as f:
        reader = csv.reader(io.TextIOWrapper(f, encoding="utf8"))
        header = next(reader)
        if [header[i] for i in (0, 1, 2, 8)] != [
            "product_id",
            "name",
            "content",
            "review_id",
        ]:
            raise ValueError("source columns")
        for row in reader:
            pid = row[0]
            if pid not in titles:
                title = nfc(row[1]).lower()
                titles[pid] = title if MATCH.search(title) else ""
            if titles[pid] and len(nfc(row[2])) >= 15:
                grouped[pid].append((row[8], nfc(row[2])))
    for i, (pid, items) in enumerate(grouped.items()):
        yield "T" + str(i), "tiki:" + pid, titles[pid], items


def uid(code, pid, rid, text):
    raw = "tiki:" + rid if code.startswith("T") else SOURCE + pid + rid + text
    return digest(raw)[:20]


if __name__ == "__main__":
    HOME.mkdir(exist_ok=True, parents=True)
    rows = list(products())
    (HOME / "titles.json").write_text(
        json.dumps(
            {code: [pid, title[:120], len(items)] for code, pid, title, items in rows},
            ensure_ascii=False,
        ),
        encoding="utf8",
    )
    print(len(rows))
