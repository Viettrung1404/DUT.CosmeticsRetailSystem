"""P15. Controlled frozen-feature multi-task comparison on private fold caches."""

import os
import platform
import time
from pathlib import Path

import numpy as np
import psutil
import torch
from torch import nn
from torch.nn import functional as F

from annotation.gate4 import DOC, EXP, load, locked, sha
from evaluation.evidence import pool, targets
from evaluation.g3 import save
from evaluation.g3_models import nearby
from evaluation.g4_data import features, get_data
from evaluation.resplit_base import partitions

SEEDS = (42, 17, 97)
MODES = ("single", "multi", "weak")
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
BATCH = 2048
EPOCHS = 12


def version():
    return (
        sha(Path(__file__))
        + ":"
        + sha(DOC / "features.json")
        + ":"
        + sha(DOC / "p14.json")
    )


def schedule(rows):
    for seed in (42, 137):
        for key, tr, te in partitions(rows, seed):
            yield f"{seed}_{key}", tr, te
    yield "external", np.arange(299), np.arange(359, 389)


def network(width):
    return nn.Sequential(
        nn.LayerNorm(width),
        nn.Linear(width, 96),
        nn.GELU(),
        nn.Dropout(0.15),
        nn.Linear(96, 60),
    )


def weak_loss(logits, y):
    # No negative target for any missing weak annotation.
    return (F.softplus(-logits[:, :42]) * y).sum() / y.sum().clamp_min(1)


def objective(logits, y, w, mode):
    main = F.binary_cross_entropy_with_logits(
        logits[:, :42], y, pos_weight=w.repeat(14) * 12
    )
    if mode == "single":
        return main
    cube = y.reshape(-1, 14, 3)
    aspect = cube.amax(2)
    polarity = cube.amax(1)
    return (
        main
        + 0.35
        * F.binary_cross_entropy_with_logits(
            logits[:, 42:56], aspect, pos_weight=y.new_tensor(7.0)
        )
        + 0.12
        * F.binary_cross_entropy_with_logits(
            logits[:, 56:59], polarity, pos_weight=w * 2
        )
        + 0.08 * F.binary_cross_entropy_with_logits(logits[:, 59], aspect.amax(1))
    )


def run(x, y, z, weakx, weaky, mode, seed, checkpoint=None):
    torch.manual_seed(seed)
    model = network(x.shape[1]).to(DEVICE)
    opt = torch.optim.AdamW(model.parameters(), lr=0.003)
    freq = y.view(-1, 14, 3).amax(1).sum(0).clamp_min(1)
    w = (freq.max() / freq).sqrt()
    rng = np.random.default_rng(seed)
    losses = []
    norms = []
    for epoch in range(EPOCHS):
        for batch in np.array_split(
            rng.permutation(len(x)), int(np.ceil(len(x) / BATCH))
        ):
            opt.zero_grad(set_to_none=True)
            index = torch.as_tensor(batch, device=DEVICE)
            loss = objective(model(x[index]), y[index], w, mode)
            if mode == "weak":
                # Isolate dropout RNG so the matched human batches are identical.
                with torch.random.fork_rng(devices=[0] if DEVICE == "cuda" else []):
                    loss = loss + 0.018 * weak_loss(model(weakx), weaky)
            loss.backward()
            norms.append(nn.utils.clip_grad_norm_(model.parameters(), 1))
            losses.append(loss.detach())
            opt.step()
    model.eval()
    with torch.no_grad():
        out = model(z)[:, :42].sigmoid()
        if checkpoint:
            torch.save(model.state_dict(), checkpoint)
            clone = network(x.shape[1]).to(DEVICE)
            clone.load_state_dict(
                torch.load(checkpoint, map_location=DEVICE, weights_only=True)
            )
            torch.testing.assert_close(clone.eval()(z)[:, :42].sigmoid(), out)
    vals = torch.stack(losses).cpu().numpy().reshape(EPOCHS, -1).mean(1)
    g = torch.stack(norms).cpu().numpy()
    if not np.isfinite(vals).all() or not np.isfinite(g).all() or g.min() <= 0:
        raise ValueError("Gradient or loss")
    return out.cpu().numpy(), dict(
        first=float(vals[0]), last=float(vals[-1]), gradient_max=float(g.max())
    )


