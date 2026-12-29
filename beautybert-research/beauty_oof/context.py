"""Optional, explicitly attributed language decisions after pair classification."""
import argparse
import json
import re
import unicodedata

import numpy as np
from beauty.core import CLASSES, GROUPS, mask
from beauty_oof.blocks import data,directory,ROOT
from beauty_oof.local import BREAK
from beauty_oof.evaluate import describe
from beauty_oof.audit_v1 import paired,overlap

REACTION = re.compile(r"\b(?:(?:không|ko|k|chẳng|chưa|hông)(?:\s+hề)?\s+)?(?:(?:bị|gây|làm|thấy|có)\s+){0,2}(?:kích ứng|dị ứng|châm chích|nóng rát|bỏng rát|mẩn đỏ|nổi mẩn)\b",re.I)
UNCERTAIN = re.compile(r"\b(?:chưa (?:biết|thử|dùng|xài)|không biết|ko biết|hy vọng|hi vọng|lo là|sợ|quảng cáo|liệu|mong là)\b",re.I)
NOT = re.compile(r"(?:không|ko|k|chẳng|chưa|hông)\b",re.I)
SCENT = re.compile(r"\b(?:thơm(?: phức| dịu| nhẹ)?|hắc|hôi|nồng gắt|khó ngửi)\b",re.I)
PRAISE = re.compile(r"\b(?:màu|tone|tông)\b[^,.;!?\n]{0,32}?\b(?:đẹp|xinh|ưng|tôn da)\b",re.I)


def decisions(text,group):
    """Return only aspects with an unambiguous local decision or explicit uncertainty."""
    out,rx,smell = {},{},{}
    unknown = False
    for clause in re.finditer(r"[^,.;!?…|\n@]+",text):
        part = clause[0]
        for hit in REACTION.finditer(part):
            before,after = part[:hit.start()],part[hit.end():]
            if (UNCERTAIN.search(before) or re.match(r"\s+(?:không|ko|hay không)\b",after,re.I)
                or text[clause.end():clause.end()+1]=="?"):
                unknown = True
                continue
            if re.search(r"\b(?:giảm|ngừa|hết|tránh|chống|hạn chế|dễ|ít|hay|nếu|da bị)\s*$",before,re.I):
                continue
            key = "pos" if NOT.match(hit[0]) else "neg"
            rx.setdefault(key,(clause.start()+hit.start(),clause.start()+hit.end()))
        for hit in SCENT.finditer(part):
            left = part[:hit.start()]
            if UNCERTAIN.search(left) or re.search(r"\b(?:không|ko|chưa|k|đỡ|bớt|hết|không quá|không bị)\s*$",left,re.I):
                continue
            key = "pos" if hit[0].casefold().startswith("thơm") else "neg"
            smell.setdefault(key,(clause.start()+hit.start(),clause.start()+hit.end()))
    if rx or unknown:
        out["reaction"] = rx
    if len(smell)==2 and not UNCERTAIN.search(text):
        out["scent"] = smell
    if group=="makeup" and not BREAK.search(text) and len(text)<=60:
        hit = PRAISE.search(text)
        if hit and not UNCERTAIN.search(text) and not re.search(r"\b(?:không|k|ko|chưa|chẳng|hơi|sai|khác)\b",text,re.I):
            out["color"] = {"pos":hit.span()}
    return out


def apply(row,p):
    q = p.copy()
    for aspect,labels in decisions(row["text"],row["group"]).items():
        for s in ("pos","neg","neu"):
            q[CLASSES.index((aspect,s))] = s in labels
    return q


def audit():
    rows,rs = data()
    y = np.array([[c in {(t["aspect"],t["sent"]) for t in r["tags"]} for c in CLASSES] for r in rows])
    root = directory()
    result = {}
    for split in (42,137):
        with np.load(root/f"oof-control-pair-42-137-2026-{split}.npz") as z:
            p,control = z["pair_CDE"],z["control"]
        q = np.stack([apply(r,b) for r,b in zip(rows,p,strict=True)]) & mask(rows)
        def delta(b):
            return paired(*(v.reshape(-1,19,3) for v in (y,q,b)),rows)
        report = describe(rows,y,q,~overlap(ROOT,split,rs,len(rows)))
        report.update(changed=int((p!=q).any(1).sum()),tp_lost=int((y&p&~q).sum()),
                      tp_added=int((y&q&~p).sum()),fp_removed=int((~y&p&~q).sum()),
                      fp_added=int((~y&q&~p).sum()),vs_pair=delta(p),vs_control=delta(control))
        result[split] = report
        print(split,{k:v for k,v in report.items() if k not in ("slices","aspects","detail")})
        np.savez_compressed(root/f"context-{split}.npz",pred=q)
    (root/"context.json").write_text(json.dumps(result,indent=2))


def hybrid(rows):
    from beauty_oof.candidate import infer
    output = []
    for r,items in zip(rows,infer(rows),strict=True):
        text = unicodedata.normalize("NFC",r["text"].strip())
        patch = decisions(text,r["group"])
        found = [dict(**v,source="model") for v in items if v["aspect"] not in patch]
        for aspect,labels in patch.items():
            for sent,(a,b) in labels.items():
                found.append(dict(aspect=aspect,sent=sent,score=None,source="rule",
                                  evidence=dict(start=a,end=b,text=text[a:b])))
        output.append(found)
    return output


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    cmd = parser.add_subparsers(dest="cmd",required=True)
    cmd.add_parser("audit")
    p = cmd.add_parser("infer")
    p.add_argument("group",choices=GROUPS)
    p.add_argument("text")
    args = parser.parse_args()
    if args.cmd=="audit":
        audit()
    else:
        print(json.dumps(hybrid([vars(args)])[0],ensure_ascii=False,indent=2))
