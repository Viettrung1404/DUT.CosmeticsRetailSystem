"""Partial ABSA annotations. Nothing inferred for unmentioned pairs or missing spans."""

import re
from collections import Counter
from pathlib import Path

from corpus.build import DOC, HOME, TARGETS, read, rows, sha, store
from scripts.audit import digest, root

TAX = read(root / "configs/corpus-taxonomy.json")
RULES = r"""
price pos giá (?:tiền |cả |rất |quá |siêu |khá |cũng |hơi )*(?:rẻ|tốt|hời|mềm|hợp l[ýí]|phải chăng|ổn|dễ chịu|ưu đãi)|đáng (?:đồng |với giá )?tiền|hợp túi tiền|giá trị tuyệt vời cho (?:giá tiền|tiền bạc|số tiền bỏ ra)|rẻ hơn (?:thị trường|ngoài tiệm)
price neg giá (?:cả |thì |hơi |quá |khá |rất )*(?:mắc|đắt|cao|chát)|không đáng (?:đồng )?tiền|đắt (?:quá|đỏ)|mắc quá
price neu giá (?:là |mua )?\d{2,3}\s?(?:k|nghìn|ngàn)
scent pos (?:mùi |hương |mùi hương )?(?:thơm (?:dễ chịu|lắm|mát|nhẹ|ngát|quá|phức|thoang thoảng|tươi mát)|rất thơm|siêu thơm|thơm)|(?:mùi|hương) (?:hương |thơm |rất )?(?:dễ chịu|nhẹ nhàng|dễ thương|quyến rũ|dễ ngửi|dễ thương|tươi mát)|thích mùi (?:thảo dược|thảo mộc)
scent neg (?:mùi|hương) (?:hơi |quá |rất |khá |thơm )*(?:hắc|nồng|khó chịu|hôi|khó ngửi|kinh)|(?:không|ko|k) thơm (?:lắm|gì cả)|mùi như (?:cồn|thuốc)
scent neu (?:không|ko) (?:có )?mùi|mùi (?:hoa hồng|chanh|thảo mộc|dừa|gừng|bưởi|nhân sâm|cam|bạc hà)
pack pos (?:vỏ son|bao bì|thiết kế|kiểu dáng|vỏ chai|chai lọ|mẫu mã) (?:nhìn |rất |siêu |khá )*(?:đẹp|xinh|sang trọng|tiện lợi|chắc chắn|nhỏ gọn|bắt mắt)|kích thước tiện lợi khi đi du lịch|tiện mang theo
pack neg (?:vòi|nắp|đầu bơm|đầu xịt) (?:bị )?(?:hỏng|gãy|kẹt|lỏng|khó mở|rò rỉ)|(?:không|ko) có nắp
feel pos (?:không|ko|k) (?:hề |bị |gây |làm )*(?:nhờn rít|bết dính|bết rít|bết|dính|khô môi|khô da|khô tóc|nhờn|rít)|mềm (?:mịn|mại|mượt|môi)|mịn (?:màng|mượt)|(?:tóc|môi|chất son|chất kem|da) (?:rất |khá |cũng )?(?:mềm|mịn|mượt|mướt|mát)|(?:mát lạnh và dễ chịu|cảm giác (?:thoải mái|dễ chịu|sảng khoái)|bóng mượt|giảm sự nhờn rít|hết bết dính|lâu bết|ngăn tóc bết dầu|không còn tóc rối)
feel neg (?:hơi|quá|rất|khá|bị|gây|làm) (?:khô môi|khô tóc|khô da|nhờn rít|nhờn|bết dính|bết|rít|dính|khô)|(?:môi|tóc|da) (?:bị |rất |hơi |quá |vẫn )+(?:khô|rít|bết)
feel neu (?:dạng|kết cấu|chất kem|chất son)[: ]+(?:gel|kem|lỏng|đặc|sệt|bóng|sánh)
reaction pos (?:không|ko|k) (?:hề |có |bị |gây |làm )*(?:kích ứng|dị ứng|ngứa|nổi mụn|rát|châm chích)|nhẹ nhàng (?:cho da đầu nhạy cảm|với da)
reaction neg (?:gây|bị|hơi|rất) (?:kích ứng|nổi mụn|dị ứng|ngứa|nóng rát|rát|châm chích)|nóng rát|đỏ rát
absorb pos (?:thẩm thấu|thấm|thấm hút|thấm vào da) (?:rất |khá |cực |siêu )?nhanh|nhanh thấm
absorb neg (?:rất |hơi )?lâu thấm|thấm (?:rất |hơi )?(?:chậm|lâu)|khó thấm
moisture pos (?:dưỡng ẩm|cấp ẩm|giữ ẩm|cấp nước|tăng cường độ ẩm|cung cấp độ ẩm|dưỡng ẩm và cấp nước) (?:cho da|tốt|lâu dài|rất tốt|hiệu quả|ổn|và làm mềm da)|da (?:được dưỡng ẩm|ẩm mượt|ngậm nước)
moisture neg (?:dưỡng ẩm|cấp ẩm|giữ ẩm) (?:kém|không tốt|chưa tốt)|(?:chưa|không) đủ ẩm
effect pos (?:giảm|làm mờ|mờ|hết|loại bỏ|cải thiện|ngăn ngừa) (?:sự xuất hiện của |các |vết )*(?:mụn|nám|thâm|nếp nhăn|đỏ da|sẹo mụn|dấu hiệu lão hóa|kết cấu da|tông màu da)|(?:làm sáng da|sáng da hơn|da (?:sáng|trắng|đẹp|mịn) (?:hơn|lên)|làm đều màu da|tăng độ đàn hồi cho da|phục hồi và làm trẻ hóa da|thông thoáng lỗ chân lông|điều trị lỗ chân lông hiệu quả|làn da (?:khỏe mạnh|trẻ trung) và rạng rỡ)
effect neg (?:không|chẳng|ko|chưa) (?:có |thấy )*(?:hiệu quả gì|tác dụng gì|giảm mụn|đỡ mụn|trắng lên|bớt mụn)
color pos (?:lên màu|màu sắc|màu son|màu môi|màu) (?:rất |siêu |khá |cũng )*(?:xinh|đẹp|tươi sáng|chuẩn|lên chuẩn|tươi tắn|phù hợp|đậm và tươi sáng|sống động|sang trọng)|nhiều màu sắc để lựa chọn
color neg (?:màu|màu son|lên màu|màu sắc) (?:hơi |rất )?(?:khác (?:ảnh|hình|mẫu)|kén da|không chuẩn|ko chuẩn|không giống|ko giống|xấu)
color neu (?:màu|màu son) (?:đỏ cam|hồng|đỏ|cam|nude|đỏ đất)|không màu
lasting pos (?:lâu trôi|bền màu|màu môi bền lâu|giữ màu tốt|không lem|không trôi|bám màu tốt|rất lì)
lasting neg (?:nhanh trôi|dễ trôi|mau trôi|trôi nhanh|không bền màu|bám màu kém|không lì)
apply pos (?:dễ dàng|dễ) (?:tán đều|tán|thoa|áp dụng|sử dụng|dùng)|ứng dụng mượt mà
apply neg khó (?:tán|đánh|thoa)|không đều màu
clean pos (?:làm sạch|rửa sạch|gội sạch|sạch sâu|sạch da đầu|sạch tóc|nhiều bọt|bọt nhiều|loại bỏ tạp chất|kiểm soát dầu suốt cả ngày)
clean neg (?:rửa|gội) (?:không|ko|k) sạch|không sạch|làm sạch kém
scalp pos (?:giảm gàu|sạch gàu|hết gàu|hết ngứa|không còn ngứa da đầu|tạm biệt gàu|da đầu khỏe|làm dịu da đầu|kiểm soát da đầu (?:dầu|nhờn))
scalp neg (?:bị gàu|gàu nhiều hơn|không hết gàu|không giảm gàu|nhiều gàu hơn)
loss pos (?:giảm|đỡ|hết|bớt|ngăn ngừa|giảm thiểu) (?:gãy )?rụng(?: tóc)?|(?:kích thích|thúc đẩy) (?:mọc tóc|tăng trưởng tóc)|mọc tóc con
loss neg (?:rụng (?:tóc )?(?:nhiều hơn|quá nhiều|rất nhiều)|không giảm rụng|không đỡ rụng|rụng hói)
longevity pos (?:thơm lâu|lưu hương (?:rất |khá )?(?:tốt|lâu)|giữ mùi lâu|bám mùi lâu|hương thơm bền lâu|mùi bền lâu|hương thơm lâu phai)
longevity neg (?:bay mùi nhanh|nhanh bay mùi|mau bay mùi|nhanh hết mùi|lưu hương kém|không (?:giữ mùi|thơm|lưu hương) lâu|không lưu hương)
longevity neu (?:lưu hương|giữ mùi|bám mùi) (?:được |khoảng )*\d+ (?:tiếng|giờ)
projection pos (?:tỏa|toả|lan tỏa) (?:hương |mùi )?(?:tốt|xa|tuyệt vời)
projection neg (?:tỏa|toả) (?:hương |mùi )?(?:kém|yếu)
"""
SPEC = []
for line in RULES.strip().splitlines():
    aspect, sent, pattern = line.split(" ", 2)
    SPEC.append((aspect, sent, re.compile(r"\b(?:" + pattern + r")\b", re.IGNORECASE)))

