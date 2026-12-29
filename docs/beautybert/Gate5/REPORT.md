# Gate 5 · Có nên thay mô hình Gate 4.1?

**Kết luận liên sàn là INCONCLUSIVE.** Giữ `full_language` làm đối chứng cho nghiên cứu. Cấu hình mới `evidence` đạt 84,29% F1 cặp trên Lazada và 79,75% trên Tiki. Chưa chứng minh được lợi thế của đầu chú ý mới. Đáng tiếp tục nghiên cứu cách nhận biết mô tả trung lập và lời chê. Chưa có căn cứ để tích hợp vào GlowUp.

[Giao thức đã khóa](PLAN.md) · [Lộ trình và tái lập](ROADMAP.md) · [Quyết định máy đọc](gate.json) · [Đối soát](audit.json)

## Điểm nào quyết định Gate 5?

Mỗi ô là phần trăm. Chữ đậm đánh dấu điểm chưa đạt. Hai lần kiểm tra chéo dùng cùng 299 câu thuộc 60 dòng, đổi cách chia theo dòng. Hai sàn dùng hai lô bình luận mới. Không gộp điểm các lô để vượt ngưỡng.

| Tập | F1 cặp ≥80 | Khía cạnh ≥78 | Cảm xúc ≥65 | Chê ≥60 | Trung lập ≥50 | Ngành thấp nhất ≥68 |
|---|---:|---:|---:|---:|---:|---:|
| Phát triển 42 | 82,10 | 85,77 | 72,00 | 63,79 | 54,55 | 78,66 |
| Phát triển 137 | 81,60 | 85,90 | 69,76 | 63,16 | 50,00 | 78,37 |
| Lazada | 84,29 | 88,40 | 69,41 | 65,62 | **44,00** | 81,93 |
| Tiki | **79,75** | 86,82 | 67,85 | **56,25** | **36,36** | 73,08 |

F1 cặp tính gộp trên các cặp khía cạnh và cảm xúc bằng 2TP/(2TP+FP+FN). Một câu có thể có nhiều cặp. Macro-F1 khía cạnh tính trên 14 khía cạnh có mẫu ở Lazada, 11 ở Tiki. Macro-F1 cảm xúc chọn cảm xúc có điểm cao nhất khi đã biết khía cạnh thực sự xuất hiện. Đây là phép đo có điều kiện. Cặp chê và trung lập phải được mô hình tự phát hiện từ đầu.

| Sàn | Đúng / thừa / bỏ sót | Precision | Recall | Da | Son | Tóc | Khoảng 95% F1 cặp |
|---|---|---:|---:|---:|---:|---:|---|
| [Lazada](p17.json) | 491 / 88 / 95 | 84,80 | 83,79 | 81,93 | 87,32 | 83,22 | 80,57–87,39 |
| [Tiki](p20.json) | 65 / 9 / 24 | 87,84 | 73,03 | 73,08 | 84,06 | 80,95 | 73,76–86,18 |

Cùng một ứng viên cần qua cả 24 ô. Có 4 ô trượt. Cận trên của cả hai khoảng vẫn cao hơn 80%, chưa đủ điều kiện NO_GO. Bootstrap 2.000 lượt theo dòng, seed 42. Tiki chỉ có 12 dòng nên khoảng này chỉ mang tính mô tả. Khi bỏ lần lượt một dòng, Lazada còn đạt 80% F1 cặp trong 18/18 lượt, Tiki 5/12 lượt. Không lượt nào đạt đủ sáu mốc ở từng sàn.

## P17 và P20 · Độ tin cậy của dữ liệu

