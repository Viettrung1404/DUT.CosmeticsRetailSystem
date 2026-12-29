# Vì sao PhoBERT dự đoán thừa và cách cải thiện trên 299 đánh giá

**Kết quả thăm dò P10** · [Thiết kế ban đầu](PROTOCOL.md) · [Thử nghiệm cảm xúc bổ sung](POLARITY.md) · [Tái lập](RUNBOOK.md) · [Trạng thái](STATE.json)

Trên cùng 60 sản phẩm, micro-F1 của cặp khía cạnh và cảm xúc tăng từ **0,4049 lên 0,6706** khi giữ PhoBERT đóng băng và học theo từ có bằng chứng. Khi thêm đặc trưng từ vựng và cho các khía cạnh học chung cảm xúc, quy trình chọn cấu hình đạt **0,7018**. Đó là 380 cặp tìm đúng, 183 cặp thừa, 140 cặp bỏ sót. So với B3, tìm thêm 100 cặp đúng và bớt 400 cặp thừa. Tập 164 câu có nhiều cặp tăng từ 0,4558 lên 0,7413.

**Khuyến nghị** Giữ ứng viên này cho nghiên cứu cục bộ. Chưa có căn cứ để tăng kích thước mô hình hay chi tiền thuê máy. Phần cải thiện chắc nhất đến từ cách tận dụng nhãn. Ưu thế riêng của Transformer so với đối chứng từ vựng mạnh vẫn chưa rõ. Chưa dùng mô hình để công bố tỷ lệ hài lòng cho sản phẩm.

## 1. Chấm cùng một bài toán

Một dự đoán chỉ đúng khi cả khía cạnh và cực tính cùng đúng trong câu đó. Chỉ số chính là 2TP / (2TP + FP + FN), tính gộp các dự đoán ngoài mẫu. Macro-F1 khía cạnh bỏ qua cực tính. Macro-F1 cảm xúc giả định đã biết khía cạnh thật rồi chọn một cực tính có điểm cao nhất như P09. Chỉ số này giúp chẩn đoán khi có nhãn hiếm nhưng không phản ánh việc bỏ sót khía cạnh.

| Phương pháp | F1 cặp | Precision | Recall | Macro khía cạnh | Macro cảm xúc |
|---|---:|---:|---:|---:|---:|
| B2 · TF-IDF cả câu | 0,5355 | 0,6610 | 0,4500 | 0,4839 | 0,4674 |
| B3 · PhoBERT đóng băng cũ | 0,4049 | 0,3244 | 0,5385 | 0,3851 | 0,4791 |
| B4 · PhoBERT LoRA cũ | 0,2798 | 0,1917 | 0,5173 | 0,2453 | 0,4804 |
| B2 lọc ngành và chỉnh ngưỡng | 0,5762 | 0,5542 | 0,6000 | 0,5879 | 0,4674 |
| Từ vựng học theo bằng chứng | 0,6648 | 0,6394 | 0,6923 | 0,7014 | 0,4175 |
| PhoBERT học theo bằng chứng | 0,6706 | 0,6840 | 0,6577 | 0,6366 | 0,3872 |
| Mix · kết hợp hai nhánh trên | 0,6907 | 0,6643 | 0,7192 | 0,7293 | 0,3909 |
| Từ vựng có thêm nhánh cảm xúc chung | 0,6742 | 0,6605 | 0,6885 | 0,7250 | 0,4864 |
| **Quy trình chọn cấu hình có nhánh cảm xúc** | **0,7018** | **0,6750** | **0,7308** | **0,7321** | **0,5648** |

B2, B3 và B4 khớp TP, FP, FN của từng câu lưu trong [lần chạy P09](../experiments/4acd0f0c6bba-bf5e1036/report.md). Chi tiết trong [bảng thí nghiệm](metrics.json), [đối chứng từ vựng](lexical.json) và [phân tích cảm xúc](polarity.json).

## 2. Chẩn đoán bằng cách thay từng thành phần

**Dự đoán thừa là lỗi chính.** B4 phát ra 1.403 cặp trong khi tập tham chiếu có 520. Trong 1.134 cặp thừa, 398 thuộc khía cạnh ngoài ngành. Trên 64 câu không có nhãn sản phẩm, B4 vẫn dự đoán ít nhất một cặp ở 52 câu, B3 ở 35 câu, phương án mới ở 15 câu. Hai nhóm lỗi có thể giao nhau. Chỉ dùng ngành có sẵn để lọc đã nâng B4 từ 0,2798 lên 0,3528 và B3 từ 0,4049 lên 0,4632. Bộ lọc có thể bỏ sót nhận xét so sánh chéo ngành trong tương lai.

