"""Offline PhoBERT cache. All subwords inherit the surface word boundaries."""
import hashlib
import time
from pathlib import Path

import numpy as np
import torch
from evaluation.context import offsets

ROOT = Path(__file__).resolve().parents[1]
BACKBONE = ROOT / "data/phobert"
CACHE = ROOT / "experiments/beauty-v1/cache"


def key(text):
    return hashlib.sha256(text.encode()).hexdigest()


def encode(texts, source=BACKBONE):
    from pyvi import ViTokenizer
    from transformers import PhobertTokenizer, RobertaModel

    tok = PhobertTokenizer.from_pretrained(source, local_files_only=True)
    model = RobertaModel.from_pretrained(source, add_pooling_layer=False,
                                         local_files_only=True, weights_only=True)
    model.encoder.layer = model.encoder.layer[:9]
    model.eval().to("cuda" if torch.cuda.is_available() else "cpu")
    for i in range(0, len(texts), 12):
        spans, ids = [], []
        for t in texts[i:i+12]:
            seg = ViTokenizer.tokenize(t)
            try:
                bounds = list(offsets(t, seg))
            except ValueError:
                seg = " ".join(t.split())
                bounds = list(offsets(t, seg))
            pieces, positions = [], []
            for w, bound in zip(seg.split(), bounds, strict=True):
                parts = tok.tokenize(w)
                pieces.extend(parts)
                positions.extend([bound]*len(parts))
            if not pieces:
                raise ValueError("Empty token sequence")
            if len(pieces)>254:
                pieces = pieces[:127]+pieces[-127:]
                positions = positions[:127]+positions[-127:]
            spans.append(np.array(positions, dtype=np.int32))
            ids.append(tok.build_inputs_with_special_tokens(tok.convert_tokens_to_ids(pieces)))
        x = torch.nn.utils.rnn.pad_sequence([torch.tensor(z) for z in ids], True, tok.pad_token_id).to(model.device)
        with torch.inference_mode():
            h = model(x, attention_mask=x.ne(tok.pad_token_id).long(), output_hidden_states=True).hidden_states
            y = torch.stack([h[l] for l in (6,8,9)],2).half().cpu().numpy()
        for j,b in enumerate(spans):
            yield b, y[j,1:1+len(b)].copy()


def cache(rs):
    CACHE.mkdir(parents=True,exist_ok=True)
    ts = [t for t in dict.fromkeys(r["text"] for r in rs) if not (CACHE/(key(t)+".npz")).exists()]
    start = time.time()
    if ts:
        for i,(t,(b,h)) in enumerate(zip(ts,encode(ts),strict=True)):
            dest = CACHE/(key(t)+".npz")
            np.savez(dest.with_suffix(".tmp.npz"), b=b,h=h)
            dest.with_suffix(".tmp.npz").replace(dest)
            if i%300 == 0:
                print(i,len(ts),round(time.time()-start),flush=True)
    print("cached",len(rs),round(time.time()-start),flush=True)


def load(r):
    with np.load(CACHE/(key(r["text"])+".npz")) as obj:
        return obj["b"],obj["h"]


if __name__=="__main__":
    from corpus.build import rows
    cache(rows("current/context"))
