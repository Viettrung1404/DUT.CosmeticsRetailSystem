"""Controlled word supervision with/without auxiliary losses and LoRA."""

import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from evaluation.evidence import pool
from evaluation.g3 import LOCAL, ROOT, inputs, save, splits, targets
from scripts.progress import verify_local

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


def tokenize(data):
    from pyvi import ViTokenizer
    from transformers import PhobertTokenizer

    tok = PhobertTokenizer.from_pretrained(ROOT / "data/phobert", local_files_only=True)
    ids = []
    mat = []
    for i, text in enumerate(data["texts"]):
        seg = ViTokenizer.tokenize(text)
        pieces = tok(seg, max_length=128, truncation=True)["input_ids"]
        weights = np.zeros(((data["spans"][:, 0] == i).sum(), len(pieces)), np.float32)
        pos = 1
        for j, w in enumerate(seg.split()):
            if pos >= len(pieces) - 1:
                break
            end = min(pos + len(tok.tokenize(w)), len(pieces) - 1)
            weights[j, pos:end] = 1 / (end - pos)
            pos = end
        np.testing.assert_allclose(weights.sum(1), 1, atol=1e-6)
        ids.append(torch.tensor(pieces))
        mat.append(torch.tensor(weights))
    return ids, mat, tok.pad_token_id


def encoder():
    from peft import LoraConfig, get_peft_model
    from transformers import RobertaModel

    base = RobertaModel.from_pretrained(
        ROOT / "data/phobert",
        add_pooling_layer=False,
        local_files_only=True,
        weights_only=True,
    )
    base.encoder.layer = base.encoder.layer[:6]
    base.config.num_hidden_layers = 6
    base.requires_grad_(False)
    model = get_peft_model(
        base, LoraConfig(r=8, lora_alpha=16, target_modules=["query", "value"])
    ).to(DEVICE)
    # Frozen dropout for comparable hidden features. Gradients still reach the adapters.
    model.eval()
    return model


def live_features(model, packed, idx):
    ids, mat, pad = packed
    x = nn.utils.rnn.pad_sequence(
        [ids[i] for i in idx], batch_first=True, padding_value=pad
    ).to(DEVICE)
    weights = torch.stack(
        [
            F.pad(
                mat[i],
                (
                    0,
                    x.shape[1] - mat[i].shape[1],
                    0,
                    max(len(mat[k]) for k in idx) - len(mat[i]),
                ),
            )
            for i in idx
        ]
    ).to(DEVICE)
    h = model(input_ids=x, attention_mask=(x != pad).long()).last_hidden_state
    return torch.cat([v[: len(mat[i])] for i, v in zip(idx, weights @ h)])


