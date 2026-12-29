"""Decisions made after the blind reread, before any model selection."""
from beauty.data import DATA, load, sha, source, store, summary, validate

# Only differences with clear textual support override AI labels.
# Keep the historical reviewed annotation, including one noise-only negative.
USE_SECOND = {
    16:"mướt hơn is an explicit sensory change",
    23:"generic praise, no shop interaction",
    24:"easy wash-off is a second, negative finish judgement",
    29:"volume complaint, no price claim",
    31:"large size relative to price is praised",
    33:"gentleness alone does not assert absence of reactions",
    34:"matte appearance alone does not assert duration",
    36:"underfilled container is a complaint",
}


def freeze():
    train,dev=load("normalized"),source("dev")
    audit=load("diff")
    assert len(audit)==38
    decisions=[]
    by_id={r["id"]:r for r in train}
    for i,d in enumerate(audit,1):
        a,b=d["original"],d["second"]
        assert a==by_id[d["id"]]
        decisions.append(dict(id=a["id"],choice="second" if i in USE_SECOND else "original",
                              reason=USE_SECOND.get(i,"retain reviewed or contextually supported reading")))
        if i in USE_SECOND:
            assert a["tier"]!="reviewed" and b["kind"]!="excluded"
            by_id[d["id"]].update(tags=b["tags"],kind=b["kind"],code=b["code"],annotation_source="ai_reread")
    store(DATA/"decisions.jsonl",decisions)
    for rs,split in [(train,"train"),(dev,"dev")]:
        for r in rs:
            assert r["split"]==split and r["schema"]=="1.0"
            validate(r)
        store(DATA/("base.jsonl" if split=="train" else "dev.jsonl"),rs)
        print(split,summary(rs))
    for field in ("family","id","text"):
        assert not {r[field] for r in train} & {r[field] for r in dev}
    assert sum(x!=y for x,y in zip(train,load("normalized"),strict=True))==len(USE_SECOND)
    store(DATA/"lock.json",{n:sha(DATA/(n+".jsonl")) for n in
        ("base","dev","overlay","normalized","blind","diff","decisions")})


if __name__=="__main__":
    freeze()
