# Gate 3 lần 3 · Có nên tách phát hiện khía cạnh và phân loại cảm xúc?

**Giữ cấu hình context làm mốc phát triển. Chưa chuyển P14.** Mô hình hai bước giảm 3,44 điểm phần trăm F1 cặp so với context. Cả 3A (chất lượng) và 3B (lợi thế trước đối chứng từ vựng) đều INCONCLUSIVE cho mô hình mới. Đây là kết luận kỹ thuật trên nhãn đã khóa. [Lượt kiểm tra mù](blind.json) là phép đo riêng của cùng một người.

## Dữ liệu và cách so sánh

- 359 câu đã duyệt thuộc 95 nhóm sản phẩm. Có 299 câu phát triển thuộc 60 nhóm, chia ba phần 100, 99 và 100 câu. Mỗi lần chỉ chấm phần được giữ lại, gồm cả câu không có nhãn. 60 câu bổ sung từ 35 nhóm khác chỉ tham gia học. Không có nhóm sản phẩm chung giữa học và chấm trong từng lượt.
- Dùng ba phần con theo nhóm sản phẩm để chọn ngưỡng và mô hình trong mỗi phần học. Không cấp bằng chứng thật của câu chấm cho mô hình. Không đưa sao, ID hoặc gợi ý vào đặc trưng. Dữ liệu phát triển đã ảnh hưởng đến việc chọn 60 câu bổ sung, nên chưa thể suy rộng kết quả ra sản phẩm mới. Giữ kín 334 câu dự trữ.
- [Thí nghiệm đã khóa](PLAN.md) giữ biểu diễn PhoBERT tầng 6 đóng băng và TF-IDF ký tự. Ridge ước lượng điểm của 14 khía cạnh theo từ. Từ đỉnh điểm, mở rộng trong cùng mệnh đề để lấy đoạn ứng viên. Sau đó dùng hồi quy logistic chung cho ba cảm xúc. Các phần học chọn ngưỡng phát hiện 0,38, 0,41 và 0,35. Hai phần chọn nhánh từ trong ngữ cảnh, một phần chọn trung bình điểm theo từ và theo đoạn.
- So với context, sáu đối chứng từ vựng cũ và một đối chứng từ vựng hai bước. Khoảng 95% của chênh lệch được tính bằng 2.000 lượt bootstrap ghép cặp theo nhóm sản phẩm, seed 42. Khoảng này không tính biến thiên khi huấn luyện lại trên tập mới.

## Kết quả chính

| Chỉ số trên 299 câu | Context | Hai bước | Ngưỡng 3A |
|---|---:|---:|---:|
| Micro-F1 cặp khía cạnh và cảm xúc | 73,74% | 70,30% | 75% |
| Macro-F1 khía cạnh | 77,98% | 73,37% | 78% |
| Macro-F1 cảm xúc khi biết khía cạnh thật | 61,52% | 64,993% | 65% |
| F1 cặp tiêu cực | 52,73% | 50,34% | 60% |
| F1 cặp trung lập | 35,44% | 42,11% | 50% |
| F1 cặp của nhóm thấp nhất | 65,53% | 66,36% | 68% |

Không chỉ số nào của mô hình hai bước đạt ngưỡng khi xét giá trị chưa làm tròn. F1 cặp theo ngành lần lượt là 68,57% cho chăm sóc da, 66,36% cho trang điểm và 77,40% cho chăm sóc tóc. Trang điểm tăng nhẹ, hai nhóm còn lại giảm. Chưa có đối chứng huấn luyện riêng từng ngành để kết luận về tác động của học chung.

Trong 520 cặp tham chiếu, context tìm đúng 396, dự đoán thừa 158 và bỏ sót 124. Hai bước tìm đúng 387, thừa 194 và bỏ sót 133. Chênh lệch F1 cặp so với context có khoảng 95% từ −6,24 đến −0,76 điểm phần trăm. So với đối chứng mạnh nhất đã định trước là lex_mean (70,43%), chênh lệch là −0,13 điểm [−3,77 đến +3,42]. So với từ vựng hai bước (68,60%), chênh lệch là +1,70 điểm [−1,52 đến +5,17]. Cả hai đều chưa đạt yêu cầu 3B tăng ít nhất 3 điểm với cận dưới dương.

## Vì sao cảm xúc tốt hơn khi biết khía cạnh nhưng kết quả cuối kém đi?

| Cảm xúc | Số cặp thật | Đúng, context → hai bước | Thừa, context → hai bước |
|---|---:|---:|---:|
| Tích cực | 420 | 353 → 326 | 112 → 94 |
| Tiêu cực | 60 | 29 → 37 | 21 → 50 |
| Trung lập | 40 | 14 → 24 | 25 → 50 |

Phép đo có điều kiện chỉ chấm trên khía cạnh thực sự có trong câu. Khi chạy từ văn bản đầu vào, hai bước còn phải tự tìm đúng khía cạnh. Số dự đoán thừa do chọn sai khía cạnh tăng từ 98 lên 114, số dự đoán thừa về cảm xúc trên khía cạnh có thật tăng từ 60 lên 80. Tổng cộng thêm 36 dự đoán sai. Có 19 câu nhãn rỗng bị gán cặp, so với 12 trước đây.