def run(data, train, te, packed, mode):
    tr = np.array(list(train))
    spans = data["spans"]
    ids = [np.flatnonzero(spans[:, 0] == i) for i in range(len(data["texts"]))]
    ti = np.concatenate([ids[i] for i in tr])
    gold = targets(spans[ti], train)
    device = DEVICE
    if device == "cuda":
        torch.cuda.reset_peak_memory_stats()
    x = torch.tensor(data["word6"], device=device)
    center = x[ti].mean(0)
    y = torch.zeros((len(spans), 42), device=device)
    y[ti] = torch.tensor(gold, device=device)
    freq = y[ti].reshape(-1, 14, 3).amax(1).sum(0).clamp(min=1)
    class_w = (freq.max() / freq).sqrt()
    torch.manual_seed(42)
    model = encoder() if mode == "lora" else None
    torch.manual_seed(42)
    head = nn.Sequential(
        nn.LayerNorm(768),
        nn.Linear(768, 128),
        nn.GELU(),
        nn.Dropout(0.15),
        nn.Linear(128, 61),
    ).to(device)
    params = [dict(params=head.parameters(), lr=0.003)]
    if model:
        params.append(
            dict(params=[p for p in model.parameters() if p.requires_grad], lr=0.0002)
        )
        with torch.no_grad():
            test = tr[:4]
            np.testing.assert_allclose(
                live_features(model, packed, test).cpu().numpy(),
                data["word6"][np.concatenate([ids[i] for i in test])],
                atol=0.002,
                rtol=0.001,
            )
    opt = torch.optim.AdamW(params)

    def batch(idx):
        ix = np.concatenate([ids[i] for i in idx])
        h = live_features(model, packed, idx) if model else x[ix]
        return head(h - center), ix

    rng = np.random.default_rng(42)
    history = []
    adapter_grad = False
    for epoch in range(5):
        losses = []
        order = rng.permutation(tr)
        for j in range(0, len(tr), 4):
            idx = order[j : j + 4]
            opt.zero_grad()
            out, ix = batch(idx)
            z = y[ix]
            aspect = z.reshape(-1, 14, 3).amax(2)
            sent = z.reshape(-1, 14, 3).amax(1)
            evidence = aspect.amax(1)
            loss = F.binary_cross_entropy_with_logits(
                out[:, :42], z, pos_weight=10 * class_w.repeat(14)
            )
            if mode != "single":
                loss = loss + 0.4 * F.binary_cross_entropy_with_logits(
                    out[:, 42:56], aspect, pos_weight=z.new_tensor(6.0)
                )
                loss = loss + 0.1 * F.binary_cross_entropy_with_logits(
                    out[:, 59], evidence
                )
                loss = (
                    loss
                    + 0.08
                    * (
                        F.cross_entropy(
                            out[:, 56:59], sent, reduction="none", weight=class_w
                        )
                        * evidence
                    ).mean()
                )
                groups = [len(ids[i]) for i in idx]
                rel = torch.stack([s.mean() for s in out[:, 60].split(groups)])
                loss = loss + 0.04 * F.binary_cross_entropy_with_logits(
                    rel, torch.stack([s.max() for s in evidence.split(groups)])
                )
            loss.backward()
            nn.utils.clip_grad_norm_(
                [p for g in opt.param_groups for p in g["params"]],
                1,
                error_if_nonfinite=True,
            )
            if model and not adapter_grad:
                adapter_grad = any(
                    p.grad is not None and p.grad.abs().max().item() > 0
                    for p in model.parameters()
                )
            opt.step()
            losses.append(float(loss.detach()))
        history.append(float(np.mean(losses)))
    if model and not adapter_grad:
        raise ValueError("No adapter gradient")
    head.eval()
    with torch.inference_mode():
        values = []
        owners = []
        for j in range(0, len(te), 4):
            out, ix = batch(te[j : j + 4])
            values.append(out)
            owners.extend(spans[ix, 0])
        out = torch.cat(values)
        direct = out[:, :42].sigmoid()
        scores = {mode: pool(direct.cpu().numpy(), owners, te)}
        if mode != "single":
            joint = (
                out[:, 42:56].sigmoid()[:, :, None]
                * out[:, 56:59].softmax(1)[:, None, :]
            )
            scores[mode + "_joint"] = pool(
                ((direct + joint.flatten(1)) / 2).cpu().numpy(), owners, te
            )
    return scores, dict(
        loss=history,
        adapter_grad=adapter_grad,
        peak_mib=torch.cuda.max_memory_allocated() / 2**20
        if device == "cuda"
        else None,
    )


def main():
    verify_local()
    rows, data, _ = inputs()
    packed = tokenize(data)
    logs = {}
    for name, tr, te in splits(rows):
        dest = LOCAL / f"neural_{name}.npz"
        log = dest.with_suffix(".json")
        if dest.exists() and log.exists():
            import json

            logs[name] = json.loads(log.read_bytes())
            continue
        scores = {}
        logs[name] = {}
        for mode in ["single", "multi", "lora"]:
            start = time.perf_counter()
            out, stats = run(data, {i: rows[i] for i in tr}, te, packed, mode)
            scores.update(out)
            stats["seconds"] = round(time.perf_counter() - start, 3)
            logs[name][mode] = stats
        np.savez(dest, te=te, tr=tr, **scores)
        save(log, logs[name])
        print(name, logs[name]["lora"], flush=True)
    save(LOCAL / "neural.json", logs)


if __name__ == "__main__":
    main()
