# BeautyBERT · Quyết định tại Gate 3

**Dừng sau P13. Cả 3A và 3B đều chưa đủ bằng chứng (INCONCLUSIVE).** Giữ nguyên bản thử P10. Đề xuất kiểm tra chất lượng nhãn trên một lô nhỏ, độc lập trước khi đầu tư thêm vào Transformer. Chưa mở P14.

[Lộ trình](ROADMAP.md) · [Tiêu chí trước thực nghiệm](PLAN.md) · [Quyết định tính tự động](decision.json) · [Tái lập](RUNBOOK.md)

## Gate 3A · Khả năng phát hiện đúng trải nghiệm

So sánh hai quy trình chọn cấu hình trên cùng 299 câu thuộc 60 sản phẩm. Từng câu chỉ được chấm ở phần đánh giá bên ngoài khi sản phẩm đó chưa xuất hiện trong phần học. Đơn vị là điểm phần trăm trên thang 0–100.

| Chỉ số | P10 | P13 | Ngưỡng | Còn thiếu |
|---|---:|---:|---:|---:|
| Micro-F1 cặp | 70,18 | 70,74 | 75 | 4,26 |
| Macro-F1 khía cạnh | 73,21 | 73,71 | 78 | 4,29 |
| Macro-F1 cảm xúc khi biết khía cạnh | 56,48 | 57,94 | 65 | 7,06 |
| F1 cặp tiêu cực | 45,90 | 45,45 | 60 | 14,55 |
| F1 cặp trung lập | 31,33 | 33,73 | 50 | 16,27 |
| Ngành yếu nhất, son môi | 62,17 | 63,77 | 68 | 4,23 |

Chưa đạt cả sáu tiêu chí. P13 tìm đúng 382 cặp, dự đoán thừa 178 và bỏ sót 138. So với P10 có thêm 2 cặp đúng, bớt 5 cặp thừa. Mức tăng micro-F1 là 0,57 điểm, khoảng bootstrap 95% từ −1,31 đến +2,50 điểm. Chưa xác nhận cải thiện thực sự. F1 ba phần ngoài lần lượt là 73,32%, 67,65% và 70,80%.

| Cực tính | Số cặp thật | Đúng | Thừa | Sót | Precision | Recall |
|---|---:|---:|---:|---:|---:|---:|
| Tích cực | 420 | 338 | 107 | 82 | 75,96% | 80,48% |
| Tiêu cực | 60 | 30 | 42 | 30 | 41,67% | 50,00% |
| Trung lập | 40 | 14 | 29 | 26 | 32,56% | 35,00% |

So với P10, nhận thêm 2 cặp tiêu cực đúng nhưng cũng thêm 8 cặp tiêu cực sai. Với trung lập, nhận thêm 1 cặp đúng và bớt 1 cặp sai. Khoảng chênh F1 tương ứng là [−5,79, +5,92] và [−6,45, +12,12] điểm. Các khoảng còn rộng. Chưa nên dùng để tự động cảnh báo nhược điểm.

## Gate 3B · Lợi ích riêng của PhoBERT

| So sánh trên cùng phần đánh giá | F1 đối chứng | Lợi thế của quy trình có PhoBERT | Khoảng 95%, điểm |
|---|---:|---:|---:|
| Từ vựng hai nhánh P10 | 67,42% | +3,32 | −0,08 đến +6,78 |
| Từ vựng chọn theo cùng hàm mục tiêu bên trong | 68,71% | +2,03 | −1,38 đến +5,21 |
| **Đối chứng từ vựng mạnh nhất, có chú ý theo khía cạnh** | **69,44%** | **+1,30** | **−1,74 đến +4,19** |

Quy tắc 3B yêu cầu ít nhất +3 điểm và cận dưới dương. So với đối chứng mạnh nhất, cả hai điều kiện đều chưa đạt. Đối chứng mạnh nhất được xác định sau khi chấm tất cả nhánh từ vựng để tránh chọn mốc yếu. Đây là phép so sánh thăm dò, khoảng bất định chưa hiệu chỉnh cho việc thử nhiều cấu hình. So với nhánh từ vựng được chọn hoàn toàn trong train, kết luận cũng giữ nguyên.

| Nhóm | Số câu | Có PhoBERT | Đối chứng mạnh nhất |
|---|---:|---:|---:|
| Da mặt | 100 | 68,99% | 66,48% |
| Son môi | 100 | 63,77% | 65,58% |
| Dầu gội | 99 | 81,62% | 77,51% |
| Có dấu hiệu phủ định | 87 | 64,02% | 67,89% |
| Có khía cạnh ngầm | 17 | 59,79% | 60,61% |
| Nhiều cực tính | 67 | 64,66% | 63,13% |
| Teencode theo danh sách từ | 49 | 64,25% | 61,00% |
| Ít nhất một cụm bằng chứng chưa xuất hiện nguyên dạng trong train | 223 | 72,07% | 71,90% |

