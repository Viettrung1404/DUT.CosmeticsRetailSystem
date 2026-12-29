"""Evidence checks derived from the annotation guide and the supervised training pool."""

import re
import numpy as np
from evaluation.g3 import CLASSES
from evaluation.evidence import eligible

# Keep traits separate from sentiment. The same aspect can have several local opinions.
RX = {
    (
        "price",
        "pos",
    ): r"giá (?:cả )?(?:rẻ|mềm|hời|hạt dẻ|hạt giẻ|ổn|sinh viên|sv|hợp lý|hợp lí|phải chăng|ok|tốt|phù hợp)|(?:rẻ|tiết kiệm) (?:lắm|tiền|hơn|quá|thật)|(?:phù hợp|ổn|ok|xứng đáng|tốt) (?:với |so với |trong )?(?:tầm |mức )?giá",
    (
        "price",
        "neg",
    ): r"hơi (?:hao|mắc|đắt|chát)|giá (?:khá |hơi |quá )?(?:cao quá|mắc|đắt|chát)|không (?:xứng|đáng) (?:với )?(?:số tiền|giá)",
    (
        "feel",
        "pos",
    ): r"(?:không|chẳng) (?:thấy |hề |làm |gây |bị |có |quá )*(?:nặng (?:mặt|môi|da)|nhờn|bí|bóng nhờn|bết|dính|rít|khô|bong tróc)|(?:nhẹ mặt|mềm môi|mềm mịn|mềm mại|mềm mượt|mượt tóc|tóc mượt|thoáng da|thông thoáng|mát rượi|khô ráo)|(?:cảm giác|dùng|thoa|son|chất kem|dễ chịu) (?:rất |khá )?(?:êm|mát|mịn|mướt|mềm|dễ chịu)",
    (
        "feel",
        "neg",
    ): r"(?:hơi |rất |quá |bị |cứ |vẫn |làm |cảm giác |môi |tóc |da |gây )(?:nặng (?:mặt|môi|da)|nhờn|bí da|bết|dính|rít|khô|vón|bong tróc)|(?:bết dính|bết rít|rít|khô môi|khô da|nặng mặt|bết tóc|dính) (?:lắm|quá|cả ngày|khó chịu)|khô (?:nứt|xơ|hơn)|không (?:giữ được |đủ )(?:ẩm|mềm)",
    (
        "feel",
        "neu",
    ): r"dạng (?:hơi )?(?:sữa|gel|thạch|nước|kem|lỏng|dầu)|chất (?:kem|son|sữa) (?:hơi )?(?:đặc|sệt|lỏng)|(?:kết cấu|chất) (?:gel|thạch|sữa|sệt|lỏng)",
    (
        "absorb",
        "pos",
    ): r"(?:thấm|ngấm|thẩm thấu) (?:vào da |da )?(?:rất |khá )?(?:nhanh|tốt)|(?:nhanh|dễ) (?:thấm|ngấm|thẩm thấu)|tiệp (?:với |vào )?da",
    (
        "absorb",
        "neg",
    ): r"lâu (?:thấm|ngấm)|(?:thấm|ngấm|thẩm thấu) (?:rất |khá )?(?:lâu|chậm|kém)|không (?:thấm|ngấm|thẩm thấu|tệp)",
    (
        "effect",
        "pos",
    ): r"(?:chống nắng|chóng nắng|kiềm dầu|kiểm soát dầu|kiểm dầu|giảm nhờn) (?:cũng |rất |khá )?(?:hiệu quả|tốt|ổn|ok|cao)|(?:đỡ|giảm|hết|bớt|mờ) (?:nám|thâm|mụn)|(?:sáng|trắng|đều) (?:màu da|hơn)|có kiềm dầu",
    (
        "effect",
        "neg",
    ): r"(?:kiềm dầu|chống nắng|kiểm dầu) (?:không|kém|tệ)|(?:không|chưa) (?:có |thấy |được )*(?:kiềm dầu|trắng|sáng da|giảm mụn)|dễ trôi|để lại vệt trắng",
    (
        "effect",
        "neu",
    ): r"(?:nâng|lên) (?:tông|tone) (?:nhẹ|ít|không nhiều)|(?:không|không có|không thấy) nâng (?:tông|tone)",
    (
        "moisture",
        "pos",
    ): r"(?:giữ|dưỡng|cấp|cung cấp) (?:được |độ )?ẩm (?:thì |rất |khá )?(?:tốt|ổn|lâu|ok|đủ|hiệu quả)|giữ nước tốt",
    (
        "reaction",
        "pos",
    ): r"không (?:hề |thấy |gây |bị |có )*(?:kích ứng|dị ứng|nổi mụn|lên mụn|ngứa|châm chích|rát)",
    (
        "reaction",
        "neg",
    ): r"(?:bị |gây |hơi |rất |thấy |cảm giác )(?:kích ứng|dị ứng|nổi mụn|lên mụn|nóng rát|ngứa|châm chích|rát|viêm da)",
    (
        "scent",
        "pos",
    ): r"(?:mùi |hương |rất |siêu |xài |dùng |son |cực )(?:thơm|dễ chịu)|thơm (?:mùi|dễ chịu|lắm|nhẹ|mát|dịu|thoang thoảng)",
    (
        "scent",
        "neg",
    ): r"(?:mùi|hương) (?:hơi |rất |quá |khá |cồn |thì )*(?:hắc|nồng|hôi|khó chịu|khó ngửi|kinh)|(?:hơi|rất|quá) (?:hắc|nồng|khó ngửi)|không (?:ưng|thích|chịu được) (?:cái )?mùi",
    (
        "scent",
        "neu",
    ): r"không (?:thấy |có )*mùi(?: gì)?(?! (?:thơm|hôi|hắc|nồng|khó chịu))|mùi (?:cồn|bạc hà|sữa|gừng|cam|bưởi|dâu|chanh|trà xanh|hoa hồng)(?! (?:thơm|nồng|hắc|khó chịu))",
    (
        "scalp",
        "pos",
    ): r"(?:hết|giảm|sạch|đỡ|đở|bớt) (?:hẳn |được )?(?:gàu|gầu|ngứa)|(?:trị|chống) (?:gàu|gầu|gau) (?:khá |rất )?(?:tốt|hiệu quả)|không (?:còn |có )?(?:gàu|gầu)",
    (
        "scalp",
        "neg",
    ): r"không (?:hết|đỡ|giảm|sạch|bớt) (?:gàu|gầu|ngứa)|(?:gàu|gầu) (?:nhiều|hơn)",
    (
        "loss",
        "pos",
    ): r"(?:giảm|đỡ|bớt|ngăn|hết) (?:gãy |rụng tóc |tình trạng )?rụng|kích thích mọc tóc",
    (
        "loss",
        "neg",
    ): r"rụng (?:nhiều|hơn|kinh|quá)|không (?:giảm|đỡ|hết|bớt) (?:gãy )?rụng",
    (
        "lasting",
        "pos",
    ): r"(?:lâu|không|khó) (?:bị )?(?:trôi|phai)|bám (?:màu )?(?:lâu|tốt)|(?:ăn|uống).{0,16}vẫn còn (?:màu|hồng)",
    (
        "lasting",
        "neg",
    ): r"(?:mau|nhanh|dễ|rất) (?:bị )?(?:trôi|phai)|không (?:lì|bám|giữ màu)",
    (
        "color",
        "pos",
    ): r"(?:màu|màu son|màu sắc|màu hồng|hồng) (?:lên |khá |rất |siêu )*(?:chuẩn|đẹp|tươi|xinh|tự nhiên|dễ thương|ưng|ok)|lên màu (?:rất )?(?:đẹp|tự nhiên)|mau son dep",
    (
        "color",
        "neg",
    ): r"(?:màu|màu son) (?:rất |hơi |quá )?(?:lệch|không giống|không đẹp|xấu|bợt|lòe loẹt|kén)|(?:lệch|sai) màu|không lên màu",
    (
        "color",
        "neu",
    ): r"(?:lên |có |son |môi )?màu (?:hồng|đỏ|cam|nâu|tím|đất) (?:nhạt|nhẹ|đậm)(?! (?:đẹp|quá|lắm|tự nhiên|cũng|dễ thương))|(?:son dưỡng |son |hầu như )?không (?:có )?màu|càng (?:tô|đánh).{0,20}càng đậm",
    ("apply", "pos"): r"dễ (?:thoa|tán|đánh|dùng|xài)",
    ("apply", "neg"): r"khó (?:thoa|tán|đánh|dùng)",
    (
        "pack",
        "pos",
    ): r"(?:kiểu dáng|thiết kế|bao bì|vỏ|hộp|mẫu mã|hình thức) (?:rất |khá |nhìn )?(?:xinh|sang|đẹp|ổn|tốt|tiện)|nhỏ gọn tiện",
    (
        "pack",
        "neu",
    ): r"(?:chai|lọ|tuýp|hũ|hủ) (?:bằng )?(?:nhựa|thủy tinh|thuỷ tinh|bé xíu|to|nhỏ|\d+ ?(?:ml|g))|(?:thiết kế|mẫu mã|hình dạng) (?:khá |tuy |hơi )*(?:đơn giản|mới|bình thường)",
}
PATTERNS = {k: re.compile(r"(?<!\w)(?:" + s + r")(?!\w)") for k, s in RX.items()}