**Trọng số lớp và ngưỡng có ảnh hưởng, nhưng chỉnh riêng từng thứ chưa giải quyết được.** Giữ nguyên seed, LoRA hạng 8 trên query và value, batch 2, 3 epoch, ngưỡng 0,5. B4 dùng trọng số dương theo tỷ số âm/dương chặn trong [1, 15]. Thay bằng căn bậc hai cho 96 đúng và 169 thừa, F1 0,2446. Thay bằng 1 cho 56 đúng và 59 thừa, F1 0,1764. [Chọn ngưỡng trong train](lora.json) cho B4 gốc đạt 0,2723, kèm lọc ngành đạt 0,3498. B3 chỉ chỉnh ngưỡng đạt 0,4119. Việc giảm dự đoán thừa phải tính cả số cặp đúng bị mất. Chưa thử mọi cấu hình LoRA.

**Tầng và vị trí học quan trọng.** Với cùng Ridge, chuẩn hóa, lọc ngành, quy trình chọn ngưỡng và nhãn theo từ, tầng 12 đạt 0,4678, tầng 9 đạt 0,6366, tầng 6 đạt 0,6706. Giữ tầng 6, dùng trung bình cả câu đạt 0,5659. Gán mọi nhãn của câu cho mọi từ đạt 0,5328. Chỉ gán nhãn cho từ giao đoạn bằng chứng đạt 0,6706, chênh lệch so với gán tràn là +0,1378, khoảng bootstrap 95% từ +0,1118 đến +0,1633. Đây là đối chứng trực tiếp cho giá trị công sức bôi đen của người duyệt.

