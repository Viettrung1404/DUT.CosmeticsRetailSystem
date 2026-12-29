# GlowUp BeautyBERT · Kết quả P14–P16 và Gate 4

**Đã chốt Gate 4 · INCONCLUSIVE.** F1 cặp trên sản phẩm mới đạt **77,78%**. Hai cách chia phát triển đạt 79,96% và 78,32%. Cả ba đều dưới mốc 80%. Việc gán nhãn và chấm điểm đã hoàn tất. Dừng trước P17.

[Kiểm chứng trên sản phẩm mới và quyết định hiện hành](STATUS.md) · [Tiến độ Studio](live.json) · [Kế hoạch khóa trước](PLAN.md) · [Bảng kết quả](dev.json) · [Lộ trình](ROADMAP.md)

## Đọc kết quả đúng phạm vi

Chấm chéo trên 299 đánh giá thuộc 60 nhóm sản phẩm, 520 cặp tham chiếu. Chỉ có 40 cặp trung lập và 60 cặp tiêu cực, 420 cặp còn lại tích cực. Có 60 đánh giá khác thuộc 35 nhóm chỉ dùng để học. Cả hai cách chia 42 và 137 dùng lại cùng dữ liệu phát triển. Mỗi cách chia có ba phần ngoài và ba phần con trong mỗi phần học. Không cộng hai lần chấm thành 598 đánh giá.

Lô P16 lấy ngẫu nhiên theo dòng sản phẩm từ nguồn phát triển đã sàng lọc, có 10 câu mỗi ngành. Không dùng kết quả lượt này để chọn phương pháp. Tập 334 câu của P17 vẫn đóng.

## P16 · Chốt lượt mù và kiểm tra sai số

[Kết quả gốc](p16.json) · [Đối soát độc lập bằng mã](audit.json) · [Quyết định](gate.json)

Một người duyệt đã hoàn thành 30/30 câu từ 15 dòng sản phẩm trong 11 phút 57 giây. Không có lượt khó hay bỏ qua. Kiểm tra lại thứ tự, nguồn nhãn mù, băm của tệp nhãn và dự đoán, lịch sử quyết định và giao nhau theo ID, sản phẩm, dòng sản phẩm với cả nhãn người và nhãn yếu. Cả 9 cấu hình khớp số đếm, F1 cặp và khoảng bootstrap 2.000 lượt theo dòng sản phẩm. Đây là kiểm tra bằng một cách tính khác, không có người gán nhãn thứ hai.

20 câu có nhận xét về sản phẩm, 6 câu về dịch vụ và 4 câu thiếu thông tin. Cấu hình chính dự đoán đúng toàn bộ tập cặp ở 19/30 câu, gồm 9/10 câu cần trả về tập rỗng. Trên 34 cặp tham chiếu, mô hình tìm đúng 28, dự đoán thừa 10 và bỏ sót 6. Precision 73,68%, recall 82,35%. F1 cặp 77,78%, khoảng 95% từ 65,21% đến 86,96%. Khoảng này rộng do chỉ có 15 dòng sản phẩm.

| Ngành | Cặp đúng | Thừa | Sót | F1 cặp |
|---|---:|---:|---:|---:|
| Chăm sóc da | 7 | 0 | 1 | 93,33% |
| Trang điểm | 10 | 5 | 2 | 74,07% |
| Chăm sóc tóc | 11 | 5 | 3 | 73,33% |

### Vì sao điểm chung chưa phản ánh được khả năng nhận biết cảm xúc?

Trong 34 cặp tham chiếu có 30 tích cực, 4 trung lập và **0 tiêu cực**. Cả 38 cặp dự đoán của cấu hình chính đều tích cực. Mô hình tìm đúng 28/30 cặp tích cực và 0/4 cặp trung lập. Với tiêu cực, giá trị 0 trong bảng tự động là quy ước của hàm tính điểm khi thiếu mẫu. **Chưa đánh giá được khả năng phát hiện lời chê** trên lô này. Macro-F1 cảm xúc 32,79% giữ cách tính ba lớp đã khóa, kể cả lớp vắng mặt.

