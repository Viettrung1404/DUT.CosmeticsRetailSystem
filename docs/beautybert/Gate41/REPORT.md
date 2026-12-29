# BeautyBERT · Gate 4.1 · Học thêm từ nhãn AI

**INCONCLUSIVE.** Đã đạt mốc F1 cặp 80% ở cả hai cách chia phát triển. Trên sản phẩm mới, F1 cặp là **78,61%**, chỉ nhận ra 2 trong 7 cặp chê hoặc mô tả trung lập. Giữ ứng viên nghiên cứu, chưa mở P17 và chưa đưa vào GlowUp. Toàn bộ gán nhãn lần này do AI thực hiện, không cần người dùng gán thêm.

[Quyết định](gate.json) · [Dự đoán đã khóa](frozen.json) · [Kiểm tra lại độc lập bằng phép toán tập hợp](audit.json) · [Cách chạy](ROADMAP.md)

## Kết quả của cấu hình đã khóa

Các ô là %. Macro cảm xúc chọn cảm xúc điểm cao nhất khi đã biết khía cạnh thật. F1 cặp tính trên cả phát hiện khía cạnh lẫn cảm xúc, cho phép nhiều cảm xúc. Cột cuối là F1 cặp của ngành thấp nhất.

| Tập | Cặp | Macro khía cạnh | Macro cảm xúc | Tiêu cực | Trung lập | Ngành thấp nhất |
|---|---:|---:|---:|---:|---:|---:|
| [Ngưỡng](PLAN.md) | 80 | 78 | 65 | 60 | 50 | 68 |
| [Phát triển 42](fourth.json) | 81,85 | 84,06 | 70,01 | 67,29 | 55,38 | 77,32 |
| [Phát triển 137](fourth.json) | 81,43 | 86,29 | 70,34 | 62,86 | **49,23** | 77,12 |
| [60 câu mới](holdout.json) | **78,61** | 80,31 | **56,48** | **40,00** | **40,00** | 75,00 |
| Chẩn đoán có chọn lọc, ngoài Gate | 88,17 | 83,15 | 54,81 | 66,67 | 28,57 | 81,58 |

Hai lần chia lại cùng 299 câu do người dùng duyệt, 60 dòng sản phẩm, 420 cặp tích cực, 60 tiêu cực và 40 trung lập. Mỗi lần có ba phần ngoài và ba phần con để huấn luyện bộ xác nhận. Có 60 câu người duyệt khác chỉ tham gia học. Bộ cũ có hỗ trợ gợi ý và một người duyệt. Các quyết định ở vòng 2–4 có sử dụng thống kê lỗi phát triển. Điểm trên 299 câu có nguy cơ lạc quan.

Lô mới có 20 câu mỗi ngành, 12 dòng gồm 5 chăm sóc da, 5 dầu gội và chỉ 2 dòng son. Đã khóa dự đoán của 17 biến thể trước khi đọc câu để gán nhãn. 45 câu có nhận xét thuộc bộ nhãn, 12 câu dịch vụ và 3 câu thiếu thông tin. Giữ đủ 60 câu. Có cả câu theo mẫu của sàn và một câu tiếng Anh về vận chuyển. Tên và mã listing không bảo đảm các công thức mỹ phẩm đều khác nhau. Cùng một AI phát triển phương pháp và đọc lô mù, do đó vẫn có thể thiên lệch. Chưa có kiểm chứng độc lập bởi con người.

## Dữ liệu bổ sung và phương pháp

- Dùng [snapshot Lazada của trucmtnguyen](../data-audit/README.md) đã kiểm kê. Chọn theo dấu hiệu văn bản trong 35 dòng chỉ để học. AI đọc và gán đoạn Unicode trên [120](train.json) và [60](more.json) câu, loại một câu nhiễu. Đọc lại [31 câu cũ](recheck.json) có nhãn luật. Trong 31 cặp gốc, AI giữ 12, đổi cảm xúc 17 và bỏ 2. Đây là bất đồng, chưa phải tỷ lệ lỗi được con người xác nhận. Chỉ nhánh mới dùng bản gán lại.
- **210 câu cho nhánh học phụ**, gồm 357 cặp khen, 23 cặp chê và 36 cặp trung lập. Cộng với [55 câu chẩn đoán](challenge.json) từ 57 ứng viên và [60 câu mù](blind.json) có 325 bản gán sử dụng được trong 328 câu đã đọc. Hai tập sau không tham gia học. Lô chẩn đoán có 89/2/6 cặp theo thứ tự tích cực, tiêu cực, trung lập. Không lấy 88,17% làm kết quả đại diện.
- Giữ PhoBERT đóng băng và các mô hình đối chứng. Học điểm theo ngữ cảnh từ, cảm xúc ở đoạn bằng chứng dự đoán và bộ xác nhận cho từng cặp. Không cung cấp đoạn chuẩn khi dự đoán. Cấu hình cuối kết hợp nhánh 179 câu, nhánh theo đoạn và nhánh thêm 31 câu. Thêm bộ phân loại riêng cho trung lập rồi xét dấu hiệu mô tả cụ thể và điểm khen chê cạnh tranh. Điểm sau điều chỉnh dùng để xếp hạng, chưa hiệu chuẩn thành xác suất.
- Tách các dòng huấn luyện, chẩn đoán, mù, P16. Kiểm tra ID, băm và lọc gần trùng trên phần được phép dùng. Kiểm tra P17 bằng mã băm của tệp dự trữ. Không học trên 30 câu P16 hay mở nội dung lô 334 câu. Các tệp chứa đánh giá, nhãn chi tiết và điểm từng câu chỉ nằm trên máy.

