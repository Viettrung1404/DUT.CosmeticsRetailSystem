import copy
import time
from functools import lru_cache
import numpy as np
import torch
from torch import nn
import torch.nn.functional as F

from beauty import features
from beauty.core import ASPECTS, GROUPS, CLASSES, mask, truth, f1

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
A=len(ASPECTS)
K=3*A


class Bank:
    def __init__(self,rs,encoded=None,adapter=False):
        self.rs=rs
        self.bounds=[]
        self.starts=[]
        vectors=[]
        evidence=[]
        total=1
        for r,(b,h) in zip(rs,encoded if encoded is not None else map(features.load,rs),strict=True):
            self.starts.append(total)
            total+=len(b)
            self.bounds.append(b)
            vectors.append(h[:,:2] if adapter else ((h[:,0].astype("f")+h[:,2])*.5).astype("e"))
            ev=np.zeros((len(b),K),bool)
            for t in r.get("tags",[]):
                ev[:,CLASSES.index((t["aspect"],t["sent"]))]|=(b[:,0]<t["end"])&(b[:,1]>t["start"])
            evidence.append(ev)
        self.lengths=np.array(list(map(len,self.bounds)))
        self.starts=np.array(self.starts)
        self.h=torch.as_tensor(np.concatenate([np.zeros_like(vectors[0][:1])]+vectors),device=DEVICE)
        self.ev=torch.as_tensor(np.concatenate([np.zeros((1,K),bool)]+evidence),device=DEVICE)
        self.y=torch.tensor(truth(rs),device=DEVICE,dtype=torch.float32)
        self.m=torch.tensor(mask(rs),device=DEVICE)
        self.g=torch.tensor([GROUPS.index(r["group"]) for r in rs],device=DEVICE)
        self.kind=torch.tensor([["none","service","product"].index(r.get("kind","none")) for r in rs],device=DEVICE)

    def batch(self,idx):
        n=self.lengths[idx]
        offset=np.arange(n.max())[None,:]
        ids=torch.as_tensor(np.where(offset<n[:,None],self.starts[idx,None]+offset,0),device=DEVICE)
        ix=torch.as_tensor(idx,device=DEVICE)
        return self.h[ids].float(),ids!=0,self.g[ix],self.ev[ids],self.y[ix],self.m[ix],self.kind[ix]


class LoRA(nn.Module):
    def __init__(self,linear,rank):
        super().__init__()
        self.base=linear
        self.down=nn.Linear(768,rank,bias=False)
        self.up=nn.Linear(rank,768,bias=False)
        nn.init.zeros_(self.up.weight)

    def forward(self,x):
        return self.base(x)+self.up(self.down(x))*2


@lru_cache(maxsize=1)
def ninth():
    from transformers import RobertaModel
    model=RobertaModel.from_pretrained(features.BACKBONE,local_files_only=True,weights_only=True,add_pooling_layer=False)
    return model.encoder.layer[8].requires_grad_(False)


class Beauty(nn.Module):
    def __init__(self,mode="joint",evidence=2,loss="bce",rank=0,lr=.0001):
        super().__init__()
        self.mode,self.evidence,self.loss,self.lr=mode,evidence,loss,lr
        if rank:
            self.layer=copy.deepcopy(ninth())
            att=self.layer.attention.self
            att.query=LoRA(att.query,rank)
            att.value=LoRA(att.value,rank)
        self.project=nn.Sequential(nn.LayerNorm(768),nn.Dropout(.15),nn.Linear(768,160),nn.GELU())
        self.group=nn.Embedding(5,160)
        self.token=nn.Linear(160,K)
        self.shared=nn.Linear(160,3)
        self.query=nn.Linear(160,A)
        self.kind=nn.Linear(160,3)
        self.detect=nn.Linear(160,A)
        self.drop=nn.Dropout(.2)

    def forward(self,h,valid,g):
        if hasattr(self,"layer"):
            z=self.layer(h[:,:,1],attention_mask=(~valid)[:,None,None,:].float()*-1e4)[0]
            h=(h[:,:,0]+z)*.5
        x=self.project(h)
        x=self.drop(x+.08*self.group(g)[:,None])
        invalid=~valid[:,:,None]
        xmean=(x*valid[:,:,None]).sum(1)/valid.sum(1,keepdim=True)
        att=self.query(x).masked_fill(invalid,-1e4).softmax(1)
        tok=self.token(x).view(*x.shape[:2],A,3)
        if self.mode=="joint":
            tok=tok+.45*self.shared(x)[:,:,None]
        tok=tok.flatten(2).masked_fill(invalid,-1e4)
        peak=tok.amax(1)
        if self.mode=="frozen":
            pair=self.token(xmean)
        elif self.mode=="direct":
            pair=peak
        else:
            focus=(att[:,:,:,None]*tok.unflatten(-1,(A,3))).sum(1).flatten(1)
            pair=.6*peak+.4*focus
        asp=self.detect(x).masked_fill(invalid,-1e4).amax(1)
        return pair,asp,tok,att,self.kind(xmean)


