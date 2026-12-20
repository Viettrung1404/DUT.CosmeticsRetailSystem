# Chính sách kiểm chứng và Resource Budget Manager

**Trạng thái S.** Gồm task slots đã phân hard/soft, principal scope, tập giỏ trong C, evidence theo predicate–SKU–store–giỏ–phiên, history ψ và vector budget b. Observation là value/UNKNOWN/lỗi, nguồn, scope/edition, completeness, reliability, observedAt, version/expiry nếu có. Importance xác định tổn thất của một quyết định sai hoặc số giỏ bị ảnh hưởng; mọi hard predicate đều bắt buộc. Action thuộc registry gồm hỏi slot, lấy detail/label, stock, quote, reuse evidence đủ điều kiện, loại giỏ, đổi giỏ, abstain/stop. Không dùng confidence của LLM làm nhãn full.

| Policy | Phần thăm dò, khi nào đọc lại | Hành vi final giống nhau |
|---|---|---|
| A · Always Verify | Đọc lại evidence có thể thu mỗi khi decision yêu cầu nó; không gọi lại vô hạn nguồn đã biết không đủ. | Kiểm đúng SKU, STORE, đủ nhãn theo scope, final stock và basket quote, quyền và budget. |
| F · Fixed TTL | TTL riêng cho từng loại evidence, chọn trên dev. Reuse khi còn hạn, đúng khóa và không bị invalidation. | Cùng hard gate và reserve. Có event invalidation thì cả F và E đều nhận được. |
| H · Thứ tự kiểm theo chi phí | Cùng TTL như F, thứ tự tĩnh theo qᵢ/cᵢ (q là xác suất check loại candidate trên dev, c là cost đo được). Nếu thiếu mẫu, dùng rẻ trước và tie-break cố định. | Cho phép dừng sớm ở candidate sai, mọi giỏ công bố phải qua final. |
| E · Adaptive | Cập nhật priority theo observation hiện tại, độ cũ, độ phủ và khả năng quyết định thay đổi; thử tối đa một lần sửa. | Cùng giới hạn với H. Không nới TTL cứng hoặc bỏ kiểm để đạt chỉ tiêu chi phí. |

**Vì sao H mạnh.** Với hai test độc lập cho một phép hội và dừng khi gặp fail, chi phí kỳ vọng kiểm i rồi j bằng cᵢ+(1−qᵢ)cⱼ. Đổi thứ tự có lợi khi qᵢ/cᵢ ≥ qⱼ/cⱼ. Hoán đổi từng cặp cho thứ tự tối ưu trong trường hợp đơn giản này. Các điều kiện độc lập, cost cố định, test nhị phân và không có reuse có thể sai trên catalog. Đó là lý do so trực tiếp E với H. [SBFE](https://arxiv.org/abs/1303.0726)

**VOI và priority.** Với quyết định d (chọn giỏ, loại, hỏi, dừng) và loss L(d,θ), đặt R(ψ)=min_d E[L(d,θ)|ψ]. VOI một bước của test a là R(ψ)−EₒR(ψ∪{a=o}); tối đa hóa VOI trừ chi phí phụ thuộc thang đo utility. Bản thực dụng v2 dùng tổng wᵢ·P(giải quyết unknown hoặc đổi quyết định i|ψ,a) / c(a). Xác suất đổi mà hậu quả nhỏ chưa chắc đáng đọc. Gộp các predicate phụ thuộc theo **quyết định giỏ**, tránh thưởng hai lần cùng chứng cứ; xác suất chỉ là proxy ước lượng trên dev theo field, độ cũ, khoảng cách tới ngưỡng, source/edition và kết quả trước. Dùng smoothing về tỷ lệ loại nguồn khi ít mẫu, báo calibration theo bucket/Brier nếu có nhãn. c(a)>0 gồm HTTP vật lý, latency và token chuẩn hóa theo cap với trọng số khóa trước test. Đánh giá từng thành phần bằng đơn vị gốc. Với fixture nhỏ có prior được định nghĩa rõ, có thể tính policy tối ưu bằng duyệt cây quyết định làm cận tham chiếu offline, ghi rõ oracle được biết prior nào. [VOI](https://arxiv.org/abs/1401.3474) · [Adaptive submodularity](https://arxiv.org/abs/1003.3967)

**Invalidation và dừng.** Đổi biến thể, principal, giỏ, coupon, store, edition, hết TTL hoặc resume sẽ invalidate các khóa liên quan. Nguồn tương phản cần đọc nguồn có thẩm quyền; khi không phân xử được giữ UNKNOWN. Tuổi HTTP response không xác nhận thời điểm cập nhật dữ liệu gốc. Nếu detail chỉ có key ingredients, refetch cùng version không giải quyết phủ định. Hai lượt stock + một preview là reserve tối thiểu cho hai SKU, cộng mọi detail cần đọc lại. Không giả sử có snapshot nguyên tử. Báo mốc từng observation.

```text
Nhận task; kiểm quyền và privacy; thiếu quyết định của khách thì hỏi.
Tại mỗi stage, vô hiệu hóa evidence theo cùng luật cho mọi policy.
Trong khi còn ứng viên và thời hạn:
  Loại giỏ có predicate VIOLATED; giữ riêng giỏ còn UNKNOWN.
  Dành trước chi phí final khả thi cho giỏ đang xét.
  Nếu đủ thông tin để chốt: thực hiện final, cập nhật ledger từng attempt.
    Nếu tất cả hard SATISFIED: trả verified kèm phạm vi và thời gian.
    Nếu drift và còn một lần sửa đủ quỹ: đổi giỏ, đánh dấu đã sửa.
  Nếu còn test hữu ích và đủ chi phí ngoài reserve: chọn theo policy, quan sát.
  Nếu không có tiến triển: kết thúc theo nguyên nhân (thiếu evidence, budget, lỗi nguồn).
Khi miền đã kiểm hết: cấp no_match trong C hoặc proof trong D có certificate.
```

Ưu tiên pilot bằng solver deterministic, slot gold và replay. Chỉ đưa LLM vào parsing/routing khi kết quả component cho thấy có giá trị. Đây là đặc tả ứng viên, chưa triển khai.
