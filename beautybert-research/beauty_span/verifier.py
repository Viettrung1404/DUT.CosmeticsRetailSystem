"""Supervised span validity and endpoint models. Features only use model outputs and text."""
import re
from collections import defaultdict

import numpy as np
from scipy.sparse import csr_matrix,hstack
from sklearn.feature_extraction import FeatureHasher
from sklearn.linear_model import LogisticRegression
from beauty.core import CLASSES, mask
from beauty_oof.evidence import overlap

HASH = FeatureHasher(n_features=32768,input_type="string",alternate_sign=False)
WORD = re.compile(r"\w+|[^\w\s]")
SEP = re.compile(r"[,;.!?…\n]|^(?:nhưng|song|tuy)$",re.I)


def near(text,start,end):
    """Tokens near each proposed edge, as offsets into the original NFC review."""
    words = [(m.start(),m.end(),m[0].casefold()) for m in WORD.finditer(text)]
    l = next((i for i,w in enumerate(words) if w[1]>start),len(words))
    r = next((i for i,w in enumerate(words) if w[0]>=end),len(words))-1
    return words,l,r


def strings(text,aspect,sent,a,b):
    left = re.findall(r"\w+",text[max(0,a-38):a].casefold())[-3:]
    mid = re.findall(r"\w+",text[a:b].casefold())[:10]
    right = re.findall(r"\w+",text[b:b+38].casefold())[:3]
    tokens = [aspect,sent,aspect+":"+sent]
    for zone,words in (("L",left),("M",mid),("R",right)):
        for w in words:
            tokens.extend((sent+zone+w,aspect+zone+w))
        tokens.extend(sent+zone+x+"_"+y for x,y in zip(words,words[1:]))
    if mid:
        tokens.extend((sent+"<"+mid[0],sent+">"+mid[-1]))
    return tokens


def proposals(rows,x,regions):
    """Row, class, rank and [start,end) with two regions at most."""
    keep = (regions[:,:,:,1]>0)&mask(rows)[:,:,None]
    # Drop very weak peaks unless the lexical learner provides support.
    keep &= ((x[:,:,0,None]>=.12)|(x[:,:,3,None]>=.08)|(x[:,:,8,None]>=.08)|
             (x[:,:,-20::10]>=.25))
    i,j,r = np.where(keep)
    ab = regions[i,j,r]
    ix = np.column_stack((i,j,r,ab)).astype(np.int32)
    base = x[i,j]
    selected = base[:,-20:].reshape(-1,2,10)[np.arange(len(r)),r]
    dense = np.column_stack([base,selected,r])
    feats = HASH.transform(strings(rows[a]["text"],*CLASSES[b],l,h) for a,b,_,l,h in ix)
    matrices = [csr_matrix(dense),feats*.35]
    for s in range(3):
        matrices.append(csr_matrix(dense*(j%3==s)[:,None]))
    return ix,hstack(matrices,format="csr",dtype=np.float64)


def supervised(rows,ids,ix):
    """Unobserved outer rows never receive a training target."""
    gold = defaultdict(list)
    for i in ids:
        for tag in rows[i]["tags"]:
            j = CLASSES.index((tag["aspect"],tag["sent"]))
            gold[i,j].append((tag["start"],tag["end"]))
    y = np.full(len(ix),-1,int)
    aligned = {}
    for n in np.flatnonzero(np.isin(ix[:,0],ids)):
        i,j,_,l,r = ix[n]
        refs = gold[i,j]
        ref = max(refs,key=lambda t:overlap(t,(l,r)),default=None)
        y[n] = int(ref is not None and overlap(ref,(l,r))>=.35)
        if y[n]:
            aligned[n] = ref
    return y,aligned


def fit(x,y,ix,ids):
    use = np.isin(ix[:,0],ids)
    if (y[use]<0).any():
        raise ValueError("Missing training target")
    return LogisticRegression(C=1.25,solver="liblinear",max_iter=160,random_state=42).fit(x[use],y[use])


def rank(model,x,ix,ids,n):
    prob = np.zeros((n,57))
    selected = {}
    use = np.flatnonzero(np.isin(ix[:,0],ids))
    if len(use):
        v = model.predict_proba(x[use])[:,1]
        for idx,q in zip(use,v):
            i,j = ix[idx,:2]
            if q>prob[i,j]:
                prob[i,j] = q
                selected[i,j] = idx
    return prob,selected


def edge_options(text,a,b,aspect,sent):
    words,l,r = near(text,a,b)
    def w(k):
        return words[k][2] if 0<=k<len(words) else "#"
    for side,anchor in enumerate((l,r)):
        for k in range(max(0,anchor-3),min(len(words),anchor+4)):
            if k!=anchor and any(SEP.search(w(v)) for v in range(min(k,anchor),max(k,anchor)+1)):
                continue
            if SEP.search(w(k)):
                continue
            offset = words[k][side]
            sign = str(side)
            features = [sign+"d"+str(k-anchor),sign+aspect,sign+sent,
                        sign+"width"+str(min(r-l,6)),sign+"here"+w(k),
                        sign+"prev"+w(k-1),sign+"next"+w(k+1),
                        sign+sent+w(k),sign+aspect+w(k),
                        sign+w(k-1)+"_"+w(k),sign+w(k)+"_"+w(k+1)]
            yield side,offset,features


def fit_edges(rows,ix,aligned):
    features,target = [],[]
    for idx,ref in aligned.items():
        i,j,_,a,b = ix[idx]
        for side,offset,f in edge_options(rows[i]["text"],a,b,*CLASSES[j]):
            features.append(f)
            target.append(offset==ref[side])
    return LogisticRegression(C=.6,solver="liblinear",random_state=42,max_iter=160).fit(
        HASH.transform(features),target)


def refine(model,rows,ix,selected):
    features,info = [],[]
    result = {}
    for key,idx in selected.items():
        i,j,_,a,b = ix[idx]
        result[key] = [int(a),int(b)]
        for side,offset,f in edge_options(rows[i]["text"],a,b,*CLASSES[j]):
            features.append(f)
            info.append((key,side,offset))
    if features:
        best = defaultdict(float)
        for (key,side,offset),p in zip(info,model.predict_proba(HASH.transform(features))[:,1]):
            if p>best[key,side]:
                result[key][side] = offset
                best[key,side] = p
    for key,(l,r) in result.items():
        if l>=r:
            result[key] = list(map(int,ix[selected[key],3:]))
    return result
