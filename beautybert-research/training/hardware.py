"""P03 only. Synthetic sentences, no source reviews."""

import gc
import json
import platform
import random
import sys
import time
from pathlib import Path

import numpy as np
import peft
import psutil
import torch
import transformers
from peft import LoraConfig, get_peft_model
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from transformers import PhobertTokenizer, RobertaForSequenceClassification

root = Path(__file__).resolve().parents[1]
folder = root / "data/phobert"
seed = 42
torch.set_num_threads(4)
device = "cuda" if torch.cuda.is_available() else "cpu"
batch = 2
texts = [
    f"{a} {b}"
    for a in ["kem", "son", "dầu_gội", "sữa_tắm"]
    for b in ["thật tuyệt_vời", "rất tệ", "rất tốt", "quá tệ"]
]
labels = [1, 0, 1, 0] * 4
out = {
    "at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    "model": "wonrax/phobert-base-vietnamese-sentiment",
    "data": "16 synthetic, binary, technical only",
    "seed": seed,
    "python": platform.python_version(),
    "torch": torch.__version__,
    "cuda": torch.version.cuda,
    "transformers": transformers.__version__,
    "peft": peft.__version__,
    "gpu": torch.cuda.get_device_name() if device == "cuda" else None,
    "seq": 128,
    "batch": batch,
    "results": {},
}
proc = psutil.Process()
tok = PhobertTokenizer.from_pretrained(folder, local_files_only=True)


def sync():
    if device == "cuda":
        torch.cuda.synchronize()


def run(k):
    random.seed(seed)
    torch.manual_seed(seed)
    np.random.seed(seed)
    stats = out["results"][k] = {"status": "RUNNING"}
    if k == "H1":
        pipe = make_pipeline(TfidfVectorizer(), LogisticRegression(C=10))
        t = time.perf_counter()
        for _ in range(30):
            pipe.fit(texts, labels)
        rate = len(texts) * 30 / (time.perf_counter() - t)
        stats.update(
            accuracy=pipe.score(texts, labels),
            peak_alloc_mib=0,
            rows_s=rate,
            seconds_1k=1000 / rate,
        )
    else:
        if device == "cuda":
            torch.cuda.empty_cache()
            torch.cuda.reset_peak_memory_stats()
        base = RobertaForSequenceClassification.from_pretrained(
            folder, local_files_only=True, weights_only=True
        )
        model = base
        if k != "H2":
            base.requires_grad_(False)
            base.classifier.out_proj = torch.nn.Linear(768, 2)
            base.num_labels = 2
            base.config.problem_type = "single_label_classification"
            base.classifier.requires_grad_(True)
            if k == "H4":
                model = get_peft_model(
                    base,
                    LoraConfig(
                        r=8,
                        lora_alpha=16,
                        target_modules=["query", "value"],
                        modules_to_save=["classifier"],
                    ),
                )
            if k == "H5":
                base.roberta.encoder.layer[-1].requires_grad_(True)
        model.to(device)
        model.train(k != "H2")
        if k == "H3":
            base.roberta.eval()
        trainable = [p for p in model.parameters() if p.requires_grad]
        stats.update(trainable=sum(p.numel() for p in trainable) if k != "H2" else 0)
        inputs = tok(
            texts,
            padding="max_length",
            max_length=128,
            truncation=True,
            return_tensors="pt",
            return_token_type_ids=False,
        ).to(device)
        ys = torch.tensor(labels, device=device)
        if k != "H2":
            opt = torch.optim.AdamW(trainable, lr=2e-5 if k == "H5" else 0.0003)
        losses = []
        for epoch in range(3 if k != "H3" else 8):
            if epoch == 1:
                sync()
                t = time.perf_counter()
            for j in range(0, 16, batch):
                x = {a: v[j : j + batch] for a, v in inputs.items()}
                if k == "H2":
                    with torch.inference_mode():
                        assert torch.isfinite(model(**x).logits).all()
                else:
                    opt.zero_grad()
                    loss = model(**x, labels=ys[j : j + batch]).loss
                    loss.backward()
                    grad = torch.nn.utils.clip_grad_norm_(
                        trainable, 1.0, error_if_nonfinite=True
                    )
                    assert torch.isfinite(loss) and grad > 0
                    opt.step()
                    losses.append(loss.item())
        sync()
        rate = epoch * 16 / (time.perf_counter() - t)
        stats.update(
            rows_s=rate,
            seconds_1k=1000 / rate,
            peak_alloc_mib=torch.cuda.max_memory_allocated() / 2**20
            if device == "cuda"
            else 0,
            peak_reserved_mib=torch.cuda.max_memory_reserved() / 2**20
            if device == "cuda"
            else 0,
        )
        if losses:
            model.eval()
            with torch.inference_mode():
                logits = torch.cat(
                    [
                        model(**{a: v[j : j + batch] for a, v in inputs.items()}).logits
                        for j in range(0, 16, batch)
                    ]
                )
                stats.update(
                    first_loss=np.mean(losses[:8]),
                    last_loss=np.mean(losses[-8:]),
                    accuracy=(logits.argmax(1) == ys).float().mean().item(),
                )
                if k == "H3":
                    p = root / "experiments/head.pt"
                    p.parent.mkdir(exist_ok=True)
                    torch.save(base.classifier.state_dict(), p)
                    base.classifier.load_state_dict(torch.load(p, weights_only=True))
                    assert torch.allclose(
                        logits[:2],
                        model(**{a: v[:2] for a, v in inputs.items()}).logits,
                    )
                    stats["checkpoint"] = True
    stats.update(
        status="DONE",
        process_peak_rss_mib=getattr(
            proc.memory_info(), "peak_wset", proc.memory_info().rss
        )
        / 2**20,
    )


if __name__ == "__main__":
    dest = (
        root.parent
        / "docs/beautybert/evidence"
        / time.strftime("hardware-%Y%m%d-%H%M%S.json")
    )
    for k in sys.argv[1:] or ["H1", "H2", "H3", "H4", "H5"]:
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()
        if (
            k == "H5"
            and device == "cuda"
            and torch.cuda.mem_get_info()[0] < 1600 * 2**20
        ):
            out["results"][k] = {"status": "SKIP_MEMORY"}
        else:
            try:
                run(k)
            except Exception as e:
                out["results"][k].update(status="FAILED", error=str(e)[:350])
        dest.write_text(json.dumps(out, indent=2))
        print(k, out["results"][k], flush=True)
