# BeautyBERT · Kết luận Gate 3 lần 2

**Giữ PhoBERT trong nghiên cứu. Chưa mở P14.** Cấu hình kết hợp PhoBERT và từ vựng đã vượt đối chứng từ vựng mạnh nhất theo tiêu chí 3B. Chất lượng phát hiện phản hồi tiêu cực và trung lập vẫn thiếu cho 3A. Kiểm tra mù cùng người chưa đạt ngưỡng về cảm xúc.

[Kế hoạch trước khi xem nhãn](PLAN.md) · [Lộ trình và nhật ký](ROADMAP.md) · [Chất lượng nhãn](quality.json) · [Kết quả tự động](results.json) · [Kiểm chứng](verification.json) · [Quyết định](gate.json)

## 1. Hai câu hỏi cần phân biệt

| Câu hỏi trên 299 câu phát triển | So sánh micro-F1 cặp | Chênh lệch | Khoảng 95% |
|---|---|---:|---:|
| Thêm 60 câu có giúp cùng một phương pháp học tốt hơn? | 72,61% → 73,74% | +1,14 điểm | −0,85 đến +3,29 |
| Sau khi thêm dữ liệu, nhánh có PhoBERT hơn đối chứng mạnh nhất bao nhiêu? | 70,43% → 73,74% | +3,31 điểm | +0,88 đến +5,79 |

Đã tính chênh lệch từ số chưa làm tròn. Khoảng thứ nhất chứa 0, nên chưa thể quy chắc chắn mức tăng cho lô bổ sung. Khoảng thứ hai dương và chênh lệch quan sát vượt 3 điểm, đạt **Gate 3B** trên lô phát triển. Cận dưới chỉ là 0,88 điểm, nên chưa thể khẳng định lợi thế tối thiểu luôn là 3 điểm. Khi lấy đối chứng tốt nhất riêng trong từng lượt bootstrap, khoảng thăm dò vẫn dương, từ +0,60 đến +5,54 điểm.

Đối tượng so sánh là cấu hình cố định **context**, đã chọn trước khi nhận nhãn mới. Điểm 70,74% trong lần xét trước thuộc quy trình chọn giữa nhiều cấu hình. Mốc so sánh cùng phương pháp là 72,61%. Nhánh context dùng cả embedding PhoBERT và đặc trưng từ vựng. Đây là lợi thế của hệ kết hợp trong thí nghiệm này, chưa tách được mọi yếu tố kiến trúc hoặc lợi ích trên ngành mới.

## 2. Gate 3A · Chưa đạt cả sáu ngưỡng

| Chỉ số | Trước bổ sung | Sau bổ sung | Cần đạt |
|---|---:|---:|---:|
| Micro-F1 cặp | 72,61% | 73,74% | 75% |
| Macro-F1 khía cạnh | 74,04% | 77,984% | 78% |
| Macro-F1 cảm xúc trên khía cạnh thật | 58,28% | 61,52% | 65% |
| F1 cặp tiêu cực | 46,46% | 52,73% | 60% |
| F1 cặp trung lập | 31,03% | 35,44% | 50% |
| Ngành thấp nhất, son | 64,97% | 65,53% | 68% |

Không làm tròn 77,984% lên 78% khi xét điều kiện. Tổng số dự đoán đúng tăng từ 387 lên 396 trên 520 cặp tham chiếu. Số cặp thừa giảm từ 159 xuống 158, bỏ sót giảm từ 133 xuống 124. Precision đạt 71,48%, recall đạt 76,15%.

| Cực tính | Tìm đúng trước → sau | Dự đoán thừa trước → sau | Recall sau | Precision sau |
|---|---:|---:|---:|---:|
| Tích cực | 355 → 353 | 134 → 112 | 84,05% | 75,91% |
| Tiêu cực | 23 → 29 | 16 → 21 | 48,33% | 58,00% |
| Trung lập | 9 → 14 | 9 → 25 | 35,00% | 35,90% |