def compute(f, rows, extra, new, weak):
    spans = f["spans"]
    owner = spans[:, 0]
    near = nearby(owner, f["lex"])
    h = (f["word6"] + f["word9"]) * 0.5
    raw = np.column_stack([h, (near @ h) / np.asarray(near.sum(1))]).astype(np.float32)
    matrix = torch.tensor(raw, device=DEVICE)
    wi = np.flatnonzero(owner >= 389)
    weak_targets = targets(spans[wi], {389 + i: r for i, r in enumerate(weak)})
    marked = weak_targets.any(1)
    if set(owner[wi[marked]]) != set(range(389, 389 + len(weak))):
        raise ValueError("Weak span coverage")
    wy = torch.tensor(weak_targets[marked], device=DEVICE)
    proc = psutil.Process(os.getpid())
    for key, tr, te in schedule(rows):
        dest = EXP / (key + ".npz")
        if dest.exists():
            read(key, tr, te)
            continue
        start = time.perf_counter()
        if DEVICE == "cuda":
            torch.cuda.reset_peak_memory_stats()
        train = {i: rows[i] for i in tr}
        train.update({299 + i: r for i, r in enumerate(extra)})
        allrows = rows + extra + new
        for attr in ("product", "id", "family"):
            if {r[attr] for r in list(train.values()) + weak} & {
                allrows[i][attr] for i in te
            }:
                raise ValueError("Leakage")
        ti = np.flatnonzero(np.isin(owner, list(train)))
        vi = np.flatnonzero(np.isin(owner, te))
        center = matrix[ti].mean(0)
        x = matrix[ti] - center
        z = matrix[vi] - center
        wx = matrix[wi[marked]] - center
        y = torch.tensor(targets(spans[ti], train), device=DEVICE)
        saved = {}
        log = {}
        for mode in MODES:
            scores = []
            for seed in SEEDS:
                ck = (
                    EXP / "head.pt"
                    if key == "external" and mode == "weak" and seed == 42
                    else None
                )
                out, stats = run(x, y, z, wx, wy, mode, seed, ck)
                scores.append(pool(out, owner[vi], te))
                log[f"{mode}_{seed}"] = stats
            saved[mode] = np.stack(scores)
        mem = proc.memory_info()
        log.update(
            seconds=round(time.perf_counter() - start, 3),
            peak_ram_mib=round(getattr(mem, "peak_wset", mem.rss) / 2**20, 1),
            peak_vram_mib=round(torch.cuda.max_memory_allocated() / 2**20, 1)
            if DEVICE == "cuda"
            else None,
        )
        save(dest.with_suffix(".json"), log)
        with dest.with_suffix(".tmp").open("wb") as fp:
            np.savez(fp, tr=tr, te=te, version=version(), **saved)
        dest.with_suffix(".tmp").replace(dest)
        print(key, log["seconds"], log["peak_vram_mib"], flush=True)


def read(key, tr, te):
    with np.load(EXP / (key + ".npz")) as z:
        np.testing.assert_array_equal(z["tr"], tr)
        np.testing.assert_array_equal(z["te"], te)
        if z["version"].item() != version():
            raise ValueError("Stale predictions")
        result = {m: z[m] for m in MODES}
        for a in result.values():
            if a.shape != (len(SEEDS), len(te), 42) or not np.isfinite(a).all():
                raise ValueError("Invalid scores")
        return result


def main():
    torch.set_num_threads(3)
    rows, d, y, extra, new, weak = get_data()
    for name, digest in load(DOC / "features.json").items():
        if sha(EXP / (name + ".npz")) != digest:
            raise ValueError("Feature drift")
    compute(features(d, extra, new, weak), rows, extra, new, weak)
    logs = [load(EXP / (k + ".json")) for k, _, _ in schedule(rows)]
    summary = {}
    for mode in MODES:
        recs = [entry[f"{mode}_{seed}"] for entry in logs for seed in SEEDS]
        summary[mode] = {k: float(np.mean([r[k] for r in recs])) for k in recs[0]}
    locked(
        DOC / "training.json",
        dict(
            version=version(),
            seeds=list(SEEDS),
            batch=BATCH,
            epochs=EPOCHS,
            splits=len(logs),
            fits=len(logs) * len(SEEDS) * len(MODES),
            checkpoint=sha(EXP / "head.pt"),
            device=torch.cuda.get_device_name() if DEVICE == "cuda" else "cpu",
            torch=str(torch.__version__),
            python=platform.python_version(),
            stats=summary,
            seconds=sum(r["seconds"] for r in logs),
            peak_ram_mib=max(r["peak_ram_mib"] for r in logs),
            peak_vram_mib=max(r["peak_vram_mib"] for r in logs)
            if DEVICE == "cuda"
            else None,
        ),
    )


if __name__ == "__main__":
    main()
