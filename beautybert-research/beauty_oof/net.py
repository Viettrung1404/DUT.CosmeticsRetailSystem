"""Joint ASL ablation adapted from beauty.net. Keep the locked v1 trainer intact."""
import copy
import time
import numpy as np
import torch
from torch import nn
import torch.nn.functional as F

from beauty.net import Beauty, DEVICE, A, K, batches, predict, posterior
from beauty.core import f1


class PairBeauty(Beauty):
    def __init__(self, alignment, loss='asl'):
        super().__init__(loss=loss)
        if alignment not in ('union','pair'):
            raise ValueError(alignment)
        self.alignment = alignment
        self.query = nn.Linear(160, K)

    def forward(self, h, valid, g):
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
        pair=.6*peak+.4*(att*tok).sum(1)
        asp=self.detect(x).masked_fill(invalid,-1e4).amax(1)
        return pair,asp,tok,att,self.kind(xmean)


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
            gold=ev if model.alignment=="pair" else gold.repeat_interleave(3,dim=2)
            align=(att*gold).sum(1)
            hit=gold.any(1)
            loss=loss-.055*(torch.log(align.clamp_min(1e-7))*hit).sum()/hit.sum().clamp_min(1)
    return loss


def train(bank,fit,stop,cfg,seed,epochs=8):
    start=time.perf_counter()
    torch.manual_seed(seed)
    rng=np.random.default_rng(seed)
    model=PairBeauty(**cfg).to(DEVICE)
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
