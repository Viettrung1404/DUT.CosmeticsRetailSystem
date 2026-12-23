"""Frozen, label-free features. Offsets index Python Unicode strings."""

import re

import numpy as np

from evaluation.pilot import ROOT

OUT = ROOT / "experiments/p10"
LAYERS = (6, 9, 12)


def offsets(text, seg):
    pos = 0
    for word in seg.split():
        pattern = re.escape(word).replace("_", r"(?:_|\s*)")
        found = re.compile(r"\s*(" + pattern + ")").match(text, pos)
        if not found or not found[1]:
            raise ValueError(f"Unaligned word at character {pos}")
        yield found.span(1)
        pos = found.end()
    if text[pos:].strip():
        raise ValueError("Unaligned tail")


def encode(texts):
    import torch
    from pyvi import ViTokenizer
    from transformers import PhobertTokenizer, RobertaModel

    source = ROOT / "data/phobert"
    tok = PhobertTokenizer.from_pretrained(source, local_files_only=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = (
        RobertaModel.from_pretrained(
            source, add_pooling_layer=False, local_files_only=True, weights_only=True
        )
        .to(device)
        .eval()
    )
    spans = []
    lengths = []
    unknown = 0
    features = {
        f"{scope}{layer}": [] for layer in LAYERS for scope in ["word", "review"]
    }
    with torch.inference_mode():
        for start in range(0, len(texts), 2):
            batch = texts[start : start + 2]
            seg = [ViTokenizer.tokenize(t) for t in batch]
            x = tok(
                seg,
                return_tensors="pt",
                return_token_type_ids=False,
                padding=True,
                truncation=True,
                max_length=128,
            ).to(device)
            hs = model(**x, output_hidden_states=True).hidden_states
            h = torch.stack([hs[i] for i in LAYERS]).cpu().numpy()
            for layer in LAYERS:
                pooled = (hs[layer] * x.attention_mask[:, :, None]).sum(
                    1
                ) / x.attention_mask.sum(1, keepdim=True)
                features[f"review{layer}"].extend(pooled.cpu().numpy())
            unknown += int((x.input_ids == tok.unk_token_id).sum())
            for j, t in enumerate(batch):
                n = int(x.attention_mask[j].sum())
                bounds = list(offsets(t, seg[j]))
                sizes = [len(tok.tokenize(w)) for w in seg[j].split()]
                lengths.append(sum(sizes) + 2)
                if min(lengths[-1], 128) != n or not sizes:
                    raise ValueError("BPE alignment")
                ix = 1
                for (a, b), size in zip(bounds, sizes, strict=True):
                    if ix >= n - 1:
                        break
                    spans.append([start + j, a, b])
                    for k, layer in enumerate(LAYERS):
                        features[f"word{layer}"].append(
                            h[k, j, ix : min(ix + size, n - 1)].mean(0)
                        )
                    ix += size
    return dict(
        spans=np.array(spans),
        lengths=np.array(lengths),
        unknown=unknown,
        **{k: np.stack(v) for k, v in features.items()},
    )


if __name__ == "__main__":
    from evaluation.lora_probe import dataset
    from scripts.progress import verify_local

    verify_local()
    data = encode([r["text"] for r in dataset()])
    print(len(data["spans"]), data["lengths"].max(), data["unknown"])
    OUT.mkdir(parents=True, exist_ok=True)
    np.savez(OUT / "features.npz", **data)