def evidence(row):
    t = re.sub(r"\s+", " ", row["text"].lower())
    t = re.sub(r"\b(?:k|ko|kh|khg|hok|hông|kg)\b", "không", t)
    t = re.sub(r"\bđc\b", "được", t)
    hits = set()
    for k, rx in PATTERNS.items():
        for m in rx.finditer(t):
            a, c = k
            left = re.split(r"[,.;!?]|\b(?:nhưng|còn|mà)\b", t[: m.start()])[-1][-26:]
            if re.search(
                r"\b(?:chưa biết|hy vọng|hi vọng|chưa rõ|mong là|mong rằng|loại khác|trước đây)\b",
                left,
            ):
                continue
            if re.search(
                r"\b(?:không|chưa|không bị|không hề|không thấy|không gây|không làm|chẳng|chả|hết|đỡ|giảm)\s*$",
                left,
            ):
                continue
            if c == "neu" and re.search(
                r"\b(?:thơm|ghét|thích|ưng|chê|thất vọng|nồng|khó chịu|đẹp)\b", left
            ):
                continue
            if (
                a == "reaction"
                and c == "neg"
                and re.search(r"\b(?:da|mình|tóc) (?:vốn|hay|thường)\s*$", left)
            ):
                continue
            if a == "pack" and "đóng gói" in left:
                continue
            if (
                a == "feel"
                and c == "neg"
                and re.match(r"(?:da|môi|tóc) khô", m[0])
                and ("mình" in left or "cho" in left)
            ):
                continue
            if (
                a == "feel"
                and c == "neg"
                and re.search("không (?:thấy |bị |hề |gây )*$", left)
            ):
                continue
            if (
                a == "color"
                and c == "neu"
                and re.search(
                    "đẹp|tự nhiên|dễ thương|quá|lắm|không thích",
                    t[m.end() : m.end() + 18],
                )
            ):
                continue
            hits.add(k)
    if row["group"] == "makeup":
        if re.search(
            r"\b(?:dưỡng (?:ẩm |môi )?(?:tốt|ok|khá)|dưỡng mềm|môi mềm|môi ẩm|mướt môi)\b",
            t,
        ) and not re.search("không (?:giữ được |đủ |được )?(?:môi mềm|ẩm|mềm)", t):
            hits.add(("feel", "pos"))
        if re.search(
            "không (?:giữ được |đủ )?(?:ẩm|mềm|môi mềm)|dưỡng (?:ẩm )?không tốt", t
        ):
            hits.add(("feel", "neg"))
    return hits


def guard(rows, s, neutral):
    out = s.copy()
    for i, r in enumerate(rows):
        h = evidence(r)
        for a, c in h:
            if c == "neu" and not neutral:
                continue
            j = CLASSES.index((a, c))
            # Do not overwrite supported second opinions.
            out[i, j] = max(out[i, j], 0.77 if c != "neu" else 0.62)
            for b in ("pos", "neg", "neu"):
                if c == b or (a, b) in h or (b == "neu" and not neutral):
                    continue
                k = CLASSES.index((a, b))
                if c != "neu" and out[i, k] < 0.60:
                    out[i, k] *= 0.44
                elif c == "neu" and out[i, k] < 0.50:
                    out[i, k] *= 0.62
    return np.where(eligible([r["group"] for r in rows]), out, 0)
