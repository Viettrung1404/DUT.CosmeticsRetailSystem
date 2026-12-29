"""Independent train-only overlay. No snapshot, publication or holdout readers."""
import json
import random
import re
import sys
from collections import Counter,defaultdict

from beauty.core import OUT, load, sha
from beauty_oof.blocks import data
from corpus.build import HOME,rows
from corpus.release import chunks,signatures,validate
from scripts.corpus_progress import apply

WORK = OUT.parent/"beauty-span-v3"
BATCH = 24
ARMS = ("contrast","random")
TOPIC = re.compile(r"rít|bết|nhờn|dính|khô|mượt|mềm|kích ứng|châm chích|ngứa|rát|dị ứng|mẩn|mụn|vòi|nắp|chai|lọ|hộp|bao bì|tuýp|bơm|xịt|mùi|thơm|hắc|nồng|hương|hôi|gắt",re.I)
MOD = re.compile(r"\b(?:không|ko|k|chưa|nhưng|chẳng|hơi|quá|tuy|mà|còn|lại|khó|chán|tệ|thất vọng|kém|ban đầu|sau khi|lúc đầu)\b",re.I)


def dump(path,value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding="utf8")
    tmp.replace(path)


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def key(r):
    return re.sub(r"[\W_]+","",r["text"].casefold())


def prepare():
    _,train = data()
    WORK.mkdir(exist_ok=True,parents=True)
    if (WORK/"queue.json").exists():
        raise ValueError("Queue already created")
    excluded = {r["id"] for r in train}
    for path in HOME.glob("train_*.txt"):
        excluded.update(l.split()[0] for l in path.read_text(encoding="utf-8-sig").splitlines() if l.strip())
    for wave in ("wave1","wave2","wave3"):
        excluded.update(r["id"] for r in load(wave))
    excluded.update(rows("audit_ids"))
    seen = {key(r) for r in train}
    clauses = set().union(*(signatures(r) for r in train))
    pool = defaultdict(list)
    for r in rows("train"):
        if r["split"]!="train":
            raise ValueError("train required")
        if (r["id"] in excluded or r["group"]=="makeup" or key(r) in seen or
            signatures(r)&clauses or not 12<=len(r["text"])<=180 or
            re.search(r"https?://|\d{8}|@\w+",r["text"])):
            continue
        pool[r["source"],r["group"],r["family"]].append(r)
    rng = random.Random(20261223)
    pairs = []
    keys = sorted(pool)
    rng.shuffle(keys)
    keys.sort(key=lambda x:x[0]!="tiki")
    for turn in range(4):
        for k in keys:
            valid = [r for r in pool[k] if key(r) not in seen and not signatures(r)&clauses]
            if len(valid)<2:
                continue
            rng.shuffle(valid)
            def weight(r):
                t = r["text"]
                return min(3,len(set(TOPIC.findall(t))))+min(3,len(set(MOD.findall(t))))
            focus = [r for r in valid if TOPIC.search(r["text"]) and MOD.search(r["text"])]
            if not focus:
                continue
            a = max(focus,key=weight)
            b = next((r for r in valid if key(r)!=key(a) and not signatures(r)&signatures(a)),None)
            if b is None:
                continue
            for r in (a,b):
                seen.add(key(r))
                clauses.update(signatures(r))
            pairs.append((a,b))
            if len(pairs)==48:
                break
        if len(pairs)==48:
            break
    queue = [dict(pair=i,arm=arm,row={k:r[k] for k in
             ("id","text","group","split","family","source","product","source_id")})
             for i,pair in enumerate(pairs) for arm,r in zip(ARMS,pair)]
    rng.shuffle(queue)
    dump(WORK/"queue.json",queue)
    dump(WORK/"progress.json",dict(queue=sha(WORK/"queue.json"),total=len(queue),done=0,batches=[]))
    print(len(queue),Counter(a["row"]["source"] for a in queue),len({a["row"]["family"] for a in queue}))


def current():
    p = read(WORK/"progress.json")
    if p["queue"]!=sha(WORK/"queue.json"):
        raise ValueError("Changed queue")
    queue = read(WORK/"queue.json")
    if any(z["row"]["split"]!="train" for z in queue):
        raise ValueError("Invalid split")
    return p,queue


def submit(codes):
    p,queue = current()
    start = p["done"]
    batch = queue[start:start+BATCH]
    done = []
    for i,(entry,line) in enumerate(zip(batch,codes.splitlines(),strict=True),start):
        n,code = line.split(" ",1)
        if int(n)!=i or not code.strip():
            raise ValueError(i)
        try:
            item = apply(entry["row"],code)
            if code!="x":
                validate(item)
        except Exception as exc:
            raise ValueError((i,code)) from exc
        done.append(dict(pair=entry["pair"],arm=entry["arm"],row=item))
    if not done:
        raise ValueError("Empty batch")
    file = WORK/f"batch-{start}.json"
    dump(file,done)
    p["batches"].append(dict(file=file.name,sha=sha(file),count=len(done),
                             excluded=sum(z["row"]["tier"]=="excluded" for z in done)))
    p["done"] += len(done)
    dump(WORK/"progress.json",p)
    print("progress",p["done"],p["total"],p["batches"][-1])


def additions():
    p,queue = current()
    items = []
    for batch in p["batches"]:
        path = WORK/batch["file"]
        if sha(path)!=batch["sha"]:
            raise ValueError("Changed batch")
        items.extend(read(path))
    if len(items)!=len(queue) or p["done"]!=len(items):
        raise ValueError("Incomplete overlay")
    rejected = {r["pair"] for r in items if r["row"]["tier"]=="excluded"}
    result = {k:[] for k in ARMS}
    for e,q in zip(items,queue,strict=True):
        if (e["pair"]!=q["pair"] or e["arm"]!=q["arm"] or
            any(e["row"][k]!=v for k,v in q["row"].items())):
            raise ValueError("Changed batch membership")
        if e["pair"] not in rejected:
            validate(e["row"])
            result[e["arm"]].append((e["pair"],e["row"]))
    for arm in ARMS:
        result[arm] = [r for _,r in sorted(result[arm])]
    for r,t in zip(*result.values(),strict=True):
        if any(r[k]!=t[k] for k in ("family","group","source")):
            raise ValueError("Unmatched pair")
    return result


if __name__=="__main__":
    if sys.argv[1]=="prepare":
        prepare()
    elif sys.argv[1]=="show":
        p,queue = current()
        for i,e in enumerate(queue[p["done"]:p["done"]+BATCH],p["done"]):
            print(i,e["row"]["group"]," ".join(f"{j}:{s}" for j,s in enumerate(chunks(e["row"]["text"]))))
    elif sys.argv[1]=="submit":
        submit(sys.stdin.read().strip())
    elif sys.argv[1]=="report":
        for arm,rs in additions().items():
            print(arm,len(rs),Counter(r["group"] for r in rs),Counter(r["source"] for r in rs))
