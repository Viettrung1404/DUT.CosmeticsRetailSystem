"""Append-only private overlays. Blind queues only display the text and group."""
import random
import sys
from collections import Counter

from corpus.build import DOC, HOME, read, rows, sha, store
from corpus.release import TAX, chunks, summary, validate
from scripts.corpus_progress import STATE, apply, root

DATA = HOME.parent/"beauty-v1"
DATA.mkdir(parents=True, exist_ok=True)


def load(name):
    import json
    return [json.loads(s) for s in (DATA/(name+".jsonl")).read_text(encoding="utf8").splitlines()]


def source(split):
    if split not in ("context","dev"):
        raise ValueError(split)
    assert sha(HOME/"current"/(split+".jsonl")) == read(STATE)["current"][split]["sha"]
    return rows("current/"+split)


def scope():
    old = read(root/"configs/taxonomy.json")
    extra = {}
    for g in ("hair","makeup","skin"):
        before = set(old["common"]) | set(old[g])
        after = set(TAX["common"] + TAX[g])
        assert before <= after
        extra[g] = after-before
    return extra


def queue(stage):
    if stage=="scope":
        extra = scope()
        return [r for r in source("context") if r["schema"]=="0.1" and extra[r["group"]]]
    if stage=="blind":
        rng = random.Random(137)
        out = []
        for rs in [load("normalized"), source("dev")]:
            out.extend(rng.sample(rs,round(len(rs)*.1)))
        rng.shuffle(out)
        return out
    if stage in ("wave1","wave2","wave3"):
        return load(stage+"_queue")
    raise ValueError(stage)


def pairs(r):
    return {(t["aspect"],t["sent"]) for t in r.get("tags",[])}


def normalize(labels):
    old = source("context")
    patch = []
    extra = scope()
    for r in old:
        if r["schema"]=="0.1":
            tags = labels[r["id"]]["tags"] if extra[r["group"]] else []
            assert all(t["aspect"] in extra[r["group"]] for t in tags)
            patch.append(dict(id=r["id"],added=tags,checked=sorted(extra[r["group"]])))
            r.update(schema="1.0",original_schema="0.1",tags=r["tags"]+tags)
            if tags:
                r["kind"]="product"
        validate(r)
    store(DATA/"overlay.jsonl",patch)
    store(DATA/"normalized.jsonl",old)
    print(len(patch),sum(len(x["added"]) for x in patch),summary(old))


def compare(rs, labels):
    changes = []
    audit = {}
    for split in ("train","dev"):
        seq = [r for r in rs if r["split"]==split]
        a, b, tp, exact, kind = (0,)*5
        for r in seq:
            q = labels[r["id"]]
            x,y = pairs(r),pairs(q)
            a+=len(x)
            b+=len(y)
            tp+=len(x & y)
            exact+=int(x==y)
            kind+=int(r["kind"]==q["kind"])
            if x!=y or r["kind"]!=q["kind"]:
                changes.append(dict(id=r["id"],original=r,second=q))
        audit[split]=dict(n=len(seq),exact=exact,kind=kind,micro=2*tp/(a+b))
    store(DATA/"diff.jsonl",changes)
    store(DATA/"audit.json",audit)
    print(audit,len(changes))


def main(stage,slip=None):
    rs = queue(stage)
    if not slip:
        for r in rs:
            print(r["id"],r["group"]," ".join(f"{i}:{t}" for i,t in enumerate(chunks(r["text"]))))
        return
    path = (root/slip).resolve()
    assert path.parent==DATA.resolve()
    done = []
    for r,line in zip(rs,path.read_text(encoding="utf8").splitlines(),strict=True):
        k,code = line.split(" ",1)
        if k!=r["id"] or not code:
            raise ValueError(k)
        inp = {key:r[key] for key in ["id","text","group","split","family","source","product","source_id"]}
        item = apply(inp,code)
        if stage.startswith("wave"):
            assert item["split"]=="train"
        done.append(item)
    labels = {r["id"]:r for r in done}
    assert len(labels)==len(rs)
    store(DATA/(stage+".jsonl"),done)
    if stage=="scope":
        normalize(labels)
    elif stage=="blind":
        compare(rs,labels)
    else:
        train=load("base")
        for i in range(1,int(stage[-1])+1):
            train.extend(r for r in load(f"wave{i}") if r["tier"]!="excluded")
        assert len(train)==len(set(r["id"] for r in train))
        store(DATA/("train"+stage[-1]+".jsonl"),train)
        print(summary(train),Counter(r["source"] for r in done if r["tier"]!="excluded"))
    store(DATA/(stage+".progress.json"),dict(slip=sha(path),n=len(done),labels=sha(DATA/(stage+".jsonl"))))


if __name__=="__main__":
    main(*sys.argv[1:])
