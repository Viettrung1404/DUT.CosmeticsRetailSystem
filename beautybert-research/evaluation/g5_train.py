"""P18. Query attention per aspect with an optional supervised alignment loss."""

import time, os
from pathlib import Path
import numpy as np
import psutil
import torch
from torch import nn
from torch.nn import functional as F
from annotation.g5 import DOC, EXP, training, subset, sha, locked, load, nonoverlap
from evaluation.g5_base import read
from evaluation.evidence import targets, eligible
from evaluation.resplit_base import partitions
from evaluation.pilot import CLASSES, truth, bins

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
MODES = ("max", "attention", "evidence")
SEEDS = (42, 17, 97)
EPOCHS = 10
BATCH = 64
WIDTH = 96


class BeautyHead(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.project = nn.Sequential(
            nn.LayerNorm(width), nn.Linear(width, WIDTH), nn.GELU(), nn.Dropout(0.15)
        )
        self.query = nn.Linear(WIDTH, 14)
        self.pair = nn.Linear(WIDTH, 42)
        self.shared = nn.Linear(WIDTH, 3, bias=False)

    def forward(self, h, valid, mode):
        x = self.project(h)
        a = self.query(x).masked_fill(~valid[:, :, None], -1e4)
        weights = a.softmax(1)
        logits = self.pair(x).view(*h.shape[:2], 14, 3) + self.shared(x).unsqueeze(2)
        tokens = logits.masked_fill(~valid[:, :, None, None], -1e4)
        peak = tokens.amax(1)
        # Attention pools three context-dependent logits per aspect.
        local = peak if mode == "max" else (weights.unsqueeze(3) * tokens).sum(1)
        return local.flatten(1), tokens.flatten(2), a, weights


def objective(outputs, valid, allowed, ref, tok, mode):
    pred, word, a, _ = outputs
    weights = ref.new_tensor([1.0, 1.8, 2.2]).repeat(14)
    b = F.binary_cross_entropy_with_logits

    def masked(loss, mask):
        return (loss * mask).sum() / mask.sum().clamp_min(1)

    main = masked(b(pred, ref, pos_weight=weights * 4, reduction="none"), allowed)
    evidence = masked(
        b(word, tok, pos_weight=weights * 18, reduction="none"),
        valid[:, :, None] & allowed[:, None, :],
    )
    aspect = tok.view(*tok.shape[:2], 14, 3).amax(3)
    align = -(
        aspect / aspect.sum(1, keepdim=True).clamp_min(1) * a.log_softmax(1)
    ).sum() / aspect.amax(1).sum().clamp_min(1)
    return main + 0.55 * evidence + (0.18 * align if mode == "evidence" else 0.0)


def schedule(rows, n, total):
    for seed in (42, 137):
        for key, tr, te in partitions(rows, seed):
            yield str(seed) + "_" + key, np.r_[tr, np.arange(len(rows), n)], te
    yield "external", np.arange(n), np.arange(n, total)


def tensors(f, train, rows):
    owner = f["spans"][:, 0]
    counts = np.bincount(owner, minlength=len(rows))
    if not counts.min() or not np.all(owner[:-1] <= owner[1:]):
        raise ValueError("tokens")
    size = int(counts.max())
    pos = np.arange(len(owner)) - np.repeat(counts.cumsum() - counts, counts)
    v = np.arange(size)[None, :] < counts[:, None]
    x = np.zeros((len(rows), size, 768), np.float32)
    x[owner, pos] = (f["word6"] + f["word9"]) * 0.5
    y = np.zeros((len(rows), size, 42), np.float32)
    ix = owner < len(train)
    y[owner[ix], pos[ix]] = targets(f["spans"][ix], dict(enumerate(train)))
    ref = bins([truth(r) for r in train], CLASSES).astype(np.float32)
    mask = eligible([r["group"] for r in rows])
    if np.any(ref[~mask[: len(train)]]):
        raise ValueError("Invalid targets")
    return tuple(torch.as_tensor(t, device=DEVICE) for t in (x, v, mask, ref, y))


def fit(data, tr, te, mode, seed, dest=None):
    torch.manual_seed(seed)
    x, v, allowed, y, tok = data
    rng = np.random.default_rng(seed)
    net = BeautyHead(x.shape[2]).to(DEVICE)
    idx = torch.as_tensor(tr, device=DEVICE)
    center = (x[idx].sum((0, 1)) / v[idx].sum()).detach()
    opt = torch.optim.AdamW(net.parameters(), lr=0.0025, weight_decay=0.01)
    losses = []
    norms = []
    for _ in range(EPOCHS):
        order = rng.permutation(tr)
        for off in range(0, len(order), BATCH):
            j = torch.as_tensor(order[off : off + BATCH], device=DEVICE)
            opt.zero_grad(set_to_none=True)
            loss = objective(
                net(x[j] - center, v[j], mode), v[j], allowed[j], y[j], tok[j], mode
            )
            loss.backward()
            norms.append(nn.utils.clip_grad_norm_(net.parameters(), 1.0))
            losses.append(loss.detach())
            opt.step()
    losses = torch.stack(losses).view(EPOCHS, -1).mean(1).cpu().numpy()
    grads = torch.stack(norms).cpu().numpy()
    if (
        not np.isfinite(losses).all()
        or not np.isfinite(grads).all()
        or grads.min() <= 0
    ):
        raise ValueError("training")
    net.eval()
    with torch.no_grad():
        j = torch.as_tensor(te, device=DEVICE)
        pred, word, a, w = net(x[j] - center, v[j], mode)
        torch.testing.assert_close(
            w.sum(1), torch.ones_like(w[:, 0]), atol=1e-5, rtol=1e-5
        )
        if dest:
            torch.save(
                dict(model=net.state_dict(), center=center, seed=seed, mode=mode), dest
            )
            ck = torch.load(dest, map_location=DEVICE, weights_only=True)
            clone = BeautyHead(x.shape[2]).to(DEVICE)
            clone.load_state_dict(ck["model"])
            torch.testing.assert_close(
                pred, clone.eval()(x[j] - ck["center"], v[j], mode)[0]
            )
        result = (
            torch.stack(
                [
                    pred.sigmoid(),
                    word.amax(1).sigmoid(),
                    a.amax(1).sigmoid().repeat_interleave(3, dim=1),
                ],
                2,
            )
            .cpu()
            .numpy()
        )
        if not np.isfinite(result).all():
            raise ValueError("predictions")
    return result, dict(
        first=float(losses[0]), last=float(losses[-1]), grad_max=float(grads.max())
    )


def run():
    rows, _, _, aux = training()
    train = rows + aux
    allrows = train + subset("p17") + subset("p20")
    data = tensors(read("features"), train, allrows)
    config = dict(
        script=sha(Path(__file__)),
        split=sha(DOC / "split.json"),
        features=sha(DOC / "cache_features.json"),
        device=DEVICE,
        torch=str(torch.__version__),
        seeds=list(SEEDS),
        epochs=EPOCHS,
        batch=BATCH,
        width=WIDTH,
        train=len(train),
    )
    locked(DOC / "network.json", config)
    if DEVICE == "cuda":
        torch.cuda.reset_peak_memory_stats()
    records = {}
    for name, tr, te in schedule(rows, len(train), len(allrows)):
        nonoverlap([allrows[i] for i in tr], [allrows[i] for i in te])
        path = EXP / ("nn_" + name + ".npz")
        if path.exists() and path.with_suffix(".json").exists():
            meta = load(path.with_suffix(".json"))
            if meta["sha"] != sha(path) or meta["config"] != sha(DOC / "network.json"):
                raise ValueError(name)
            records[name] = meta
            continue
        start = time.perf_counter()
        scores = {}
        logs = {}
        for mode in MODES:
            series = []
            for seed in SEEDS:
                ck = (
                    EXP / ("head_" + str(seed) + ".pt")
                    if name == "external" and mode == "evidence"
                    else None
                )
                pred, logs[mode + "_" + str(seed)] = fit(data, tr, te, mode, seed, ck)
                series.append(pred)
            scores[mode] = np.stack(series)
        with path.with_suffix(".tmp").open("wb") as h:
            np.savez(h, tr=tr, te=te, **scores)
        path.with_suffix(".tmp").replace(path)
        mem = psutil.Process(os.getpid()).memory_info()
        meta = dict(
            config=sha(DOC / "network.json"),
            sha=sha(path),
            seconds=round(time.perf_counter() - start, 2),
            runs=logs,
            peak_ram_mib=round(getattr(mem, "peak_wset", mem.rss) / 2**20, 1),
            peak_vram_mib=round(torch.cuda.max_memory_allocated() / 2**20, 1)
            if DEVICE == "cuda"
            else None,
        )
        records[name] = meta
        locked(path.with_suffix(".json"), meta)
        print(name, meta["seconds"], flush=True)
    locked(
        DOC / "training.json",
        dict(
            folds=records,
            checkpoints={str(s): sha(EXP / ("head_" + str(s) + ".pt")) for s in SEEDS},
        ),
    )


if __name__ == "__main__":
    run()
