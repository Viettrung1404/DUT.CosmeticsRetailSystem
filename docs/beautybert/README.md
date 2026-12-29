# GlowUp BeautyBERT · Phân tích cảm xúc theo khía cạnh

**[Kết quả mới nhất](Corpus/SPAN-REVIEW.md)** · [Thực nghiệm ngoài fold](Corpus/OOF-REVIEW.md) · [Bàn giao v1](Corpus/HANDOFF.md) · [Mã và cách chạy](../../beautybert-research/README.md)

Ứng viên kết hợp bộ xác minh bằng chứng đạt **82,75% Micro-F1 cặp** trên train theo hai cách chia dòng sản phẩm. Mốc này chưa được đánh giá trên test. Giữ kín 1.463 câu test cho đến khi được phép đánh giá cuối cùng. Bản v1 đã khóa và các kết quả pilot được giữ riêng.

**[Bộ dữ liệu v1 và lộ trình hiện hành](Corpus/README.md)** · [Tiến độ gán nhãn](Corpus/STATE.json) · [Kiểm kê](Corpus/inventory.json) · [Đối chiếu nhãn](Corpus/release.json) · [Cách tiếp tục](Corpus/RUNBOOK.md).

Pilot kết thúc tại Gate 5. Đã dựng 12.731 bình luận ứng viên từ năm nhóm và tách tập theo dòng sản phẩm. Bộ v1 có 3.498 câu train gốc, 4.088 câu train sau bổ sung và 494 câu dev. Thí nghiệm với 94 câu bổ sung mới được lưu riêng. Các tài liệu tiếp theo ghi lại lịch sử nghiên cứu.

**[Gate 5 · Kết quả cuối pilot](Gate5/REPORT.md)** · [P17–P20 và cách chạy](Gate5/ROADMAP.md) · [Trạng thái](Gate5/STATE.json) · [Quyết định](Gate5/gate.json).

**Đã hoàn tất P17–P20. Gate 5 liên sàn còn INCONCLUSIVE.** AI tự gán 424 câu sau khi khóa dự đoán. F1 cặp trên các câu đủ điều kiện đạt 84,29% ở Lazada và 79,75% ở Tiki. Cả hai sàn thiếu độ chính xác ở lớp trung lập. Giữ full_language làm đối chứng. Hai lô đã dùng hết cho kiểm tra. Các mục sau ghi nhận lịch sử theo từng mốc.

**[Gate 4.1 · Trước khi mở P17](Gate41B/REPORT.md)** · [Lộ trình và cách chạy](Gate41B/ROADMAP.md) · [Trạng thái theo sàn](Gate41B/STATE.json) · [Độ nhạy](Gate41B/sensitivity.json).

**Pilot Lazada đạt Gate 4.1.** F1 cặp 81,91% và 81,41% trên hai cách chia phát triển, 80,52% trên 85 câu Lazada mới. Ứng viên kiểm tra trên Tiki đạt 75,44%. Kết luận liên sàn còn INCONCLUSIVE. Các nhãn mới do AI tự gán. P17 vẫn đóng. Các mục dưới đây lưu lịch sử.

**[Gate 4.1 · Đợt đầu](Gate41/REPORT.md)** · [Lộ trình và cách chạy](Gate41/ROADMAP.md) · [Trạng thái](Gate41/STATE.json) · [Đối soát](Gate41/audit.json).

**INCONCLUSIVE.** AI tự gán nhãn, không cần người dùng duyệt thêm. F1 cặp đạt 81,85% và 81,43% trên hai cách chia phát triển, 78,61% trên 60 đánh giá mới. Nhận diện lời chê và mô tả trung lập còn yếu. P17 vẫn đóng. Các mục bên dưới lưu lịch sử.

**[P14–P16 và Gate 4](Gate4/REPORT.md)** · [Kiểm chứng trên sản phẩm mới](Gate4/STATUS.md) · [Lộ trình](Gate4/ROADMAP.md) · [Trạng thái](Gate4/STATE.json) · [Tiến độ kiểm tra mù](Gate4/live.json).

**Đã chốt Gate 4 · INCONCLUSIVE.** Đã chấm 30/30 câu mù từ 15 dòng sản phẩm. F1 cặp đạt 77,78%, so với 79,96% và 78,32% trên hai cách chia phát triển. Bỏ sót 4/4 cặp trung lập, không có cặp tiêu cực tham chiếu. [Đối soát](Gate4/audit.json). Dừng trước P17.

**[Gate 3 lần 4 · Kết quả](Gate3T/REPORT.md)** · [Lộ trình](Gate3T/ROADMAP.md) · [Trạng thái](Gate3T/STATE.json) · [Kiểm chứng](Gate3T/verification.json).

Đã xác minh 12/12 lượt mù. F1 cặp trên 299 câu phát triển tăng từ 73,74% lên 80,50%. Khi đổi cách chia theo sản phẩm, bản cũ đạt 72,95% và bản mới đạt 78,37%. Nhãn trung lập chưa ổn định và lợi thế riêng của PhoBERT chưa rõ. Giữ ứng viên nghiên cứu, dừng trước P14. Các đợt dưới đây là lịch sử.