Mức cải thiện rõ nhất về điểm quan sát là tiêu cực, +6,26 điểm F1. Khoảng chênh lệch 95% từ −1,01 đến +13,49 điểm. Với trung lập, tìm thêm 5 cặp đúng nhưng thêm tới 16 cặp sai. Khoảng chênh lệch từ −11,03 đến +19,56 điểm. Không nên hạ đồng loạt ngưỡng dự đoán để tăng recall.

| Ngành | F1 trước → sau | Đúng tiêu cực | Đúng trung lập |
|---|---:|---:|---:|
| Da mặt | 72,11% → 74,43% | 2/14 | 6/13 |
| Son | 64,97% → 65,53% | 17/33 | 8/23 |
| Dầu gội | 82,65% → 83,71% | 10/13 | 0/4 |

Điểm chung của dầu gội cao nhưng cực tính trung lập chỉ có bốn cặp. Trong cả ba ngành, 18/26 cặp trung lập bị sót đã được phát hiện đúng khía cạnh nhưng thiếu cực tính đúng. Cảm giác khi dùng và màu son chiếm 17/25 cặp trung lập dự đoán thừa. Riêng độ bám son còn sót 22 trong 36 cặp thật.

## 3. Lô bổ sung và độ tin cậy

Đã xác minh 60 câu chính từ 35 sản phẩm mới, mỗi ngành 20 câu, gồm 57 câu trải nghiệm, 2 dịch vụ và 1 thiếu thông tin. Giữ ba câu trống trong phần học. Không có câu khó hoặc bỏ qua. Sáu lượt mù chỉ dùng đo độ nhất quán.

| Ngành | Sản phẩm mới | Tích cực | Tiêu cực | Trung lập |
|---|---:|---:|---:|---:|
| Da mặt | 13 | 26 | 13 | 16 |
| Son | 9 | 28 | 17 | 10 |
| Dầu gội | 13 | 32 | 11 | 11 |
| Tổng | 35 | 86 | 41 | 37 |

Lô mới có 164 cặp phân biệt theo câu, gồm 78 cặp tiêu cực hoặc trung lập. Tỷ lệ tương ứng 47,56% so với 19,23% ở lô cũ. Tổng kho phát triển là **359 câu, 95 sản phẩm, 684 cặp**. Số loại cặp chưa có ví dụ giảm từ 8 xuống 6 trên 42. Lô được chọn có chủ đích và chưa có nhánh bổ sung ngẫu nhiên, nên không dùng tỷ lệ này để kết luận tiết kiệm bao nhiêu công gán nhãn.

- Thời gian ghi nhận 9 phút 54 giây, gồm khoảng 5 phút 15 giây cho câu chính và 4 phút 39 giây cho lượt mù. 59/60 câu giữ nguyên gợi ý. Có 24 câu ghi nhận dưới một giây. Thời gian là dữ liệu thao tác, không đo mức chú ý hay khẳng định người duyệt đã đọc hoặc bỏ qua câu nào.
- Khi ẩn gợi ý, 3/6 câu trùng hoàn toàn tập cặp. F1 khía cạnh đạt 0,80. Trong 12 khía cạnh chung, 9 trường hợp trùng tập cảm xúc, đạt 75% so với mục tiêu 80%. Ba bất đồng thuộc giá, độ bám và mùi. Đây là kiểm tra lặp cùng một người trên mẫu rất nhỏ. Cả hai lượt đều có thể có lỗi. Không dùng lượt sau để thay đáp án lượt đầu.
- Cờ repeat_check trong gate.json là false. Mốc này đo chất lượng nhãn riêng với điều kiện chênh lệch mô hình 3B. Kết luận chung vẫn là INCONCLUSIVE.

## 4. Xác minh kỹ thuật