- **Trung lập.** Riêng màu và cảm giác có 27 dự đoán thừa, tăng từ 17. Phát hiện được thêm 10 cặp trung lập trên toàn tập phải đánh đổi bằng 25 dự đoán trung lập thừa.
- **Tiêu cực về chăm sóc da.** Tìm đúng 6/14 thay vì 2/14, nhưng dự đoán thừa tăng từ 4 lên 14. Trong 20 cảnh báo mới chỉ 6 đúng. Chưa phù hợp để hiển thị tỷ lệ phàn nàn cho khách.
- **Bằng chứng.** Trong 387 cặp đúng, 213 cặp có đoạn dự đoán giao trên hợp theo ký tự ít nhất 0,5 và 133 trùng khít. Giá trị trung bình là 0,601 khi chọn đoạn khớp tốt nhất cho mỗi cặp đúng. Chỉ số này bỏ qua cặp sai và sót nên chưa đo được F1 trích xuất đầu cuối.
- **Từ chối.** Lọc theo điểm cảm xúc chuẩn hóa ≥ 0,60 giữ 88,81% số cặp dự đoán và 92,19% số khía cạnh dự đoán. Còn 366 đúng, 150 thừa, 154 sót, F1 70,66%. Điểm này chưa được hiệu chuẩn thành xác suất. Kết quả chính vẫn tính trên toàn tập.

## Kiểm tra bổ sung sau khi thấy lỗi

Mô hình hai bước gán nhiều cảm xúc cho cùng khía cạnh ở 65 trường hợp, trong khi tham chiếu có 23 và chỉ 13 trường hợp trùng nhau. [Ba phép thử bổ sung](DIAGNOSTIC.md) giữ nguyên dữ liệu và thay cách gộp đầu ra.

| Cách gộp | Đúng | Thừa | F1 cặp |
|---|---:|---:|---:|
| Chỉ giữ cảm xúc ở đỉnh cao nhất | 358 | 154 | 69,38% |
| Giữ cảm xúc bổ sung nếu context cũng dự đoán | 376 | 174 | 70,28% |
| Trung bình điểm với context | 402 | 171 | 73,56% |
| Trung bình điểm chỉ dùng hai nhánh từ vựng | 391 | 174 | 72,07% |

Áp đặt một cảm xúc làm mất 29 cặp đúng. Phối hợp điểm với context tăng F1 tiêu cực lên 59,84% và trung lập lên 43,68%, nhưng chênh lệch F1 cặp chung so với context chỉ −0,18 điểm [−1,76 đến +1,46]. Đây là kết quả thăm dò sau khi xem lỗi.

Lần trước context vượt lex_mean 3,31 điểm và đạt 3B trong phạm vi đã khóa. Với đối chứng từ vựng kết hợp mới, lợi thế quan sát được chỉ còn 1,67 điểm [−1,18 đến +4,26]. Giữ nguyên [kết luận lịch sử](../Gate3R/REPORT.md) và đưa đối chứng mới vào lần kiểm chứng sau. Hiện chưa đủ bằng chứng khẳng định cần đầu tư thêm cho PhoBERT chuyên biệt.

## Quyết định tiếp theo

1. Ở lần trước, cảm xúc trùng nhau trên 9/12 khía cạnh chung trong 6 câu kiểm tra. Ba câu bất đồng liên quan ranh giới giữa phản ứng và cảm giác, lượng bọt, chi tiết bị bỏ sót và cách hiểu giá, mùi, độ bám. [Hướng dẫn đã làm rõ](GUIDE.md) không thay đổi nhãn cũ. Lấy 4 câu mỗi ngành từ 344 câu chưa từng lặp, loại 15 ID đã kiểm tra. [Studio](http://127.0.0.1:4201/) không gửi nhãn cũ hay gợi ý. Chỉ dùng lượt mới để kiểm tra độ nhất quán của cùng người duyệt với hướng dẫn đã bổ sung. Không cộng các lượt này vào train.
2. Đọc [kết quả lưu tự động](blind.json). Khi đủ 12 lượt hợp lệ, xét F1 khía cạnh và tỷ lệ trùng toàn bộ tập cảm xúc trên các khía cạnh chung, mỗi chỉ số ít nhất 80%. Báo cả tử số, mẫu số và số câu trùng hoàn toàn. Nếu thiếu lượt hoặc thấp hơn ngưỡng, phân tích bất đồng trước khi mở rộng. Không tự thêm thời gian hay tự sửa nhãn theo mô hình.
3. Nếu đạt, thử duy nhất việc kiểm soát **khi nào được thêm cảm xúc thứ hai** trên cùng dữ liệu. Học điều kiện từ các đoạn bằng chứng riêng trong tập học, giữ context và đối chứng từ vựng kết hợp. Khóa trước cách chọn trong phần học, theo dõi số cặp đúng bị mất cùng số cặp thừa được giảm. Nếu tiếp tục không vượt mốc, dừng thay kiến trúc trên 299 câu và xem xét lại nhu cầu dữ liệu theo nhóm lỗi. Chưa phê duyệt P14, thay checkpoint hoặc tích hợp.

[Số liệu chính](results.json) · [Kiểm tra bổ sung](diagnostic.json) · [Lộ trình và cách xác minh](ROADMAP.md)
