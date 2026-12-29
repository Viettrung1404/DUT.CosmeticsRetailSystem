"""Training-only dictionaries and candidate features derived from text + OOF scores."""
from collections import Counter, defaultdict
from functools import lru_cache
import re

import numpy as np
from beauty.core import CLASSES, GROUPS, mask, inherited

BREAK = re.compile(r"[,.;:!?…|\n@]+|\b(?:nhưng|tuy nhiên|trái lại|ngược lại|thế mà)\b", re.I)
NEG = re.compile(r"\b(?:không|chưa|chẳng|ko|k|chả|khong|hông|đâu)\b", re.I)


@lru_cache(maxsize=30000)
def grams(text):
    phrases = set()
    for part in BREAK.split(text.casefold()):
        words = re.findall(r"\w+",part)
        for n in range(1,5):
            phrases.update(" ".join(words[i:i+n]) for i in range(len(words)-n+1))
    return sorted(phrases)


class Local:
    def fit(self,rs):
        total, counts = Counter(), defaultdict(Counter)
        for r in rs:
            total.update(grams(r["text"]))
            hits = {(g,CLASSES.index((t["aspect"],t["sent"]))) for t in r["tags"]
                    for g in grams(r["text"][t["start"]:t["end"]])}
            for g,j in hits:
                counts[g][j] += 1
        self.table = {g:[(j,n/(total[g]+2)) for j,n in c.items() if n>=2]
                      for g,c in counts.items() if sum(c.values())>=2}
        return self

    def predict(self,rs):
        output = np.zeros((len(rs),len(CLASSES)))
        for i,r in enumerate(rs):
            for g in grams(r["text"]):
                for j,s in self.table.get(g,()):
                    output[i,j] = max(output[i,j],s)
        return output*mask(rs)


def shared_mask(rs):
    from evaluation.evidence import eligible
    from evaluation.g41b_final import CLASSES as old
    out = np.zeros_like(mask(rs))
    ix = [i for i,r in enumerate(rs) if r["group"] in GROUPS[:3]]
    if ix:
        out[np.ix_(ix,[CLASSES.index(c) for c in old])] = eligible([rs[i]["group"] for i in ix])
    return out & mask(rs)


def safe_rules(rs,p):
    # v0.1 has no authority to veto valid v1 classes outside its scope.
    apply = shared_mask(rs)
    # The old effect patterns also cover oil control and sun protection.
    # Be conservative on ambiguous rows. Never recode them via a regex.
    effect = [a=="effect" for a,_ in CLASSES]
    for i,r in enumerate(rs):
        if re.search(r"(?:ch[ốó]ng nắng|kiềm dầu|kiểm(?: soát)? dầu|giảm nhờn|vệt trắng|dễ trôi)",
                     r["text"],re.I):
            apply[i,effect] = False
    return np.where(apply,inherited(rs,p),p)*mask(rs)


def regions(text,bounds,token,minimum=.10):
    """Up to two disjoint regions per pair. No labels or gold offsets."""
    for j in np.flatnonzero(token.max(0)>=minimum):
        values = token[:,j].copy()
        for rank in range(2):
            peak = int(values.argmax())
            strength = float(values[peak])
            if strength<minimum:
                break
            left = right = peak
            def adjacent(i):
                gap = text[bounds[i,1]:bounds[i+1,0]]
                return not gap.strip() and len(gap)<4
            while left and values[left-1]>=.4*strength and adjacent(left-1):
                left -= 1
            while right+1<len(values) and values[right+1]>=.4*strength and adjacent(right):
                right += 1
            start,end = int(bounds[left,0]),int(bounds[right,1])
            values[(bounds[:,0]<end)&(bounds[:,1]>start)] = 0
            yield j,rank,left,right,start,end


def candidates(text,bounds,token):
    """Summarize both regions before the LR makes a multi-label decision."""
    result = np.zeros((len(CLASSES),2,10),dtype=np.float32)
    spans = {}
    for j,rank,l,r,a,b in regions(text,bounds,token):
        t = token[l:r+1,j]
        rivals = [k for k in range(j//3*3,j//3*3+3) if k!=j]
        rival = token[l:r+1][:,rivals].max()
        before = BREAK.split(text[max(0,a-32):a])[-1]
        after = BREAK.split(text[b:b+32])[0]
        hit = text[a:b]
        result[j,rank] = (t.max(),t.mean(),rival,t.max()-rival,
                          min(b-a,60)/60, bool(NEG.search(before)),bool(NEG.search(hit)),
                          bool(NEG.search(after)),bool(BREAK.search(hit)),
                          float((t[:,None] > token[l:r+1][:,rivals]).all(1).mean()))
        spans.setdefault(j,[]).append((a,b))
    return result.reshape(len(CLASSES),-1),spans