- Cả 4 khía cạnh có mô tả trung lập đều được phát hiện. Ba trường hợp cảm giác có cả mô tả và lời khen, mô hình chỉ giữ lời khen. Một mô tả giá được gán tích cực. Cần giữ được nhiều bằng chứng cho cùng khía cạnh.
- Trong 10 cặp thừa có 9 cặp thuộc khía cạnh không có trong nhãn câu và 1 cặp sai cực tính ở giá. Riêng gãy rụng và màu son mỗi loại có 3 dự đoán thừa.
- Macro-F1 khía cạnh theo cách chấm đã khóa là 89,90% trên 8 khía cạnh có mẫu thật. Nếu tính cả hai khía cạnh chỉ có dự đoán thừa là gãy rụng và bao bì, trung bình trên 10 khía cạnh là 71,92%. Đây là phân tích bổ sung, không đổi tiêu chí sau khi chấm.

Kiểm tra bổ sung bằng cách giữ các khía cạnh dự đoán rồi gán tất cả thành tích cực cho kết quả P16 y hệt 77,78%. Cùng thao tác trên hai lượt phát triển làm F1 giảm từ 79,96% xuống 73,39% và từ 78,32% xuống 73,33%. Điều này cho thấy lô P16 thiếu độ đa dạng để phân biệt các cách học cảm xúc. Không suy rộng rằng mô hình luôn dự đoán tích cực.

### So sánh mô hình trên cùng 30 câu

| Phương pháp | F1 cặp chia 42 | F1 cặp chia 137 | F1 cặp P16 |
|---|---:|---:|---:|
| Đối chứng từ vựng kiểm tra bằng chứng riêng | 79,25% | 76,85% | 78,87% |
| Stacking Gate 3T | 80,50% | 78,37% | 76,71% |
| Stacking và mạng một nhiệm vụ | 80,15% | 78,31% | 77,78% |
| Stacking và đa nhiệm chỉ nhãn người | 80,65% | 78,69% | 77,78% |
| Cấu hình chính thêm nhãn yếu | 79,96% | 78,32% | 77,78% |

Ba nhánh có mạng mới cho tập cặp dự đoán giống hệt nhau ở cả 30 câu. Đối chứng từ vựng có cùng 28 cặp đúng và ít hơn một cặp thừa tính theo tổng số. Chênh lệch F1 của cấu hình chính so với đối chứng là −1,10 điểm phần trăm, khoảng 95% từ −5,52 đến +2,39. Không có căn cứ chọn mô hình thắng từ lô này.

## P14 · Bổ sung có chọn lọc

Tách toàn bộ 15 dòng của P16 trước. Sau khi loại 60 câu đã duyệt ở Gate 3R và các dòng P16, còn 1.080 câu ứng viên. Các quy tắc tìm mô tả đặc tính và lời chê, kiểm tra phủ định và thái độ gần đoạn, ưu tiên câu tương phản và giới hạn số câu mỗi sản phẩm. Thu được 31 câu thuộc 21 dòng sản phẩm, gồm 22 chăm sóc da, 4 trang điểm và 5 chăm sóc tóc. Có 5 câu chứa từ tương phản.

Có 16 đoạn trung lập và 15 đoạn tiêu cực. Trong đó 11 đoạn về phản ứng khó chịu và 9 đoạn mô tả cảm giác. Mỗi nhãn chỉ tác động vào từ nằm trong đoạn khớp. Các từ còn lại không bị coi là ví dụ âm. Không tính nhãn yếu thành nhãn người hay đưa vào điểm tham chiếu. Trên 60 câu đã duyệt chỉ dùng cho huấn luyện, 23/28 lần quy tắc đề xuất trùng cặp với người gán. Phép kiểm tra này không chứng minh 23/28 đoạn khớp ranh giới và không xác định độ chính xác trên 31 câu mới.

[Nguồn và giới hạn sử dụng](../data-audit/README.md) · [Tách dòng sản phẩm](split.json) · [Phân bố nhãn bổ sung](p14.json)

## P15 · Tác động của từng thay đổi

