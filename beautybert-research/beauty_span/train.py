"""Repeat matched control training with family-filtered overlays."""
import argparse
import hashlib
import json
import numpy as np
from beauty import features,net
from beauty_oof.blocks import blocks,data,directory,score,split_fit,sha
from beauty_span.labels import WORK,additions,key,signatures,ARMS,dump,read

MODES = ("base",*ARMS,"both")


def setup():
    root = directory()
    rows,train = data()
    extra = additions()
    new = extra["contrast"]+extra["random"]
    keys = {key(r) for r in train}
    phrases = set().union(*(signatures(r) for r in train))
    for r in new:
        if key(r) in keys or phrases&signatures(r):
            raise ValueError("Duplicate training sample")
        keys.add(key(r))
        phrases.update(signatures(r))
    if len({r["id"] for r in train+new})!=len(train)+len(new):
        raise ValueError("Duplicate id")
    stamp = dict(upstream=root.name,progress=sha(WORK/"progress.json"),
                 train=sha(__file_path()),labels=sha(__file_path().with_name("labels.py")))
    folder = WORK/hashlib.sha256(json.dumps(stamp).encode()).hexdigest()[:16]
    folder.mkdir(exist_ok=True)
    dump(folder/"inputs.json",stamp)
    groups = dict(base=train,both=train+new,**{k:train+extra[k] for k in ARMS})
    return root,folder,rows,groups


def __file_path():
    from pathlib import Path
    return Path(__file__).resolve()


def getpath(root,folder,arm,seed,part):
    split,k,j = part[:3]
    if arm=="base":
        return root/f"control-{seed}-{split}-{k}-{j}.npz"
    return folder/f"{arm}-{seed}-{split}-{k}-{j}.npz"


def check(rs,part):
    _,_,_,tr,te,extra = part
    if {rs[i]["family"] for i in te}&{rs[i]["family"] for i in np.r_[tr,extra]}:
        raise ValueError("Outer/inner overlap")
    fit,stop = split_fit(rs,tr,te,extra)
    return dict(fit=fit,stop=stop,te=te)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--arms",nargs="+",choices=MODES[1:],default=MODES[1:])
    parser.add_argument("--seeds",nargs="+",type=int,default=[42])
    args=parser.parse_args()
    root,folder,rows,groups=setup()
    print(folder,net.DEVICE,flush=True)
    old = len(groups["base"])
    for arm in args.arms:
        rs = groups[arm]
        features.CACHE = folder/"extra-features"
        features.cache(rs[old:])
        def encode():
            for i,r in enumerate(rs):
                features.CACHE = root/"features" if i<old else folder/"extra-features"
                yield features.load(r)
        bank = net.Bank(rs,encoded=encode())
        np.savez_compressed(folder/f"{arm}-offsets.npz",bounds=np.concatenate(bank.bounds),lengths=bank.lengths)
        for seed in args.seeds:
            for part in blocks(rows,rs):
                path = getpath(root,folder,arm,seed,part)
                ids = check(rs,part)
                if path.exists():
                    with np.load(path) as obj:
                        for k,v in ids.items():
                            np.testing.assert_array_equal(obj[k],v)
                    continue
                model,log = net.train(bank,ids["fit"],ids["stop"],dict(loss="asl"),seed)
                tmp = path.with_suffix(".tmp.npz")
                np.savez_compressed(tmp,**ids,**score(model,bank,ids["te"]),log=json.dumps(log))
                tmp.replace(path)
                print(path.name,log["best"],round(log["seconds"],2),flush=True)
        del bank


if __name__=="__main__":
    main()
