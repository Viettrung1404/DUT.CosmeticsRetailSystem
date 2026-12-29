"""Replay P09 B4 and vary only positive weighting. No pilot code changes."""

import json
import random
import time

import numpy as np

from evaluation.pilot import CLASSES, ROOT, bins, folds, truth, validate


def dataset():
    snap = (ROOT / "data/session.json").read_bytes()
    return validate(json.loads(snap)["rows"], exploratory_snapshot=snap)


def fit(x, z, y, power, seed=42):
    import torch
    from peft import LoraConfig, get_peft_model
    from pyvi import ViTokenizer
    from transformers import PhobertTokenizer, RobertaModel

    torch.manual_seed(seed)
    source = ROOT / "data/phobert"
    device = "cuda" if torch.cuda.is_available() else "cpu"
    encoder = RobertaModel.from_pretrained(
        source, add_pooling_layer=False, local_files_only=True, weights_only=True
    ).to(device)
    encoder.requires_grad_(False)
    tokenizer = PhobertTokenizer.from_pretrained(source, local_files_only=True)
    encoder = get_peft_model(
        encoder, LoraConfig(r=8, lora_alpha=16, target_modules=["query", "value"])
    )

    def embed(text):
        tokens = tokenizer(
            [ViTokenizer.tokenize(t) for t in text],
            max_length=128,
            padding=True,
            truncation=True,
            return_tensors="pt",
            return_token_type_ids=False,
        ).to(device)
        return (
            encoder(**tokens).last_hidden_state * tokens.attention_mask[:, :, None]
        ).sum(1) / tokens.attention_mask.sum(1, keepdim=True)

    head = torch.nn.Linear(768, len(CLASSES)).to(device)
    opt = torch.optim.AdamW(
        [
            dict(
                params=[p for p in encoder.parameters() if p.requires_grad], lr=0.0002
            ),
            dict(params=head.parameters(), lr=0.001),
        ]
    )
    pos = np.clip((len(y) - y.sum(0)) / np.maximum(1, y.sum(0)), 1, 15) ** power
    lossfn = torch.nn.BCEWithLogitsLoss(
        pos_weight=torch.tensor(pos, dtype=torch.float, device=device)
    )
    encoder.train()
    for _ in range(3):
        order = torch.randperm(len(x)).tolist()
        for i in range(0, len(order), 2):
            idx = order[i : i + 2]
            opt.zero_grad()
            loss = lossfn(
                head(embed([x[j] for j in idx])),
                torch.tensor(y[idx], dtype=torch.float, device=device),
            )
            loss.backward()
            torch.nn.utils.clip_grad_norm_(
                list(encoder.parameters()) + list(head.parameters()),
                1.0,
                error_if_nonfinite=True,
            )
            opt.step()
    encoder.eval()
    with torch.inference_mode():
        scores = (
            head(torch.cat([embed(z[j : j + 2]) for j in range(0, len(z), 2)]))
            .sigmoid()
            .cpu()
            .numpy()
        )
    scores[:, y.sum(0) == 0] = 0
    return scores


def main():
    from scripts.progress import verify_local

    verify_local()
    rows = dataset()
    y = bins([truth(r) for r in rows], CLASSES)
    dst = ROOT / "experiments/p10"
    dst.mkdir(parents=True, exist_ok=True)
    for power, name in [(1, "B4"), (0, "unit"), (0.5, "sqrt")]:
        pred = np.zeros_like(y, dtype=float)
        for i, (tr, te) in enumerate(folds(rows)):
            path = dst / f"{name}_{i}.npy"
            if not path.exists():
                start = time.perf_counter()
                train = random.Random(42).sample(list(tr), len(tr))
                scores = fit(
                    [rows[j]["text"] for j in train],
                    [rows[j]["text"] for j in te],
                    y[train],
                    power,
                )
                np.save(path, scores)
                print(name, i, round(time.perf_counter() - start, 2), flush=True)
            pred[te] = np.load(path)
        z = pred >= 0.5
        print(
            name,
            "TP FP FN",
            int((y * z).sum()),
            int(((1 - y) * z).sum()),
            int((y * (~z)).sum()),
            flush=True,
        )


if __name__ == "__main__":
    main()