| Cấu hình | F1 cặp 42 | F1 cặp 137 | F1 trung lập 42 | F1 trung lập 137 |
|---|---:|---:|---:|---:|
| Từ vựng mạnh nhất, kiểm tra bằng chứng riêng | 79,25% | 76,85% | 34,48% | 29,09% |
| Stacking Gate 3T | 80,50% | 78,37% | 43,75% | 28,57% |
| Thêm mạng chỉ học cặp | 80,15% | 78,31% | 40,62% | 29,03% |
| Thêm mạng đa nhiệm, chỉ nhãn người | **80,65%** | **78,69%** | **46,15%** | 26,23% |
| Đa nhiệm thêm nhãn yếu, phương pháp chính | 79,96% | 78,32% | 40,62% | 25,00% |

**Đa nhiệm có ích không?** So với cùng mạng tắt các nhiệm vụ phụ, F1 cặp tăng 0,50 điểm phần trăm ở cách chia 42 và 0,38 điểm ở cách chia 137. Khoảng chênh lệch 95% tương ứng [−0,04 đến +1,09] và [−0,20 đến +1,03] đều chứa 0. Tín hiệu nhỏ, chưa đủ để kết luận đa nhiệm tốt hơn.

**Thêm nhãn yếu có ích không?** So với đa nhiệm chỉ học nhãn người, F1 cặp giảm 0,69 điểm [−1,32 đến −0,11] và 0,38 điểm [−1,27 đến +0,49]. Nhãn bổ sung tập trung nhiều vào chăm sóc da và chỉ có hai đoạn màu trung lập. Mẫu nhỏ, mất cân bằng và quy tắc bỏ sót ngữ cảnh là các nguyên nhân có thể kiểm tra. Chưa thể quy toàn bộ chênh lệch cho một nguyên nhân.

**PhoBERT có vượt đối chứng mạnh?** Cấu hình chính hơn đối chứng từ vựng 0,71 và 1,47 điểm. Cả hai khoảng chênh lệch 95% đều chứa 0. Không dùng đối chứng yếu hơn để suy ra lợi ích của PhoBERT. Tất cả khoảng chênh lệch dùng 2.000 lượt bootstrap ghép cặp theo dòng sản phẩm, không bao gồm toàn bộ bất định khi chọn kiến trúc.

### Kiến trúc có thể trình bày khi bảo vệ

PhoBERT đóng băng cung cấp biểu diễn tầng 6 và 9 cho từng từ. Ghép biểu diễn trung bình với ngữ cảnh gần trong cùng mệnh đề, thu được 1.536 chiều. Một tầng ẩn 96 chiều học chung, sau đó chia đầu ra thành 42 điểm cặp, 14 điểm khía cạnh, 3 điểm cực tính và 1 điểm có bằng chứng. Hàm mất mát của cấu hình chính gồm các phần sau.

- Mất mát cặp có trọng số cho lớp hiếm.
- Mất mát phụ cho khía cạnh, cực tính và bằng chứng, trọng số lần lượt 0,35, 0,12 và 0,08.
- Phạt bỏ sót cặp được quy tắc đánh dấu, trọng số 0,018. Nhánh đối chứng đa nhiệm tắt riêng thành phần này.

Khi suy luận chỉ lấy 42 đầu ra cặp của mạng mới. Gộp điểm cao nhất theo từ và lấy trung bình ba seed học trước khi đưa vào bộ xác nhận của Gate 3T. Bộ xác nhận được học trên dự đoán chéo của phần học. Không dùng điểm từ mô hình đã huấn luyện trên chính câu đó để dạy bộ xác nhận. Giữ ngưỡng 0,38. Đối chiếu từng dự đoán của ba mốc cũ với tệp đã lưu cho cả hai cách chia.

## P16 · Độ ổn định và tài nguyên

| Điều kiện Gate 4 | Mốc | Chia 42 | Chia 137 |
|---|---:|---:|---:|
| Micro-F1 cặp | 80% | 79,96% | 78,32% |
| Macro-F1 khía cạnh | 78% | 83,39% | 82,33% |
| Macro-F1 cảm xúc khi biết khía cạnh | 65% | 69,83% | 62,97% |
| F1 cặp tiêu cực | 60% | 66,67% | 61,11% |
| F1 cặp trung lập | 50% | 40,62% | 25,00% |
| F1 cặp ngành thấp nhất | 68% | 75,84% | 73,23% |