Đã chạy lại 9 phần trong và 3 phần ngoài, đối chiếu khớp dự đoán từng câu trước và sau cho cả 7 phương pháp. Đã kiểm tra dấu vân tay phiên, nguồn gợi ý, thứ tự lượt mù, danh tính sản phẩm, lịch sử và điểm P10–P13. Mỗi lần chỉ thêm 60 câu vào phía học. Chấm trên 299 câu, mỗi sản phẩm thuộc đúng một phần ngoài. Không huấn luyện một checkpoint mới trên toàn bộ 359 câu. Không đụng tới mô hình P10 và không mở nội dung tập dự trữ khi kiểm chứng, chỉ so hash.

| Cấu hình | F1 trước | F1 sau |
|---|---:|---:|
| context | 72,61% | 73,74% |
| lex_mean | 68,37% | 70,43% |
| lex_span | 68,84% | 70,40% |
| lex_context | 69,14% | 70,16% |
| lex_attention | 69,44% | 69,80% |
| lex_hard | 61,94% | 62,01% |
| lex | 67,42% | 61,64% |

Ngưỡng context chọn trong train chuyển từ 0,31 / 0,30 / 0,32 sang 0,30 / 0,32 / 0,32. Sau bổ sung, nếu giữ ngưỡng cũ thì F1 đạt 73,79%. Chênh lệch do thay ngưỡng nhỏ. Hai fold cải thiện, fold còn lại giảm từ 73,08% xuống 72,84%. Khoảng bootstrap lấy mẫu ghép cặp 2.000 lần theo 60 sản phẩm, seed 42, chưa đo biến thiên do khởi tạo hay huấn luyện lại. Tập 299 từng được dùng để phát triển P10 và chọn câu bổ sung, nên kết quả này có phụ thuộc gián tiếp. Kho 334 câu từ 18 sản phẩm dự trữ chưa gán nhãn, chưa chấm.

Trong thư mục beautybert-research, dùng môi trường của [hướng dẫn đợt 2](README.md) rồi chạy lệnh sau để kiểm tra. Lần đầu tạo bộ nhớ đệm riêng cho từng lượt chia dưới experiments/round2_replay. Các lần sau đọc lại điểm đó và so với đầu ra gốc. Tệp kiểm chứng tổng hợp được so sánh thay vì ghi đè.

```powershell
& .\.venv\Scripts\python.exe -m evaluation.round2_audit
& .\.venv\Scripts\python.exe -m pytest -q tests
```

## 5. Đề xuất trước P14

1. **Rà quy tắc trên ba câu bất đồng trước.** Phân biệt mô tả trung lập với chưa trải nghiệm, mức độ hài lòng với giá, mùi và độ bám có nhiều sắc thái. Lưu nhãn gốc riêng. Chưa yêu cầu duyệt lại cả lô.
2. Nếu tiếp tục, thử mù một lô nhỏ gồm 12 câu phát triển chưa từng lặp, bốn mỗi ngành. Chọn trước bằng hạt giống cố định, không dựa vào mô hình sai ở đâu. Ưu tiên thêm người duyệt độc lập nếu có. Với tốc độ lượt mù vừa đo, dự trù khoảng 9–10 phút, cần thỏa thuận riêng. Báo cả số khía cạnh trùng và số lần đổi cực tính. Chưa dùng để suy ra chất lượng toàn bộ dữ liệu.
3. Khi nhãn đủ ổn định, thử **một thay đổi** trên 359 câu hiện có. Tách quyết định khía cạnh có xuất hiện hay không khỏi quyết định cảm xúc trên đoạn đã phát hiện. So với context và sáu đối chứng cùng cách chia. Ưu tiên giảm dự đoán trung lập thừa ở màu và cảm giác, đồng thời kiểm tra bỏ sót phản hồi tiêu cực da mặt. Không đánh đổi bằng cách loại các câu khó ra khỏi phép chấm.
4. Chưa chuyển P14, chưa mở tập đánh giá dự trữ, chưa thay mô hình sử dụng. Chỉ xem xét mở rộng sau khi giải quyết độ nhất quán và xét lại các tiêu chí đã khóa.