VETO = re.compile(
    r"\b(không|chẳng|đừng|ko|k|chưa|không hề|chả|chưa thấy|không được|không bị|không gây|không có|không phải|không thích|không làm|chưa biết|hy vọng|mong là|hi vọng|không thấy|không còn|hết|ngăn|đỡ|giảm|đỡ bị|không quá|không hề bị)\s*$",
    re.IGNORECASE,
)
PENDING = re.compile(
    r"chưa (?:sử dụng|xài|dùng|thử)|theo quảng cáo|không biết có|mong (?:sẽ|là)|hy vọng|hi vọng|chưa biết có",
    re.IGNORECASE,
)


def propose(text, group):
    allowed = set(TAX["common"] + TAX[group])
    possible = []
    for aspect, sent, p in SPEC:
        if aspect not in allowed:
            continue
        for match in p.finditer(text):
            a, b = match.span()
            left = re.split(r"[,.;!?\n]", text[:a])[-1]
            if VETO.search(left) or PENDING.search(left):
                continue
            if sent == "pos" and re.match(
                r"\s+(?:kém|tệ|quá nồng|không tốt|không nổi)\b", text[b:], re.IGNORECASE
            ):
                continue
            if aspect == "price" and re.search(
                r"ship|vận chuyển", left[-20:], re.IGNORECASE
            ):
                continue
            if aspect == "clean" and re.match(
                r"\s+(?:gàu|gầu)\b", text[b:], re.IGNORECASE
            ):
                continue
            possible.append(
                {
                    "start": a,
                    "end": b,
                    "aspect": aspect,
                    "sent": sent,
                    "implicit": False,
                }
            )
    result = []
    for tag in sorted(possible, key=lambda t: t["start"] - t["end"]):
        if any(
            t["aspect"] == tag["aspect"]
            and t["end"] > tag["start"]
            and t["start"] < tag["end"]
            for t in result
        ):
            continue
        result.append(tag)
    return sorted(result, key=lambda t: t["start"])


