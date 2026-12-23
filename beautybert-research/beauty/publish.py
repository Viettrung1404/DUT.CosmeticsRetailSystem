"""Write only aggregate evidence to docs. No text, IDs, logits or checkpoints."""
from collections import Counter
import json
import numpy as np
from beauty.core import OUT, DATA, base, mask, load, metrics, read, sha, truth, f1, ASPECTS
from corpus.release import signatures
from beauty.data import DOC, summary
from beauty.report import slices, repetition


def compute():
    train=base()
    dev=load("dev")
    audit={}
    second=load("blind")
    by_id={r["id"]:r for r in load("normalized")+dev}
    for split in ("train","dev"):
        rs=[r for r in second if r["split"]==split]
        first=[by_id[r["id"]] for r in rs]
        a,b=truth(first),truth(rs)
        audit[split]=dict(read(DATA/"audit.json")[split],
            aspect_micro=float(f1(a.reshape(len(a),-1,3).any(2),b.reshape(len(b),-1,3).any(2))),
            groups=Counter(r["group"] for r in rs))
    quality={}
    for name in ("base","train1","train2","train3","dev"):
        rs=load(name)
        y=truth(rs)
        repeated=repetition(rs)
        quality[name]=dict(summary(rs),sha256=sha(DATA/(name+".jsonl")),
            sources=Counter(r["source"] for r in rs),lines=len(set(r["family"] for r in rs)),
            support=dict(zip(ASPECTS,map(int,y.reshape(len(rs),-1,3).sum((0,2))))),
            repeated=sum(bool(signatures(r)&repeated) for r in rs),
            opposite=int((y[:,::3]&y[:,1::3]).any(1).sum()))
    screens={p.stem[7:]:read(p) for p in OUT.glob("screen-*.json")}
    cv={}
    for stage in "0123":
        cv[stage]={}
        for group in ("cv","aug"):
            table=read(OUT/(group+stage+".json"))
            for name in table["42"]:
                vals=[v[name] for v in table.values()]
                cv[stage][name]={k:sum(r[k] for r in vals)/2 for k in vals[0] if k not in ("n","tp","fp","fn")}
    selected=read(OUT/"selected.json")
    winner=selected["winner"]
    stage,method=winner[1],winner[3:]
    key="aug" if method.startswith("phrase") else "pred"
    checks={}
    shared=repetition(train)
    for seed in (42,137):
        with np.load(OUT/f"{key}-{stage}-{seed}.npz") as data:
            checks[str(seed)]=slices(train,truth(train),data[method],shared)
    for n,result in selected["results"].items():
        with np.load(OUT/f"{n}-dev.npz") as data:
            pred=data["pred"]
            assert pred.shape==(len(dev),57) and not pred[~mask(dev)].any()
            assert metrics(truth(dev),pred)==result["overall"]
            cfg=read(OUT/n/"config.json")
            np.testing.assert_array_equal(pred,(data["prob"]>=cfg["thresholds"])&mask(dev))
            result["checkpoints"]=cfg["checkpoints"]
    return dict(quality=quality,audit=audit,screen=screens,cv=cv,internal=checks,dev=selected)


def table(data):
    cols=["micro","macro_aspect","macro_sent","pos","neg","neu"]
    lines=["| Cấu hình | F1 cặp | Macro khía cạnh | Macro cảm xúc | Khen | Chê | Trung lập |",
           "|---|---:|---:|---:|---:|---:|---:|"]
    for name,v in data.items():
        lines.append("| "+name+" | "+" | ".join(f"{100*v[k]:.2f}" for k in cols)+" |")
    return "\n".join(lines)


def export(d):
    md=["# BeautyBERT v1 · Kết quả thực nghiệm",
        "Các bảng F1 tính theo %. Xem [phương pháp và giới hạn](REPORT.md) và [số liệu chi tiết](metrics.json).",
        "## Sàng lọc trên một phần train",
        "Cột tốt nhất dùng chung phần xác thực để chọn epoch và thử ngưỡng. VRAM là mức đỉnh bộ nhớ cấp phát bởi PyTorch trong tiến trình.",
        "| Cấu hình | Epoch | Tốt nhất | Giây | MiB | Micro-F1 từng epoch (%) |\n|---|---:|---:|---:|---:|---|"]
    rows=[]
    for name,v in d["screen"].items():
        curve=" → ".join(f"{100*x:.2f}" for x in v["curve"])
        rows.append(f"| {name} | {v['best']} | {100*max(v['curve']):.2f} | {v['seconds']:.1f} | {v['vram_mb']:.1f} | {curve} |")
    md.append("\n".join(rows))
    md[-2:]=["\n".join(md[-2:])]
    for stage,results in d["cv"].items():
        size=d["quality"]["train"+stage if stage!="0" else "base"]["n"]
        md.extend([f"## Học từ kho {size} câu", "Trung bình hai lần chia, mỗi lần gộp dự đoán ngoài fold của 3.498 câu gốc.",
                   table({k:v for k,v in results.items() if k!="full_language"})])
        if stage=="0":
            md.extend(["So sánh trên phạm vi nhãn tương thích với pilot, chỉ giữ tóc, son và da mặt.",
                       "| Cấu hình | Micro-F1 cặp (%) |\n|---|---:|\n"+"\n".join(
                            f"| {k} | {100*v['compatible']:.2f} |" for k,v in results.items() if "compatible" in v)])
    md.extend(["## Ba ứng viên trên dev",table({k:v["overall"] for k,v in d["dev"]["results"].items()})])
    winner=d["dev"]["winner"]
    res=d["dev"]["results"][winner]
    md.extend([f"## {winner} trên dev",table(res["slices"]),
               "Nhóm service và none không có cặp thật. Kiểm tra số dương tính giả trong metrics.json.",
               "| Khía cạnh | Số cặp thật | F1 phát hiện | F1 cặp | Dư | Thiếu |\n|---|---:|---:|---:|---:|---:|\n"+"\n".join(
                   f"| {a} | {v['support']} | {v['detect']*100:.2f} | {v['pair']*100:.2f} | {v['fp']} | {v['fn']} |"
                   for a,v in res["aspect"].items()),
               "## Kiểm tra bổ sung trên train theo dòng",
               table({f"{seed} · {g}":v["slices"][g] for seed,v in d["internal"].items() for g in ("hair","makeup","novel","opposite")})])
    (DOC/"BENCHMARK.md").write_text("\n\n".join(md)+"\n",encoding="utf8")
    (DOC/"metrics.json").write_text(json.dumps(d,indent=2,ensure_ascii=False)+"\n",encoding="utf8")


if __name__=="__main__":
    export(compute())
