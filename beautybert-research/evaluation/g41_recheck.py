"""Contextual re-annotation of the old rule-only training extension."""
from pathlib import Path
import numpy as np
from annotation.g41 import DOC, DATA, EXP, PREV, load, locked, sha, parse_tags, checked
from evaluation.g41_features import cohort, save_once, extended, fit, context, predict_fold, distinct
from evaluation.g3 import truth

def corrected():
    old=load(PREV/'weak.json')
    spec=DATA/'recheck.txt'
    lines=spec.read_text(encoding='utf-8-sig').splitlines()
    if len(old)!=31 or len(lines)!=len(old): raise ValueError('count')
    data=[]
    same=total=flip=0
    for i,(r,line) in enumerate(zip(old,lines)):
        num,choice=line.split(' ',1)
        if int(num)!=i: raise ValueError(i)
        new={k:v for k,v in r.items() if k not in ('tags','source','contrast')}
        new.update(parse_tags(r['text'],choice),source='codex_contextual_v1')
        checked(new,new['tags'])
        if new['kind']=='hard': raise ValueError(i)
        for a,c in set(truth(r)):
            total+=1
            vals={s for b,s in truth(new) if b==a}
            same+=int(c in vals)
            flip+=int(bool(vals) and c not in vals)
        data.append(new)
    path=DATA/'recheck_tags.json'
    locked(path,data)
    locked(DOC/'recheck.json',dict(script=sha(Path(__file__)),rows=len(data),spec=sha(spec),original=sha(PREV/'weak.json'),tags=sha(path),original_pairs=total, retained=same, polarity_changed=flip, dropped=total-same-flip, revised_pairs=sum(len(set(truth(r))) for r in data)))
    return data

def main():
    new=corrected()
    rows, d,y,known,ai,future=cohort()
    for k in ('id','product','family'):
        if {r[k] for r in new}&{r[k] for r in rows+future+load(PREV/'holdout.json')}:raise ValueError(k)
    if {r['id'] for r in new}&{r['id'] for r in ai+known}:raise ValueError('Overlap')
    def train_aux():
        with np.load(EXP/'features.npz') as z: f=dict(z)
        f['texts']=np.arange(655)
        full=extended(f,new)
        train=dict(enumerate(known+ai,299))
        train.update(dict(enumerate(new,655)))
        ix=np.r_[np.arange(299),np.arange(538,655)]
        raw=fit(full,context(full),train,ix)
        two=predict_fold(full,train,ix)
        for method in ('two_stage','lexical'):
            m=two[method+'_meta']
            q=two[method+'_probs']
            for j in (0,1,2):
                vals,sep=distinct(m,np.repeat(q[j:j+1],3,axis=0),len(ix))
                raw[f'{method}{j}']=vals
                raw[f'{method}{j}_sep']=sep
        return raw
    save_once('corrected',train_aux)
    locked(DOC/'auxiliary.json',dict(tags=sha(DOC/'recheck.json'),features=sha(EXP/'features.npz'),corrected=sha(EXP/'corrected.npz')))
if __name__=='__main__':main()