def pairs(tags):
    return {(t["aspect"], t["sent"]) for t in tags}


def make():
    manifest = read(DOC / "inventory.json")
    if sha(HOME / "train.jsonl") != manifest["files"]["train"]:
        raise ValueError("train hash")
    train = rows("train")
    weak = []
    for r in train:
        if r["tier"] != "unlabeled":
            continue
        tags = propose(r["text"], r["group"])
        if tags:
            weak.append(
                {
                    "id": r["id"],
                    "tags": tags,
                    "tier": "rules_partial",
                    "group": r["group"],
                }
            )
    # Independent of tag contents, audit the same number per group.
    audit = []
    for group in TARGETS:
        subset = sorted(
            [r for r in weak if r["group"] == group],
            key=lambda r: digest("audit1" + r["id"]),
        )
        audit.extend(r["id"] for r in subset[:30])
    saved = store(HOME / "suggestions.jsonl", weak)
    ids = store(HOME / "audit_ids.jsonl", audit)
    meta = {
        "source": manifest["files"]["train"],
        "sha": saved,
        "audit": ids,
        "code": sha(Path(__file__)),
        "groups": Counter(r["group"] for r in weak),
        "pairs": Counter(s for r in weak for _, s in pairs(r["tags"])),
    }
    store(DOC / "weak.json", meta)
    print(meta)


if __name__ == "__main__":
    make()