Checkpoint [wonrax](https://huggingface.co/wonrax/phobert-base-vietnamese-sentiment) đã được tinh chỉnh cho cảm xúc chung. Tầng cuối có thể thiên về cảm xúc tổng thể. Chưa so với checkpoint PhoBERT gốc trong cùng điều kiện nên chưa quy nguyên nhân cho quá trình tiền huấn luyện. Chỉ một câu vượt 128 token, 99 token lạ, cả 644 đoạn có ít nhất một từ giao với đoạn sau khi mã hóa. Không có dấu hiệu cắt câu hàng loạt. Việc này không loại trừ lỗi tách từ riêng lẻ.

**Nhãn thưa làm việc học riêng từng cặp khó hơn.** 8/42 cặp không có ví dụ, 28/42 có dưới 10 ví dụ tính cả các cặp vắng mặt. Có 9 lượt cặp ở phần đánh giá chưa xuất hiện trong phần học tương ứng. Trong 520 cặp thật, 420 là tích cực. Mix đạt F1 cặp cao nhưng chỉ tìm được 11/60 cặp tiêu cực và 5/40 cặp trung lập. Đây là lý do thử thêm nhánh dùng chung cảm xúc sau khi đã xem lỗi.

## 3. Mô hình đã lưu làm gì?

1. Tách từ bằng PyVi, ánh xạ về ký tự Unicode trong câu. Lấy trung bình các mảnh BPE của từng từ ở tầng 6. Đóng băng encoder. Dùng thêm TF-IDF n-gram ký tự 2–5 của chính từ đó.
2. Trên phần học, từ giao với đoạn bằng chứng nhận các nhãn tương ứng. Từ ngoài đoạn nhận vector rỗng. Hai bộ hồi quy Ridge dự đoán trực tiếp 42 cặp và 14 khía cạnh cho từng loại đặc trưng. Lấy trung bình hai loại đặc trưng ở cấp điểm.
3. Học thêm logistic cân bằng ba cực tính trên từ thuộc bằng chứng, dùng chung giữa các khía cạnh. Điểm tách của mỗi cặp bằng điểm khía cạnh chặn dưới ở 0 nhân xác suất cực tính tại cùng từ. Cấu hình cuối lấy trung bình điểm tách và điểm trực tiếp, rồi lấy điểm cao nhất theo từ cho từng cặp.
4. Chỉ giữ khía cạnh chung hoặc thuộc ngành đầu vào và vượt hay bằng ngưỡng. **0,32 là ngưỡng điểm, không phải xác suất 32%.** Từ có điểm cao nhất giúp kiểm tra dự đoán, chưa phải đoạn bằng chứng hoàn chỉnh. Lúc dự đoán chỉ cần nội dung và ngành.

Ví dụ tự viết để thử tải mô hình, “Màu son đẹp nhưng nhanh trôi.” cho màu son tích cực và độ bám tiêu cực. Ví dụ này không được tính vào số liệu.

## 4. Độ tin cậy và giới hạn

| Nhóm | B3 | Mix | Quy trình chọn cấu hình | Đúng / thừa / sót |
|---|---:|---:|---:|---:|
| Da mặt | 0,3954 | 0,7107 | 0,6766 | 114 / 54 / 55 |
| Son | 0,3719 | 0,5970 | 0,6217 | 129 / 89 / 68 |
| Dầu gội | 0,4561 | 0,7862 | 0,8278 | 137 / 40 / 17 |
| Tích cực | 0,4654 | 0,7545 | 0,7722 | 339 / 119 / 81 |
| Tiêu cực | 0,1345 | 0,2619 | 0,4590 | 28 / 34 / 32 |
| Trung lập | 0,0992 | 0,2000 | 0,3133 | 13 / 30 / 27 |

Da mặt giảm so với Mix. Còn bỏ sót hơn một nửa cặp tiêu cực và hai phần ba cặp trung lập. Với 34 dự đoán tiêu cực sai trên 62 dự đoán tiêu cực, chưa nên dùng kết quả để tự động cảnh báo khách hàng.

- Dùng ba phần theo sản phẩm của P09, mỗi phần ngoài 100, 99, 100 câu. Chia phần học thành ba phần con theo sản phẩm. Từ vựng, tâm đặc trưng, trọng số và ngưỡng chỉ học trong train. Encoder cố định có thể tính trước trên văn bản. Không dùng sao, ID, đề xuất hoặc nhãn đánh giá làm đặc trưng. Kiểm tra bổ sung không thấy cặp văn bản train và đánh giá có cosine TF-IDF ký tự ≥ 0,90, vẫn có thể có diễn đạt tương tự hay biến thể cùng dòng bị tách ID.
- Dò ngưỡng 0,01 đến 0,99 theo F1 cặp trên dự đoán ngoài mẫu bên trong train, ưu tiên ngưỡng nhỏ khi hòa. Xem [nguyên tắc tách dữ liệu chỉnh ngưỡng](https://scikit-learn.org/stable/modules/classification_threshold.html). Trong thử nghiệm bổ sung, giữa các cấu hình cách điểm tốt nhất bên trong tối đa 0,02, chọn macro-F1 cảm xúc cao nhất. Ba lựa chọn lần lượt là word6, word6, word9Joint. F1 cặp ngoài lần lượt 0,7313, 0,6687, 0,6994.
- **0,7018** đánh giá quy trình lựa chọn. Cấu hình cố định word6Joint đạt **0,7190** khi xem riêng trên ba phần với ngưỡng chọn bên trong. Đây là so sánh thăm dò giữa nhiều ứng viên. Khi dùng dự đoán chéo của toàn lô để chọn cấu hình cho lần huấn luyện cuối, quy tắc chọn word6Joint, ngưỡng 0,32. Bản lưu đã học cả 299 câu, chưa có điểm trên tập độc lập.
- [Bootstrap ghép cặp](audit.json) lấy lại 60 nhóm sản phẩm 2.000 lần, seed 42. Chênh lệch của quy trình so với B3 có khoảng 95% từ +0,2558 đến +0,3401. So với B2 đã chỉnh là +0,0858 đến +0,1677. So với [đối chứng từ vựng có cùng hai nhánh](lexical.json) là −0,0083 đến +0,0664. So với Mix là −0,0199 đến +0,0447. Hai khoảng sau chứa 0. Các khoảng này dựa trên dự đoán đã có, chưa tính biến thiên do huấn luyện lại, thử nhiều phương án hay sai lệch gán nhãn.
- [Gate 2](../annotation/P06-close.md) vẫn thiếu kiểm tra lặp, chỉ có 9 lượt từ cùng một người. Có 284 câu được hỗ trợ bằng gợi ý Codex và 266 câu giữ nguyên. P10 đã dùng lại dữ liệu từng xem ở P09 và phát triển thêm dựa trên lỗi. Mốc 0,55 đã vượt trên pilot, chưa chứng minh khái quát sang toàn bộ danh mục hay tác dụng của mọi kiến trúc Transformer.

## 5. Cách trình bày khi bảo vệ

“Em thấy mô hình đọc cả câu tìm được khá nhiều ý nhưng dự đoán quá nhiều ý không có trong câu. Em giữ nguyên cách chia theo sản phẩm rồi thay đổi cách dùng nhãn. Khi chỉ dạy từ nào thuộc đoạn bằng chứng, F1 tăng từ 0,533 lên 0,671 so với gán nhãn cả câu cho từng từ. Em cho các khía cạnh học chung cảm xúc để tận dụng các ví dụ tiêu cực hiếm. Quy trình đạt F1 cặp 0,702 trên dữ liệu thăm dò. Đối chứng chỉ dùng từ vựng cũng đạt 0,674, vì thế em cần một tập đánh giá độc lập trước khi kết luận PhoBERT đáng chi phí hơn.”

Dừng ở bản thử cục bộ. Nếu mở nghiên cứu mới, ưu tiên kiểm tra mù trên sản phẩm chưa dùng, giữ đối chứng từ vựng hai nhánh và báo riêng độ chính xác của phản hồi bất lợi. Không mở lại phiên gán nhãn hiện tại.
