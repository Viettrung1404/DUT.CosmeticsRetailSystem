"""Model scores never appear in the annotation interface."""
import sys
from collections import Counter
import re
import numpy as np
from beauty.core import DATA, Lex, base, load, truth, CLASSES
from beauty.data import rows,store,HOME
from corpus.release import signatures


def acquire(i):
    assert i in (1,2,3)
    train=base() if i==1 else load("train"+str(i-1))
    seen={r["id"] for r in train}
    for path in (HOME/"readings").glob("*.jsonl"):
        seen.update(r["id"] for r in rows("readings/"+path.stem))
    for j in range(1,i):
        seen.update(r["id"] for r in load(f"wave{j}"))
    pool=[r for r in rows("train") if r["id"] not in seen and r["group"]!="makeup"]
    assert all(r["split"]=="train" for r in pool)
    u,v=[Lex(k).fit(train).predict(pool) for k in ("word","char")]
    mean=(u+v)/2
    focus=[None,r"không|ko |k |nhưng|thất vọng|chưa|chê|khó|nồng|đắt|kém|ngứa|rát|rụng|tệ|khô|dính",
           r"tiếng|giờ|phút|màu|dạng|lỏng|đặc|gel|mùi|nhẹ|hơi|vừa|bình thường",
           r"toả|tỏa|xa|gần|thoang thoảng|nắng|kiềm|dầu|gàu|rụng|mọc|tone|tông|vệt|lớp|lưu hương|trôi|bết|kích ứng"][i]
    if i<3:
        weights=np.array([1 if s==("neg" if i==1 else "neu") else .12 for a,s in CLASSES])
    else:
        from beauty.core import OUT
        result=np.load(OUT/"errors.npz")
        weights=(1+result["errors"]/np.maximum(1,result["support"]))/np.sqrt(1+truth(train).sum(0)/30)
    score=((1.3*abs(u-v)+4*mean*(1-mean)+.45*mean)*weights).max(1)
    score+=np.array([.55*bool(re.search(focus,r["text"],re.I))+.32*(r["source"]=="tiki") for r in pool])
    fam=Counter()
    clauses=set()
    chosen=[]
    for j in np.argsort(-score,kind="stable"):
        r=pool[j]
        if fam[r["family"]]>=8 or signatures(r)&clauses:
            continue
        clauses.update(signatures(r))
        fam[r["family"]]+=1
        chosen.append(r)
        if len(chosen)==200:
            break
    store(DATA/f"wave{i}_queue.jsonl",sorted(chosen,key=lambda r:r["id"]))
    print(len(pool),len(chosen),Counter(r["source"] for r in chosen),len(fam))


if __name__=="__main__":
    acquire(int(sys.argv[1]))
