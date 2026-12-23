"""Only lazada.json may feed local non-commercial pilot. Other sources aggregate only."""

import csv
import hashlib
import json
import re
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from pathlib import Path

root = Path(__file__).resolve().parents[1]
data = root / "data/audit"
docs = root.parent / "docs/beautybert/data-audit"
url = "https://huggingface.co/datasets/trucmtnguyen/multimodal-product-reviews-lazada/resolve/d8434afae9bce0592df10ae245e9850ac5182d59/health_beauty.json"
sha = "56ad36b571779a31431c10116bd981e53b6f2f4f5400cfc0c384b4df084f0dd7"


def norm(t):
    return " ".join(unicodedata.normalize("NFC", t).lower().split())


def key(t):
    return re.sub(r"[\W_]+", "", norm(t))


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


terms = {
    "mùi": r"mùi|thơm|hương|hắc|nồng",
    "giá": r"giá|đắt|rẻ|mắc|đáng tiền",
    "bao bì": r"vỏ|vòi|bao bì|thiết kế|nắp|đầu cọ",
    "cảm giác": r"mịn|mềm|nhẹ|bết|dính|khô|mướt|rít|bí",
    "phản ứng": r"kích ứng|ngứa|rát|nổi mụn|dị ứng|châm chích",
    "ẩm": r"dưỡng ẩm|cấp ẩm|giữ ẩm|đủ ẩm",
    "thấm": r"thấm|thẩm thấu",
    "màu": r"màu|tone|tông",
    "bám": r"lì|trôi|bám|lem",
    "tóc": r"rụng|gàu|tóc|da đầu",
    "sạch": r"sạch|bọt",
    "khen": r"tốt|đẹp|xịn|ưng|thích|tuyệt|hợp|hài lòng",
    "chê": r"quá tệ|không tốt|không thích|thất vọng|chán|không hợp|nhanh trôi|quá khô|không ưng|rất tệ",
    "dịch vụ": r"giao|ship|shop|đóng gói|vận chuyển|đóng hàng",
    "teencode": r"\b(k|ko|dc|đc|sp|mn|kcn|mk|mik|hok|khum)\b",
    "emoji": r"[\U0001F300-\U0001faff]",
    "dấu Việt": r"[àáạảãăâđêọơôưếốệớồềìịứừụù]",
}
pats = {k: re.compile(v) for k, v in terms.items()}
privacy = re.compile(
    r"@|https?://|(?:\d[\s.+\-]*){8}|zalo|facebook|tiktok|số điện thoại|địa chỉ|phường |quận |đường ",
    re.I,
)


class Audit:
    def __init__(self):
        self.count = Counter()
        self.stars = Counter()
        self.hits = Counter()
        self.sizes = []
        self.seen = set()
        self.ids = set()
        self.buckets = defaultdict(list)

    def add(self, t, product="", star="", full=False):
        self.count["total"] += 1
        if star:
            self.stars[star] += 1
        t = norm(t)
        k = key(t)
        if not k:
            return False
        if k in self.seen:
            self.count["duplicate"] += 1
            return False
        self.seen.add(k)
        # Exact first 20 folded characters, small edit distance by matching blocks.
        b = self.buckets[k[:20]]
        if len(k) >= 24 and any(
            abs(len(k) - len(x)) <= len(k) * 0.1
            and SequenceMatcher(None, k, x, autojunk=False).ratio() >= 0.93
            for x in b
        ):
            self.count["near"] += 1
            return False
        if len(k) >= 24 and len(b) < (50 if full else 4):
            b.append(k)
        self.sizes.append(len(t))
        tags = {n for n, p in pats.items() if p.search(t)}
        self.hits.update(tags)
        if "dịch vụ" in tags and not tags.intersection(list(terms)[:11]):
            self.count["service_proxy"] += 1
            return False
        if len(k) < 12 or privacy.search(t) or not re.search("[a-zà-ỹ]", t):
            return False
        self.count["candidate"] += 1
        for tag in ["khen", "chê"]:
            if tag in tags:
                self.count[tag] += 1
        if product:
            self.ids.add(product)
        return True

    def summary(self):
        s = sorted(self.sizes)
        return dict(
            self.count,
            ids=len(self.ids),
            stars=self.stars,
            unique=len(s),
            signals=self.hits,
            chars_p50_p95=[s[int(len(s) * p)] for p in [0.5, 0.95]] if s else [],
        )


def domain(i, n):
    if i <= 102 and "dầu gội" in n and "chấy" not in n:
        return "hair"
    if (
        210 <= i <= 311
        and i not in [243, 248, 263, 294, 303, 306, 308]
        and re.search(r"\bson\b|lipstick|lip glaze", n)
    ):
        return "makeup"
    if 313 <= i <= 417 and re.search(
        r"serum|kem dưỡng|tinh chất|chống nắng|toner|nước hoa hồng|kem nám|kem mụn|tẩy trang",
        n,
    ):
        return "skin"
    if "dưỡng thể" in n or "sữa tắm" in n or "kem body" in n:
        return "body"
    if "nước hoa" in n and "nước hoa hồng" not in n:
        return "scent"


def lazada():
    path = data / "lazada.json"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(urllib.request.urlopen(url, timeout=60).read())
    assert hashlib.sha256(path.read_bytes()).hexdigest() == sha
    arr = json.loads(path.read_bytes())
    stats = defaultdict(Audit)
    pool = []
    used = set()
    for i, x in enumerate(arr):
        product = x["product_id"]
        n = norm(x["product_information"]["product_info"][:130])
        g = domain(i, n)
        if not g:
            continue
        for r in x["reviews"]:
            t = unicodedata.normalize("NFC", r["comment"] or "").strip()
            if not stats[g].add(t, product, full=True) or key(t) in used:
                continue
            used.add(key(t))
            if g in ("skin", "makeup", "hair"):
                pool.append(
                    dict(
                        id=digest(sha + str(product) + str(r["review_id"]) + t)[:20],
                        product=product,
                        group=g,
                        index=i,
                        text=t,
                    )
                )
    assert len({r["id"] for r in pool}) == len(pool)
    (root / "data/pool.json").write_text(
        json.dumps(pool, ensure_ascii=False), encoding="utf8"
    )
    return dict(
        sha256=sha,
        url=url,
        products=len(arr),
        reviews=sum(len(x["reviews"]) for x in arr),
        groups={g: a.summary() for g, a in stats.items()},
        pool=Counter(x["group"] for x in pool),
    )


if __name__ == "__main__":
    info = lazada()
    for g, x in info["groups"].items():
        print(g, x["candidate"], x["ids"], x["khen"], x.get("chê"), flush=True)
    (docs / "lazada.json").write_text(
        json.dumps(info, indent=2, ensure_ascii=False), encoding="utf8"
    )
    for name in ["lip", "skin"]:
        a = Audit()
        with (data / (name + ".csv")).open(encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                a.add(
                    row.get("comment", row.get("data", "")),
                    row.get("item_id", ""),
                    row.get("rating_star", ""),
                )
        (docs / (name + ".json")).write_text(
            json.dumps(a.summary(), indent=2, ensure_ascii=False), encoding="utf8"
        )
        del a