**[Gate 3 lần 3 · Kết quả kỹ thuật](Gate3S/REPORT.md)** · [Lộ trình](Gate3S/ROADMAP.md) · [Kiểm tra mù](Gate3S/blind.json) · [Hướng dẫn](Gate3S/GUIDE.md) · [Trạng thái](Gate3S/STATE.json).

Mô hình hai bước đạt F1 cặp 70,30% trên 299 câu, thấp hơn context 73,74%. Giữ context làm mốc. Lượt kiểm tra mù 12 câu có trạng thái riêng cập nhật theo từng lần lưu. Dừng trước P14. Các kết quả bên dưới giữ nguyên theo từng đợt.

**[Kết quả đã kiểm chứng · Gate 3 lần 2](Gate3R/REPORT.md)** · [Lộ trình](Gate3R/ROADMAP.md) · [Kế hoạch](Gate3R/PLAN.md) · [Trạng thái](Gate3R/STATE.json) · [Kiểm chứng](Gate3R/verification.json).

Đã duyệt 60 câu mới và 6 lượt kiểm tra mù. F1 cặp trên 299 câu phát triển đạt 73,74% với cấu hình context, hơn đối chứng từ vựng mạnh nhất 3,31 điểm. 3B đạt trong phạm vi thăm dò, 3A chưa đạt. Độ nhất quán cảm xúc khi kiểm tra lại là 9/12. Dừng trước P14. Các lô bên dưới là lịch sử đã khóa.

**[Gate 3 · Báo cáo và đề xuất](Gate3/REPORT.md)** · [Lộ trình hiện tại](Gate3/ROADMAP.md) · [Tiêu chí đã khóa](Gate3/PLAN.md) · [Kiểm tra](Gate3/RUNBOOK.md) · [Trạng thái](Gate3/STATE.json) · [Nhật ký](Gate3/ledger.jsonl).

P11–P13 đã hoàn tất trên 299 câu. Cả 3A và 3B đều INCONCLUSIVE. F1 cặp của quy trình chính là 70,74%, đối chứng từ vựng mạnh nhất đạt 69,44%. Giữ bản thử P10, dừng trước P14. Các mốc P00–P10 bên dưới lưu kết quả lịch sử.

**[P10 · Chẩn đoán và cải thiện PhoBERT](P10/REPORT.md)** · [Chạy bản cục bộ](P10/RUNBOOK.md) · [Trạng thái riêng](P10/STATE.json). Sau khi đóng pilot, chủ dự án yêu cầu thử tiếp trên đúng 299 câu. F1 cặp thăm dò tăng từ 0,4049 lên 0,6706 với PhoBERT học theo từ và 0,7018 với quy trình kết hợp. Chưa có test độc lập. Lịch sử và trạng thái P00–P09 bên dưới được bảo toàn.

[Studio trên máy](http://127.0.0.1:4196/) · [Tiến độ trực tiếp](ROADMAP.md) · [Hướng dẫn gán nhãn](annotation/GUIDE.md) · [Khôi phục phiên](RUNBOOK.md)

**Đã hoàn thành 300 câu chính.** Theo yêu cầu của người duyệt, dừng phiên 6 sau 9/37 lượt kiểm tra mù. Studio chỉ đọc. Không cần gán lại 28 câu còn lại. [Xem giới hạn và bằng chứng P06](annotation/P06-close.md).

Lô đánh giá thăm dò có 100 nhận xét chăm sóc da mặt, 100 son và 99 dầu gội sau khi loại một câu khó. Tệp JSONL chứa dữ liệu cục bộ, không gửi hoặc commit.

**[P09 · Báo cáo thăm dò](experiments/4acd0f0c6bba-bf5e1036/report.md)** · [Đường học](experiments/4acd0f0c6bba-bf5e1036/curve.svg). Đã dừng tại P09. Máy đáp ứng. Chưa đủ bằng chứng để mở rộng. TF-IDF + logistic đạt micro-F1 cặp 0,5355, thấp hơn mốc 0,55. PhoBERT đóng băng đạt 0,4049 và LoRA đạt 0,2798.

Trong 520 cặp tham chiếu, B2 tìm đúng 234 và dự đoán thừa 120. B3 tìm đúng 280 nhưng thừa 583, B4 tìm đúng 269 nhưng thừa 1.134. Nếu mở nghiên cứu tiếp, ưu tiên kiểm tra trọng số lớp và ngưỡng quyết định bằng validation bên trong từng fold train trước khi yêu cầu thêm nhãn. Giữ nguyên số liệu thăm dò hiện tại.

- [Kết luận giữa kỳ và số đo máy](reports/feasibility.md)
- [12 nghiên cứu và kiến thức bảo vệ](research/literature.md)
- [Nguồn và bản đồ dữ liệu](data-audit/README.md)
- [Tiêu chí ban đầu](PLAN-v1.md) · [Quyết định](DECISIONS.md)
- [Kết quả kiểm thử](evidence/checks.md) · [Trạng thái](STATE.json) · [Lịch sử](ledger.jsonl)

Mỗi mốc trong ROADMAP liên kết tới bằng chứng. Khi đủ điều kiện, báo cáo P09 xuất hiện dưới experiments theo mã lô. Dừng tại P09.