- [Tách tập](split.json) theo ID, sản phẩm và dòng với 798 câu học. [Khóa dự đoán](frozen.json) trước khi AI tự đọc và gán cả hai lô. Không dùng sao để suy ra nhãn. Không ai duyệt độc lập. Cùng AI tham gia phát triển phương pháp và gán nhãn nên vẫn có nguy cơ thiên lệch chung.
- [Lazada](p17_labels.json) mở đúng 334 câu dự trữ thuộc 18 dòng. Loại 12 câu nhiễu hoặc khó diễn giải. Chấm 272 câu có nhận xét, 30 câu dịch vụ, 20 câu thiếu thông tin. 680 đoạn bằng chứng quy về 523 cặp khen, 34 chê, 29 trung lập. Một mẫu gần trùng đã nằm trong phần loại, [lọc bổ sung](p17_unique.json) vẫn còn 322 câu.
- [Tiki](p20_labels.json) có 90 câu mới, 30 mỗi ngành, seed 520. Chấm cả 52 câu có nhận xét, 22 dịch vụ và 16 thiếu thông tin. 95 đoạn cho 62 cặp khen, 19 chê và 8 trung lập. Dùng các dòng từng khảo sát ở Gate 4.1, loại 60 câu kiểm tra cũ. Hai đợt khác mẫu và cấu hình, không thể lấy hiệu hai điểm để đo mức cải thiện.
- Dòng được nhận diện qua hồ sơ sản phẩm. Vẫn có thể có sản phẩm cùng công thức ở hai sàn. Dữ liệu chỉ phục vụ nghiên cứu nội bộ phi thương mại. Phạm vi ba nhóm chưa bao phủ toàn bộ danh mục.

## P18 và P19 · Đầu chú ý có tạo giá trị?

Dùng trung bình biểu diễn từ tại lớp 6 và 9 của PhoBERT đóng băng. Chiếu từ 768 xuống 96 chiều. Mỗi khía cạnh học một phân bố trọng số trên các từ hợp lệ. Ví dụ với câu tự tạo “son mịn nhưng màu nhanh trôi”, điểm cảm giác và độ bám có thể tập trung vào các từ khác nhau. Mô hình dự đoán 14 × 3 cặp. Ba biến thể cùng học mất mát phân loại đa nhãn cấp câu và cấp từ, với trọng số cấp từ 0,55. Riêng evidence cộng thêm 0,18 lần mất mát hướng trọng số chú ý vào đoạn có nhãn.

Giữ 499 câu bổ sung chỉ để học. Sinh điểm ngoài phần huấn luyện bằng ba phần chia bên trong để học bộ xác nhận. Thêm điểm của đầu mới vào nhánh large, trộn đều với corrected rồi áp dụng điều chỉnh ngôn ngữ kế thừa. Ngưỡng khen, chê và trung lập lần lượt là 0,38, 0,33 và 0,25. Bảng dưới là F1 cặp. [Điểm phát triển](dev.json) và hai hồ sơ sàn lưu cả mười cấu hình.

| Cấu hình | 42 | 137 | Lazada | Tiki |
|---|---:|---:|---:|---:|
| Từ vựng lex_stack | 79,18 | 76,64 | 78,67 | 72,15 |
| PhoBERT pho_stack | 80,50 | 78,37 | 81,19 | 76,25 |
| Đầu mới đứng riêng, ngưỡng 0,5 | 74,04 | 72,30 | 78,54 | 71,66 |
| full_language của Gate 4.1 | 81,91 | 81,41 | 83,99 | 79,75 |
| Kết hợp lấy điểm từ lớn nhất | 82,17 | 81,57 | 84,29 | 79,75 |
| Chú ý không thêm mất mát căn chỉnh | 82,55 | 82,06 | 84,05 | 79,75 |
| evidence bỏ điều chỉnh ngôn ngữ | 81,89 | 81,66 | 83,98 | 78,48 |
| **evidence đã chọn trước** | **82,10** | **81,60** | **84,29** | **79,75** |

**So sánh ghép cặp.** Trên Lazada, mức tăng khoảng 0,30 điểm phần trăm so với full_language, khoảng 95% từ −0,22 đến +0,84 điểm. Chỉ 9 câu đổi kết quả, 6 cặp được sửa đúng và 3 cặp sai thêm. Tiki không đổi cặp nào, khoảng chênh lệch bằng 0 trên mẫu này. Không đủ bằng chứng để đổi mô hình. So sánh đầu đứng riêng và hệ kết hợp có cả khác biệt ngưỡng và cách học.

**Các từ được chú ý.** [Đối chiếu checkpoint](alignment.json) cho thấy từ có trọng số cao nhất nằm trong một đoạn bằng chứng của khía cạnh ở 85,41% trên 569 trường hợp Lazada và 97,56% trên 82 trường hợp Tiki. Chọn từ ngẫu nhiên đều có kỳ vọng lần lượt 26,79% và 37,50%. Có đoạn dài cả vế câu. Chỉ số này kiểm tra vị trí trên khía cạnh đã biết, không đo F1 trích xuất đoạn hay chứng minh từ đó quyết định dự đoán.

