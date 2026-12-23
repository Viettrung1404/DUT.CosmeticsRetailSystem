"""Fetch pinned public files only. Review sources are restricted to aggregate audit."""

import hashlib
import json
import shutil
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1] / "data"
model = "https://huggingface.co/wonrax/phobert-base-vietnamese-sentiment/resolve/9076a5896971b5d551588fe8a51c722c89731d36/"
urls = {
    f"phobert/{f}": model + f
    for f in ["config.json", "vocab.txt", "bpe.codes", "pytorch_model.bin"]
}
urls.update(
    {
        "audit/lip.csv": "https://raw.githubusercontent.com/linh222/Aspect-based-Sentiment-Analysis-for-Vietnamese-Reviews-about-Beauty-Product-on-E-commerce-Websites/2b71dc561578138f69d22f340f5dbe7068266e8b/data/full_data.csv",
        "audit/skin.csv": "https://huggingface.co/datasets/DucAnh204/vietnamese-skincare-reviews/resolve/70d04676fc37c58da644d1b6e9c3885777c59bee/raw_source/reviews_final_cleaned.csv?download=true",
    }
)
if __name__ == "__main__":
    records = {}
    for name, url in urls.items():
        p = root / name
        p.parent.mkdir(exist_ok=True, parents=True)
        if not p.exists():
            with (
                urlopen(url, timeout=100) as r,
                p.with_suffix(".part").open("wb") as out,
            ):
                shutil.copyfileobj(r, out)
                if r.headers.get("Content-Length"):
                    assert out.tell() == int(r.headers["Content-Length"])
            p.with_suffix(".part").replace(p)
        h = hashlib.sha256()
        with p.open("rb") as f:
            for b in iter(lambda: f.read(1048576), b""):
                h.update(b)
        records[name] = dict(url=url, bytes=p.stat().st_size, sha256=h.hexdigest())
        print(name, p.stat().st_size, flush=True)
    ref = root.parents[1] / "docs/beautybert/evidence/inputs.json"
    if json.loads(ref.read_bytes()) != records:
        raise ValueError("Frozen inputs changed. Inspect before using new data.")
