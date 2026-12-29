"""Rebuild OOF meta inputs. Keep the original lexical learner fixed across arms."""
import argparse
import hashlib
from pathlib import Path
import numpy as np
from beauty.core import OUT,subset,truth,mask,folds,sha
from beauty.phrases import Phrases
from beauty_oof.blocks import blocks,ROOT
from beauty_oof.candidate import matrix
from beauty_oof.evaluate import head
from beauty_oof.local import candidates
from beauty_span.train import setup,getpath,check,MODES


def input_dir(folder,seeds):
    files = [Path(__file__),ROOT/"beauty/phrases.py",
             *[ROOT/"beauty_oof"/(s+".py") for s in ("local","evaluate","candidate")]]
    stamp = hashlib.sha256("".join(sha(f) for f in files).encode()).hexdigest()[:12]
    dest = folder/(stamp+"-"+"-".join(map(str,seeds)))
    dest.mkdir(exist_ok=True)
    return dest


def assemble(root,folder,rows,rs,arm,seeds,parts,bounds):
    n = len(rows)
    regions = np.zeros((n,57,2,2),np.int32)
    seen = np.zeros(n,int)
    x = None
    for part in parts:
        split,k,j,tr,te,extra = part
        ids = check(rs,part)
        scores,tokens = 0.,0.
        for seed in seeds:
            with np.load(getpath(root,folder,arm,seed,part)) as z:
                for field,v in ids.items():
                    np.testing.assert_array_equal(v,z[field])
                scores += z["scores"].astype(float)/len(seeds)
                tokens += z["tokens"].astype("f")/len(seeds)
        with np.load(OUT/f"cv3-{split}-{k}-lex-{j}.npz") as z:
            np.testing.assert_array_equal(z["tr"],tr)
            np.testing.assert_array_equal(z["te"],te)
            lexical = z["prob"]
        inputs = [dict(text=rs[i]["text"],group=rs[i]["group"]) for i in te]
        phrases = Phrases().fit(subset(rs,np.r_[tr,extra])).predict(inputs)
        start,local = 0,[]
        for i,row in zip(te,inputs,strict=True):
            end = start+len(bounds[i])
            c,spans = candidates(row["text"],bounds[i],tokens[start:end])
            for label,loc in spans.items():
                regions[i,label,:len(loc)] = loc
            local.append(c)
            start = end
        if start!=len(tokens):
            raise ValueError("Token count")
        a = matrix(scores,lexical,phrases,np.array(local))
        if x is None:
            x = np.zeros((n,57,a.shape[-1]))
        x[te] = a
        seen[te] += 1
    if not np.all(seen==1):
        raise ValueError("Incomplete coverage")
    return x,regions


def metaprob(rows,x,tr,te,partitions):
    y,m = truth(rows),mask(rows)
    p = np.zeros_like(y,dtype=float)
    p[te] = head(x,y,m,tr,te)
    for a,b in partitions:
        p[tr[b]] = head(x,y,m,tr[a],tr[b])
    return p


def prepare(arms,seeds):
    root,folder,rows,groups = setup()
    dest = input_dir(folder,seeds)
    print(dest,flush=True)
    with np.load(root/"bounds.npz") as z:
        bounds = np.split(z["bounds"],np.cumsum(z["lengths"])[:-1])
    for arm in arms:
        rs = groups[arm]
        all_parts = list(blocks(rows,rs))
        for split in (42,137):
            for k,(tr,te) in enumerate(folds(rows,split)):
                path = dest/f"{arm}-{split}-{k}.npz"
                if path.exists():
                    continue
                parts = [part for part in all_parts if part[:2]==(split,k)]
                x,regions = assemble(root,folder,rows,rs,arm,seeds,parts,bounds)
                p = metaprob(rows,x,tr,te,folds(subset(rows,tr),61))
                tmp = path.with_suffix(".tmp.npz")
                np.savez_compressed(tmp,tr=tr,te=te,x=x.astype("f"),regions=regions,p=p)
                tmp.replace(path)
                print(path.name,flush=True)


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--arms",nargs="+",choices=MODES,default=MODES)
    parser.add_argument("--seeds",nargs="+",type=int,default=[42])
    args = parser.parse_args()
    prepare(args.arms,args.seeds)
