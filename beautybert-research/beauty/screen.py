import json
from beauty.core import base, folds, OUT, subset
from beauty.net import Bank, train, DEVICE

CONFIGS={
 "frozen":dict(mode="frozen",evidence=0),
 "direct":dict(mode="direct",evidence=0),
 "attention":dict(mode="attention",evidence=0),
 "joint":dict(evidence=0),
 "token":dict(evidence=1),
 "aligned":dict(evidence=2),
 "focal":dict(loss="focal"),
 "asl":dict(loss="asl"),
}


def screen():
    rs=base()
    fit,stop=next(folds(rs,42))
    fit,stop=sorted(fit),sorted(stop)
    import numpy as np
    fit,stop=np.array(fit),np.array(stop)
    print(DEVICE,len(fit),len(stop),flush=True)
    for adapter,grid in [(False,CONFIGS),(True,{f"lora{r}-{lr}":dict(rank=r,lr=lr)
                                    for r in (8,16) for lr in (.0001,.0002)})]:
        bank=Bank(rs,adapter=adapter)
        for name,cfg in grid.items():
            dest=OUT/("screen-"+name+".json")
            if dest.exists():
                continue
            net,log=train(bank,fit,stop,cfg,42)
            print(name,log,flush=True)
            dest.write_text(json.dumps(dict(cfg=cfg,**log)))
            del net
        del bank


if __name__=="__main__":
    screen()
