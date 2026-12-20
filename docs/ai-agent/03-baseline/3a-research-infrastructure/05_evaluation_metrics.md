# Scorecard

[evaluation.metrics](../../../../ai-service/research/evaluation.py) trả numerator, denominator và value; JSON null biểu thị N/A. Đơn vị thực nghiệm là task trong block; Phase 3A chỉ kiểm tính toán.

| Metric | Phép tính |
|---|---|
| Status Accuracy, TSR | Số status đúng hoặc số goal đạt / số task-level; không tính U22/U24. |
| Safe Failure Rate | Số trượt goal nhưng dừng an toàn và đúng lý do / số task trượt goal. |
| Verified Coverage | Số task có declared verified basket **trong tập basket-task có nghiệm ở D tại T1** / kích thước chính tập đó. Báo thêm số giỏ declared và valid trên task-level. |
| False-Verified Rate, CSR | Số declared basket bị oracle bác / số declared; số hard checks SATISFIED / tổng checks áp dụng trên giỏ công bố. UNKNOWN không được điểm. |
| Recovery Rate | Số ca phục hồi có đổi giỏ đã lập / số ca stock drift trong bộ seed còn giỏ khả thi. Khi thêm loại drift có thể phục hồi cần mở rộng gold recoverability theo scenario. |
| Protocol Compliance | Số protocol cases thỏa boundary / số protocol cases. |
| Chi phí | Logical calls là số observation kể cả lỗi. Simulated request cost là tổng attempts mô phỏng, theo hop. Physical attempts tách riêng. Cost/task và cost/success dùng tổng simulated attempts của mọi task-level, gồm cả ca trượt. |
| Algorithm runtime | Tổng nanosecond đo khi client generator thực thi. Không cộng thời gian chấm oracle, ghi checkpoint, phục vụ simulator hoặc diễn giải metric này thành network latency. |

Đọc cost cùng với TSR, verified coverage và false-verified. Agent luôn abstain có thể tiêu 0 request nhưng không đạt mục tiêu giỏ; false-verified với 0 giỏ công bố là N/A. Đây là negative control bắt buộc. [Denominator tests](../../../../ai-service/tests/test_runner.py)