## Điều gì thực sự cải thiện

| F1 cặp (%) | 42 | 137 | Lô mới |
|---|---:|---:|---:|
| Đối chứng từ vựng có kiểm tra đoạn | 79,25 | 76,85 | 79,27 |
| Stacking PhoBERT Gate 3T | 80,50 | 78,37 | 75,86 |
| Đa nhiệm chỉ nhãn người Gate 4 | 80,65 | 78,69 | Chưa chấm |
| Nhánh ngữ cảnh chỉ có 60 câu người duyệt bổ sung | 80,08 | 78,34 | 75,86 |
| Cùng nhánh, thêm 179 câu AI | 81,04 | 79,96 | 76,57 |
| [Vòng 1 · Kết hợp điểm](first.json) | 80,53 | 79,58 | 76,57 |
| [Vòng 2 · Dấu hiệu mô tả](second.json) | 80,91 | 79,96 | 77,27 |
| [Vòng 3 · Thêm nhãn và bộ phân loại trung lập](third.json) | 81,15 | 80,61 | 78,16 |
| [Vòng 4 · Giảm trung lập thừa](fourth.json) | **81,85** | **81,43** | 78,61 |
| [Thử sau Gate · Chuyển miền](transfer.json) | 81,97 | 81,47 | Không chấm lại |

So với cấu hình chính [Gate 4](../Gate4/REPORT.md) trên cùng 299 câu, F1 cặp tăng 1,89 và 3,11 điểm phần trăm. Hai lô mù khác nhau nên không lấy hiệu 78,61 và 77,78 làm mức cải thiện. Riêng tác động thêm 179 câu khi giữ nguyên nhánh ngữ cảnh là +0,96 và +1,62 điểm trên tập phát triển.

Từ vòng 3 sang 4, dự đoán trung lập thừa giảm 16 xuống 7 ở cách chia 42, số đúng giữ ở 18. Với 137, số thừa giảm 24 xuống 9 nhưng số đúng cũng giảm từ 19 xuống 16 trên 40. Cách này đổi độ bao phủ lấy độ chính xác. Không làm tròn 49,23% thành đạt. Nếu thay mọi cảm xúc đã dự đoán thành tích cực mà giữ các khía cạnh thì F1 cặp còn 74,18% và 74,78% trên phát triển, **76,74% trên lô mới**. Lợi ích phân biệt cảm xúc ở lô mới chỉ còn 1,87 điểm.

## Vì sao chưa qua

Trên lô mới, có 68 cặp đúng, 22 thừa và 15 bỏ sót. Khớp trọn vẹn 35/60 câu, gồm 14 câu đúng vì không có cặp. Tìm được 66/76 cặp tích cực, 1/3 tiêu cực và 1/4 trung lập. Trong 22 cặp thừa có 7 về cảm giác và 5 về bao bì. Còn bỏ sót 5 về bao bì và 3 về da đầu. Mức độ lẫn lộn giữa khen chung, hình thức sản phẩm và đóng gói vận chuyển cần được kiểm tra riêng. F1 cặp theo ngành đạt 81,25% da mặt, 83,02% dầu gội và 75% son.

Bootstrap ghép cặp 2.000 lượt theo dòng sản phẩm, seed 42, khoảng phân vị 95% cho F1 cặp là 78,79–84,71% và 78,44–84,29% ở hai cách chia. Lô mới có khoảng 71,07–86,75%. Chênh lệch trên lô mới so với Stacking là +2,75 điểm, khoảng +0,83 đến +4,41. So với đối chứng từ vựng là −0,66 điểm, khoảng −9,48 đến +9,01. Chỉ có 12 dòng, thấp hơn mốc 15 trong [kế hoạch cũ](../DECISIONS.md), nên các khoảng ở lô mới chỉ để mô tả độ dao động. Chưa chứng minh lợi thế của PhoBERT.

## Thử thêm nguồn và điều kiện tiếp tục

Đã thử [UIT-ViLipBTA](TRANSFER.md) từ [visolex trên Hugging Face](https://huggingface.co/datasets/visolex/UIT-ViLipBTA). Sau lọc còn [562 bình luận từ 91 video](uit.json), dùng nhãn silver từ nguồn cho sáu khía cạnh tương thích. Chỉ học từ phần train. Không xác minh được trùng sản phẩm qua mã video. Nhánh kết hợp TF-IDF và PhoBERT tăng khoảng 0,12 và 0,04 điểm F1 cặp, nhưng trung lập vẫn 55,38% và 49,23%. Không chấm lại lô mù, không thay ứng viên đã khóa.

**Bước tiếp theo cần nguồn đánh giá có quyền nghiên cứu, mã sản phẩm và đủ trường hợp hiếm ở cả ba ngành.** [Vietnamese Skincare Reviews](https://huggingface.co/datasets/DucAnh204/vietnamese-skincare-reviews/blob/main/README.md) chưa xác minh được quyền huấn luyện. Không dùng để lấp chỗ thiếu. Ưu tiên tự lọc và gán các trường hợp về cảm giác, bao bì và da đầu. Phân biệt nhận xét về sản phẩm với hình thức vận chuyển. Đánh giá riêng trên lô chẩn đoán giàu nhận xét hiếm và một lô ngẫu nhiên mới tách sản phẩm. Không chọn lô theo điểm dự đoán. Không yêu cầu chủ dự án gán thêm, không dò ngưỡng tiếp trên 299 câu. Chỉ cân nhắc P17 khi đủ điều kiện đã khóa. Chưa có cơ sở nâng GPU hoặc triển khai bán hàng.