Ngưỡng áp dụng cho điểm chưa làm tròn. Cấu hình chính đạt 4/6 và 3/6 điều kiện. Ở cách chia 42, 415 cặp đúng, 103 cặp thừa, 105 cặp sót. Khi chia lại, 410 đúng, 117 thừa, 110 sót. Ở cả hai lượt có 11 cặp trung lập bị bỏ sót do mất khía cạnh. Số cặp trung lập có khía cạnh nhưng sai hoặc thiếu cảm xúc tăng từ 16 lên 21. Cần kiểm tra cách phân biệt câu mô tả với lời khen chê, kể cả khi đã tìm đúng đối tượng.

| Seed học mạng | F1 cặp chia 42 | F1 cặp chia 137 |
|---|---:|---:|
| 42 | 80,12% | 78,19% |
| 17 | 81,08% | 78,46% |
| 97 | 80,78% | 78,73% |

Không chọn lại seed tốt nhất. Gộp điểm trước khi học bộ xác nhận khác với lấy trung bình F1 của các lần chạy. Đổi nhóm sản phẩm làm kết quả thay đổi đáng kể hơn đổi seed trong các lượt này.

**GTX 1650 đáp ứng thí nghiệm này.** 25 lần chia hoặc khớp trên toàn bộ dữ liệu học, mỗi lần 3 cấu hình và 3 seed, tổng cộng 225 lượt học đầu phân loại. Dùng lại đặc trưng PhoBERT đã lưu và huấn luyện theo lô tối đa 2.048 từ. Tổng đo riêng bước này 41,79 giây, đỉnh cấp phát PyTorch 229,3 MiB VRAM và đỉnh bộ nhớ tiến trình 1.258,8 MiB. Bước ghép mô hình và chấm trên CPU khoảng 61 giây theo lần chạy đầu. Số đo không bao gồm toàn bộ chi phí trích xuất đặc trưng ban đầu. Đã kiểm tra gradient, mất mát, lưu và nạp lại một đầu phân loại mẫu. Chưa tạo gói triển khai.

[Nhật ký phần cứng](training.json) · [Dấu vân tay dự đoán P16](frozen.json) · [Kiểm chứng](verification.json)

## Quyết định đầu tư

1. **Giữ Stacking Gate 3T và đối chứng từ vựng.** Giữ đa nhiệm chỉ dùng nhãn người làm ứng viên. Tạm bỏ nhãn yếu vì điểm giảm ở hai cách chia và không thay đổi dự đoán P16. Chưa có lý do nâng GPU hoặc tiếp tục dò ngưỡng trên 299 câu.
2. **Ưu tiên một đợt kiểm tra lỗi có giới hạn trước khi gán nhãn hàng loạt.** Đề xuất chọn tối đa 60 câu từ các dòng chưa tham gia học hoặc chấm, chia đều ba ngành. Tìm đủ lời chê, mô tả và trường hợp vừa mô tả vừa khen cùng khía cạnh. Chọn ứng viên bằng dấu hiệu văn bản rồi duyệt mù, không lấy dự đoán làm đáp án. Soát độc lập một phần nếu có người thứ hai. Nếu thiếu nguồn phù hợp, báo thiếu thay vì lấy từ P17. Đây là lô chẩn đoán có chọn lọc, không gộp vào F1 đại diện.
3. **Chỉ thử sửa mô hình khi có bằng chứng.** Nếu bất đồng tập trung ở ranh giới nhãn, làm rõ hướng dẫn trước. Nếu lỗi bỏ mô tả đi kèm lời khen lặp lại trên nhãn nhất quán, so cách giữ hai đoạn chứng cứ riêng với bộ xác nhận hiện tại. Đo đồng thời số cặp đúng thu hồi và số dự đoán thừa mới. Kiểm tra riêng các dự đoán thừa về gãy rụng và màu son.
4. Giữ kín lô 334 câu. Không dùng 30 câu P16 để học hay chọn ngưỡng. Chỉ xem xét lại Gate 4 với cấu hình khóa trước và lô đại diện mới có đủ ba cực tính. Các bước trên là đề xuất, chưa mở thêm phiên gán nhãn.