Các lát cắt có thể giao nhau. Cụm mới chỉ là chỉ báo về bề mặt từ vựng, chưa xác định được đồng nghĩa. Chưa thấy lợi thế rõ ở câu phủ định hoặc ngầm. Nếu cần thử nghiệm giải thích giá trị ngữ cảnh, nên kiểm tra riêng các cặp gần giống nhau nhưng đảo nghĩa trên sản phẩm mới.

## P11 · Vị trí phát sinh lỗi

[Kiểm kê P11](p11.json) · [Chẩn đoán sau P13](diagnostic.json)

- Đã xác minh lô P10, 644 đoạn bằng chứng còn giao với ít nhất một từ, 520 cặp. Không phát hiện cùng cụm chuẩn hóa đơn giản của cùng khía cạnh mang hai nhãn cực tính khác nhau. Điều này chưa chứng minh nhãn chuẩn. Có 38 câu chênh ít nhất ba cặp giữa dự đoán P10 và nhãn, 26 câu bất đồng về việc có nhãn sản phẩm, tổng cộng 62 câu riêng biệt. Chỉ lưu cờ trong máy. Không sửa câu hoặc nhãn.
- Trong 32 cặp tiêu cực P10 bỏ sót, 16 cặp có khía cạnh không được nhận ra, 16 cặp có đúng khía cạnh nhưng thiếu cực tính đúng. P13 còn 15 và 15. Trong 26 cặp trung lập P13 bỏ sót, 18 cặp có đúng khía cạnh nhưng thiếu cực tính đúng.
- P13 dự đoán thêm 104 cặp thuộc khía cạnh không có trong câu và 74 cặp sai cực tính trên khía cạnh có thật. Cảm giác sử dụng chiếm 71/178 cặp thừa. Vỏ và thiết kế có 25 cặp bỏ sót, độ bám có 20. Có 17/64 câu trống bị gán ít nhất một cặp.
- Thử thay bằng nhãn thật **chỉ để phân tích lỗi**, nếu sửa hoàn hảo cực tính trên khía cạnh cả hai bên cùng nhận ra, F1 cặp thành 81,59%. Nếu chỉ bỏ mọi dự đoán ngoài các khía cạnh thật, F1 thành 78,28%. Đây là hai giả định riêng dùng đáp án, không phải kết quả huấn luyện hay dự báo điểm tương lai. Không cộng hai mức tăng.

## P12–P13 · So sánh phương pháp

[Bảng P12](P12.json) · [Bảng P13, ngưỡng, lựa chọn và log huấn luyện](P13.json)

Các dòng sau là cấu hình cố định với ngưỡng chọn trong train. Phân biệt với 70,74% của quy trình chọn tự động đã khóa. P12 và P13 chọn cùng ba biến thể ngoài mẫu, nên cho cùng điểm chính.

| Phương pháp | F1 cặp | Macro cảm xúc | F1 tiêu cực | F1 trung lập |
|---|---:|---:|---:|---:|
| E01 · Từ vựng hai nhánh | 67,42 | 48,64 | 29,03 | 28,99 |
| E02 · word6Joint cố định P10 | 71,90 | 55,89 | 45,10 | 27,69 |
| Ngưỡng riêng từng cực tính | 69,74 | 55,89 | 43,70 | 29,79 |
| Lấy mẫu cân bằng | 71,23 | 55,89 | 41,18 | 28,57 |
| Trọng số theo số mẫu hiệu dụng | 72,41 | 53,17 | 44,68 | 29,09 |
| Focal loss | 72,07 | 53,01 | 45,10 | 29,51 |
| Tăng trọng số từ nền dễ dự đoán nhầm | 71,91 | 56,36 | 42,55 | 27,12 |
| Thêm cửa sổ ngữ cảnh | 72,61 | 58,28 | 46,46 | 31,03 |
| E04 · Tầng 6 và 9 | **72,81** | 54,54 | 42,42 | 35,09 |
| E05 · Gộp vùng bằng chứng ước tính | 71,91 | 56,52 | 45,87 | 30,51 |
| E06 · Chú ý theo điểm khía cạnh | 71,45 | 55,59 | 42,42 | 26,23 |
| E07 · Chỉ loss cặp | 66,49 | 50,38 | 39,69 | 22,73 |
| E07 · Đa nhiệm, đọc cùng đầu cặp | 67,48 | 54,70 | 36,80 | 29,63 |
| E07 · Đa nhiệm, phối hợp đầu ra | 68,38 | 58,31 | 43,40 | 28,57 |
| E08 · Đa nhiệm và LoRA, phối hợp đầu ra | 70,00 | 56,83 | 42,31 | 30,77 |

