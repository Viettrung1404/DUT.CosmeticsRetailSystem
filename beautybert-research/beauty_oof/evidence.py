"""Word-offset span diagnostics. A positive pair returns its strongest region."""
from collections import defaultdict
import unicodedata

import numpy as np
from beauty.core import CLASSES


def overlap(a,b):
    n = max(0,min(a[1],b[1])-max(a[0],b[0]))
    return 2*n/(a[1]-a[0]+b[1]-b[0])


def measure(rows,y,p,spans):
    # One output per predicted pair. Match only its best gold span.
    # All other references count as misses, even with a correct pair.
    conditional = np.zeros(4)
    overall = np.zeros(4)
    available = covered = gold_count = 0
    for i,r in enumerate(rows):
        if not unicodedata.is_normalized("NFC",r["text"]):
            raise ValueError("Offsets need original NFC text")
        gold = defaultdict(list)
        for t in r["tags"]:
            gold[CLASSES.index((t["aspect"],t["sent"]))].append((t["start"],t["end"]))
        for j in np.flatnonzero(y[i]|p[i]):
            found = spans[i].get(j,[])
            refs = gold[j]
            gold_count += len(refs)
            available += int(bool(refs and found))
            # Two distinct proposals: maximize the number of references
            # covered with positive overlap under one-to-one matching.
            hits = [{k for k,b in enumerate(refs) if overlap(a,b)>0} for a in found]
            covered += int(any(hits)) + int(len(hits)==2 and all(hits) and len(set.union(*hits))>1)
            pred = found[:1] if p[i,j] else []
            exact = int(bool(pred) and pred[0] in refs)
            soft = max((overlap(a,b) for a in pred for b in refs),default=0.)
            delta = (len(refs),len(pred),exact,soft)
            overall += delta
            if y[i,j] and p[i,j]:
                conditional += delta

    def score(counts):
        gold_n,pred_n,exact,soft = counts
        den = max(1,gold_n+pred_n)
        return dict(gold=int(gold_n),predicted=int(pred_n),exact_f1=2*exact/den,char_f1=2*soft/den)
    return dict(conditional=score(conditional),end_to_end=score(overall),
                candidate_pair_recall=available/max(1,int(y.sum())),
                candidate_span_recall=covered/max(1,gold_count))
