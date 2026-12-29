"""Train-only grouped predictions for late fusion. No holdout reader."""
import argparse
import hashlib
import json
from importlib.metadata import version
from pathlib import Path

import numpy as np
import torch
from beauty import features, net
from beauty.core import DATA, OUT, base, load, folds, subset, truth, sha
from beauty.cv import eligible
from beauty_oof import net as pairnet

DEST = OUT.parent / "beauty-oof-v2"
ROOT = Path(__file__).resolve().parents[1]
HASHES = {"base": "a0aa4fbb904eb2d2cc9029e2774e872596a165f069d7a171a90b79d0ce8d3994",
          "train3": "e26bbc5d5cf7b5605e3c7d6dd33f3981294eb338a11c9d259395d3f6f09e4868"}


def data():
    if any(sha(DATA / (k+".jsonl")) != v for k,v in HASHES.items()):
        raise ValueError("Training snapshot changed")
    original, rs = base(), load("train3")
    if rs[:len(original)] != original or any(r["split"] != "train" for r in rs):
        raise ValueError("Unexpected train membership")
    return original, rs


def directory():
    paths = [ROOT / d / (f+".py") for d,files in {
        "beauty": ["net","features","cv","core","data"],
        "beauty_oof": ["net","blocks"], "evaluation":["context"]}.items() for f in files]
    paths += sorted(p for p in features.BACKBONE.iterdir() if p.is_file())
    meta = dict(data=HASHES, files={str(p.relative_to(ROOT)):sha(p) for p in paths},
                versions={k:version(k) for k in ("numpy","torch","pyvi","transformers","scikit-learn")})
    raw = json.dumps(meta, sort_keys=True, indent=2)
    root = DEST / hashlib.sha256(raw.encode()).hexdigest()[:20]
    root.mkdir(parents=True, exist_ok=True)
    (root/"manifest.json").write_text(raw)
    return root


def blocks(original,rs):
    for split in (42,137):
        for k,(tr,te) in enumerate(folds(original,split)):
            extra = eligible(rs,np.arange(len(original),len(rs)),te)
            for j,(a,b) in enumerate(folds(subset(rs,tr),61)):
                yield split,k,"in"+str(j),tr[a],tr[b],eligible(rs,extra,tr[b])
            yield split,k,"out",tr,te,extra


def split_fit(rs,tr,te,extra):
    a,b = next(folds(subset(rs,tr),49,7))
    stop = tr[b]
    fit = np.r_[tr[a], eligible(rs,extra,stop)]
    sets = [{rs[i]["family"] for i in ids} for ids in (fit,stop,te)]
    if any(sets[i] & sets[j] for i,j in ((0,1),(0,2),(1,2))):
        raise ValueError("Family leakage")
    return fit,stop


@torch.no_grad()
def score(model,bank,ids):
    model.eval()
    parts, order, tokens = [], [], {}
    for ix in net.batches(bank,ids,32):
        h,valid,g,_,_,m,_ = bank.batch(ix)
        raw = model(h,valid,g)
        z,a,t,_,kind = raw
        chunks = [net.posterior(model,raw,m), z.sigmoid(), a.sigmoid().repeat_interleave(3,1),
                  kind.softmax(1)[:,2:].expand_as(z)]
        parts.append(torch.stack(chunks,2).cpu().numpy())
        order.extend(ix)
        matrix = t.sigmoid().half().cpu().numpy()
        for i,row in zip(ix,matrix):
            tokens[i] = row[:bank.lengths[i]]
    pos = {i:j for j,i in enumerate(order)}
    return dict(scores=np.concatenate(parts)[[pos[i] for i in ids]],
                tokens=np.concatenate([tokens[i] for i in ids]))


def coverage(bank):
    lost, missing, gaps = 0,0,0
    for r,b in zip(bank.rs,bank.bounds):
        tags = r["tags"]
        absent = [t for t in tags if not ((b[:,0]<t["end"]) & (b[:,1]>t["start"])).any()]
        lost += len(absent)
        missing += len({(t["aspect"],t["sent"]) for t in tags} -
                       {(t["aspect"],t["sent"]) for t in tags if t not in absent})
        gaps += int(len(b)==254 and bool(r["text"][b[126,1]:b[127,0]].strip()))
    return dict(rows=len(bank.rs), visible_middle_gaps=gaps, lost_spans=lost,
                pairs_without_evidence=missing, pairs=int(truth(bank.rs).sum()))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--seeds", nargs="+", type=int, default=[42])
    parser.add_argument("--modes", nargs="+", choices=["control","union","pair"],
                        default=["control","pair","union"])
    args = parser.parse_args()
    original,rs = data()
    root = directory()
    print(root,net.DEVICE,flush=True)
    features.CACHE = root/"features"
    features.cache(rs)
    bank = net.Bank(rs)
    stats = coverage(bank)
    print(stats,flush=True)
    (root/"coverage.json").write_text(json.dumps(stats))
    np.savez_compressed(root/"bounds.npz",bounds=np.concatenate(bank.bounds),lengths=bank.lengths)
    for seed in args.seeds:
        for mode in args.modes:
            for split,k,j,tr,te,extra in blocks(original,rs):
                path = root/f"{mode}-{seed}-{split}-{k}-{j}.npz"
                fit,stop = split_fit(rs,tr,te,extra)
                ids = dict(fit=fit,stop=stop,te=te)
                if path.exists():
                    with np.load(path) as d:
                        if not all(np.array_equal(v,d[n]) for n,v in ids.items()):
                            raise ValueError(path)
                    continue
                if mode=="control":
                    model,log = net.train(bank,fit,stop,dict(loss="asl"),seed)
                else:
                    model,log = pairnet.train(bank,fit,stop,dict(alignment=mode),seed)
                tmp = path.with_suffix(".tmp.npz")
                np.savez_compressed(tmp,**ids,**score(model,bank,te),log=json.dumps(log))
                tmp.replace(path)
                print(path.name,log["best"],round(log["seconds"],2),flush=True)


if __name__=="__main__":
    main()