E03 bị chặn. Truy vấn HEAD công khai tới tệp trọng số vinai/phobert-base trả HTTP 401 GatedRepo. Chưa thể tách ảnh hưởng của checkpoint gốc và checkpoint đã tinh chỉnh cảm xúc. Không gửi dữ liệu ra ngoài.

E04 cao nhất khi xem riêng micro-F1, nhưng chỉ đạt 42,42% F1 tiêu cực. Trong 48 biến thể tính cả hai quy tắc ngưỡng, cao nhất về tiêu cực là 47,92%, trung lập là 35,71% ở hai biến thể khác nhau. Việc chỉ thay bộ phân loại chưa đưa các chỉ số này đến ngưỡng đã đặt.

LoRA chạy được trên GTX 1650. Cả 12 lượt có gradient qua adapter, khoảng 91 giây cộng thời gian các lượt LoRA, đỉnh cấp phát PyTorch khoảng 510,3 MiB cho cấu hình cắt tại tầng 6. Máy còn khả năng thử nghiệm. Số đo không bao gồm toàn bộ VRAM hệ thống. Không có lý do từ lần chạy này để thuê GPU.

## Đề xuất sau Gate 3

**Ưu tiên kiểm tra nhãn và độ phủ trước, tạm dừng tìm kiến trúc trên lô cũ.** Không yêu cầu gán lại 299 câu hoặc tự động mở thêm phiên.

1. Nếu duyệt bước kế tiếp, trước tiên dùng nguồn đã cho phép để lập hai danh sách sản phẩm hoàn toàn mới, tách theo dòng và loại gần trùng trước khi lấy mẫu. Giữ riêng danh sách kiểm tra mù lấy theo phân bố tự nhiên, cấm dùng để chọn mô hình. Lô phát triển được phép chủ động chọn ca khó.
2. Đề xuất thử nhỏ 60 câu phát triển, 20 mỗi ngành, chọn bằng bất đồng giữa mô hình và dấu hiệu ngôn ngữ, không tự gán đáp án. Ưu tiên phủ định và phản ứng ở da mặt (chỉ đúng 3/14 cặp tiêu cực), nhận xét trung lập ở dầu gội (0/4), độ bám, màu và cảm giác ở son. Con số 60 nhằm đo khả năng thu được nhãn hiếm và thời gian, không đủ mặc định để làm test. Đây là ngân sách mới cần thống nhất, không dùng phần thời gian còn lại của P06.
3. Ẩn gợi ý khi kiểm tra mù, thống nhất ranh giới trung lập, không đề cập, nhiều sắc thái và phủ định. Lấy lại 10–15% sau một khoảng cách thời gian hoặc có người duyệt độc lập nếu có điều kiện. Đo tỷ lệ thu được nhãn hiếm, mức nhất quán và thời gian trước khi quyết định quy mô. Với P06 chỉ 9 lượt lặp và 266 câu giữ nguyên gợi ý Codex, không thể xem lô hiện tại là chuẩn độc lập.
4. Khi có đủ bằng chứng, giữ đối chứng từ vựng mạnh, so riêng cửa sổ ngữ cảnh và tầng 6+9 với cùng ngân sách tinh chỉnh. Chạy lại Gate 3 trên phần phát triển. Nếu 3A đạt và 3B vẫn chưa đạt, ưu tiên nhánh nhẹ cho bản thử, duy trì Transformer như giả thuyết cần chứng minh. Chỉ sử dụng test mới một lần khi quy trình đã khóa và đủ số cặp hiếm trên nhiều sản phẩm.

**Cách trình bày khi bảo vệ** “Em kiểm tra cả giá trị của nhãn bằng chứng lẫn giá trị riêng của Transformer. Khi nâng chất lượng đối chứng từ vựng, chênh lệch chỉ còn 1,30 điểm và khoảng bất định chứa 0. Vì vậy em giữ phương pháp nhẹ làm đối chứng, xác định lỗi do nhận diện khía cạnh và lỗi do phân cực riêng biệt, rồi ưu tiên kiểm tra nhãn hiếm trước khi tăng độ phức tạp.”