**Tài nguyên.** Trên GTX 1650, [225 lượt học đầu phân loại](training.json) mất tổng 131,92 giây, đỉnh bộ nhớ PyTorch cấp trên GPU 477,9 MiB, RAM tiến trình 1.148,7 MiB. Đã có đặc trưng PhoBERT khi đo. Chi phí trích xuất và huấn luyện bộ xác nhận tính riêng. Loss cuối thấp hơn đầu ở 225/225 lượt, gradient hữu hạn, ba checkpoint nạp lại khớp. Đây là bằng chứng máy chạy được hướng này.

## Vì sao F1 cao mà vẫn cần cải thiện?

1. **Lazada thiên về khen.** Giữ riêng dự đoán khen và bỏ hết dự đoán khác vẫn được 80,49% F1 cặp. Mô hình chỉ tìm đúng 11/29 cặp trung lập. Trong 18 cặp hụt, 14 đã có khía cạnh nhưng thiếu đúng cực tính. Có 47 cặp cảm giác dự đoán thừa và 21 cặp phản ứng bị bỏ sót. Cần kiểm tra lại ranh giới giữa cảm giác, kích ứng và da đầu.
2. **Tiki thiếu độ bao phủ lời chê.** Tìm đúng 9/19 cặp chê. Sáu trong mười cặp bỏ sót bị mất cả khía cạnh. Chỉ tìm đúng 2/8 cặp trung lập thuộc sáu dòng. Bỏ điều chỉnh ngôn ngữ đưa F1 chê lên 62,50% nhưng kéo F1 cặp xuống 78,48%. Thử tách riêng tác động của luật ở vòng sau.
3. **Câu theo mẫu dễ hơn.** [Phân tích bổ sung sau khi chốt](diagnostics.json) tìm vế câu từ bốn từ cách nhau bằng khoảng trắng, trùng toàn vế sau chuẩn hóa hoa thường và khoảng trắng với tập học. Lazada có 116 câu như vậy đạt 88,89%, còn 206 câu khác đạt 80,79%. Nhóm đầu có 248/254 cặp khen nên chưa tách được ảnh hưởng của lặp câu và tỷ lệ khen. Tiki có 80 câu không trùng vế đạt 78,08%. Không dùng lát cắt bổ sung để thay đổi Gate.

## Đề xuất sau Gate 5

- **P21 · Chất lượng nhãn.** Khóa quy tắc cho câu mô tả, lời chê ngầm, tên màu, cảm giác và phản ứng. AI gán hai lượt mù trên dữ liệu phát triển, trộn thứ tự, đo bất đồng và lưu cả hai phiên bản. Tách câu theo mẫu. Không yêu cầu người dùng gán thêm. Ghi rõ đây là tự kiểm tra của AI.
- **P22 · Thử từng thay đổi.** Giữ full_language làm đối chứng. So sánh lần lượt thêm mẫu chê và trung lập ở tập học, hiệu chỉnh ba ngưỡng trên phần chia bên trong, rồi thử bộ phân loại cực tính khi biết khía cạnh. Theo dõi số khía cạnh bị mất và số lần đúng khía cạnh nhưng sai cực tính. Dừng tăng độ phức tạp nếu không cải thiện ổn định trên cả hai cách chia.
- **P23 · Xác nhận mới nếu phần phát triển cải thiện.** Khóa lại một ứng viên. Tìm dòng sản phẩm chưa dùng từ nguồn được phép, đề xuất ≥15 dòng mỗi sàn. Tách lô phản ánh phân bố tự nhiên và lô chuyên kiểm tra nhãn hiếm, hướng đến ≥50 cặp mỗi lớp hiếm mỗi sàn cho lô sau. Đây là mục tiêu lấy mẫu đề xuất, không bảo đảm sức mạnh thống kê. Giữ sáu mốc trên lô tự nhiên, báo cáo lô khó riêng. Không dùng lại P17/P20 để chọn mô hình hoặc xác nhận lần nữa.

**Khi bảo vệ**, có thể trình bày đóng góp là nghiên cứu có đối chứng về chú ý theo khía cạnh trên phần cứng hạn chế. Kết quả mạnh nhất hiện nay là phát hiện khía cạnh. Hạn chế quan trọng nhất là nhận diện đúng thái độ khi khách hàng mô tả trải nghiệm mà không khen rõ ràng.