def posterior(model,out,m):
    z,a,_,_,kind=out
    p=z.sigmoid()
    if model.mode=="joint":
        p=p*a.sigmoid().repeat_interleave(3,1).pow(.35)*kind.softmax(1)[:,2:].pow(.2)
    return p*m


def objective(model,out,batch):
    logits,a,tok,att,kind=out
    _,valid,_,ev,y,m,k=batch

    def bce(z,target,keep,pos):
        term=F.binary_cross_entropy_with_logits(z,target.float(),reduction="none")
        if model.loss!="bce":
            prob=z.sigmoid()
            if model.loss=="asl":
                neg=(prob-.05).relu()
                term=torch.where(target.bool(),term*(1-prob),-torch.log1p(-neg)*neg.pow(3))
            else:
                term=term*(prob-target.float()).square()
        return (term*keep*(1+(pos-1)*target.float())).sum()/keep.sum().clamp_min(1)

    loss=bce(logits,y,m,7)
    if model.mode=="joint":
        loss=loss+.45*bce(a,y.unflatten(1,(A,3)).amax(2),m[:,::3],3)+.07*F.cross_entropy(kind,k)
    if model.evidence:
        token_mask=valid[:,:,None]&m[:,None,:]
        loss=loss+.55*bce(tok,ev,token_mask,25)
        if model.evidence==2:
            gold=ev.unflatten(-1,(A,3)).any(3)
            align=(att*gold).sum(1)
            hit=gold.any(1)
            loss=loss-.055*(torch.log(align.clamp_min(1e-7))*hit).sum()/hit.sum().clamp_min(1)
    return loss


def batches(bank,idx,bs):
    order=idx[np.argsort(bank.lengths[idx],kind="stable")]
    return [order[i:i+bs] for i in range(0,len(order),bs)]


@torch.no_grad()
def predict(model,bank,ids,explain=False):
    model.eval()
    result=np.zeros((len(bank.rs),K))
    spans={}
    for ix in batches(bank,ids,32):
        b=bank.batch(ix)
        out=model(*b[:3])
        result[ix]=posterior(model,out,b[5]).cpu().numpy()
        if explain:
            for j,i in enumerate(ix):
                spans[i]=out[2][j,:bank.lengths[i]].sigmoid().cpu().numpy()
    return (result[ids],spans) if explain else result[ids]


def train(bank,fit,stop,cfg,seed,epochs=8):
    start=time.perf_counter()
    torch.manual_seed(seed)
    rng=np.random.default_rng(seed)
    model=Beauty(**cfg).to(DEVICE)
    params=[[],[]]
    for name,p in model.named_parameters():
        if p.requires_grad:
            params[int(name.startswith("layer."))].append(p)
    opt=torch.optim.AdamW([dict(params=params[0],lr=.002),dict(params=params[1],lr=model.lr)],weight_decay=.01)
    bs,acc=(4,4) if cfg.get("rank") else (32,1)
    logs=[]
    top=-1
    for epoch in range(epochs):
        model.train()
        groups=batches(bank,rng.permutation(fit),bs)
        rng.shuffle(groups)
        opt.zero_grad(set_to_none=True)
        for j,ix in enumerate(groups):
            b=bank.batch(ix)
            loss=objective(model,model(*b[:3]),b)
            (loss/min(acc,len(groups)-(j//acc)*acc)).backward()
            if (j+1)%acc==0 or j==len(groups)-1:
                nn.utils.clip_grad_norm_(model.parameters(),1.)
                opt.step()
                opt.zero_grad(set_to_none=True)
        if stop is None:
            continue
        p=predict(model,bank,stop)
        y=bank.y[torch.as_tensor(stop,device=DEVICE)].bool().cpu().numpy()
        score=max(float(f1(y,p>=q)) for q in np.arange(.15,.86,.05))
        logs.append(score)
        if score>top:
            top,best,state=score,epoch+1,copy.deepcopy(model.state_dict())
        elif epoch+1-best>=2:
            break
    if stop is not None:
        model.load_state_dict(state)
    if DEVICE=="cuda":
        torch.cuda.synchronize()
    return model,dict(curve=logs,best=best if stop is not None else epochs,
                      seconds=time.perf_counter()-start,
                      vram_mb=torch.cuda.max_memory_allocated()/2**20 if DEVICE=="cuda" else 0)
