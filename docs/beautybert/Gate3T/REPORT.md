# Gate 3 lần 4 · F1 cặp tăng, nhận diện mô tả trung lập vẫn thiếu ổn định

**Đề xuất giữ phương pháp xác nhận từng cặp làm ứng viên nghiên cứu. Tạm dừng tối ưu trên cùng 299 câu.** So với context, F1 cặp tăng 6,76 điểm phần trăm ở cách chia gốc và 5,42 điểm khi đổi nhóm sản phẩm. Chưa xác nhận được F1 ổn định trên 80% hay lợi thế riêng của PhoBERT. Chưa thay checkpoint, mở P14 hoặc sử dụng nội dung 334 câu dự trữ.

[Kế hoạch trước khi chấm](PLAN.md) · [Điểm chính](results.json) · [Thử trung lập](neutral.json) · [Đổi nhóm sản phẩm](resplit.json) · [Đối soát](verification.json) · [Lộ trình](ROADMAP.md)

## 1. Kiểm tra nhãn của người duyệt

Cả 12 lượt đều hợp lệ, hết 5 phút 8 giây, mỗi ngành 4 câu. F1 khía cạnh 84,85%. Trong 14 khía cạnh trùng ở hai lượt, có 12 lần giữ nguyên tập cảm xúc, tương ứng 85,71%. Hai lần thay đổi cảm xúc đều thuộc màu son. Chỉ 7/12 câu trùng hoàn toàn về tập cặp. Ngoài khác biệt ở màu son còn có trường hợp bỏ sót khía cạnh hoặc đổi cách phân biệt độ bám và dễ tán.

Cả hai chỉ số quy định vượt 80% trên lô này. [Kiểm tra mù](../Gate3S/blind.json) đo độ lặp lại của một người trên mẫu nhỏ, sau khi làm rõ hướng dẫn. Lượt gốc có hỗ trợ gợi ý. Không có người duyệt độc lập thứ hai và không thay nhãn tham chiếu bằng lượt làm lại.

## 2. Giải thích phương pháp khi bảo vệ

Một câu có thể vừa khen màu vừa chê độ bám. Với 14 khía cạnh và 3 cảm xúc, hệ thống có tối đa 42 cặp cần xem xét. Mỗi cặp có thể xuất hiện hoặc vắng mặt. Đầu tiên, dùng nhãn bằng chứng trong phần học để học vị trí từ quan trọng. Khi dự đoán, mô hình chỉ nhận văn bản và nhóm ngành. Một nhánh đọc từ, cụm từ, vị trí trái phải, viết tắt, dấu hiệu phủ định và mô tả. Nhánh có PhoBERT kết hợp thêm biểu diễn đóng băng ở tầng 6 và 9. Không huấn luyện lại toàn bộ PhoBERT.

Bước tiếp theo dùng **stacking**. Bộ xác nhận xét điểm của các mô hình, điểm của cảm xúc cạnh tranh, độ mạnh và vị trí của bằng chứng khác trong cùng câu. Sau đó lấy trung bình đầu ra của hồi quy logistic, Extra Trees và gradient boosting theo histogram. Các cặp từ 0,38 trở lên và hợp lệ với ngành được giữ. Điểm chưa hiệu chuẩn thành xác suất tin cậy cho người mua. Mỗi khía cạnh được phép có nhiều cảm xúc.

Trong mỗi phần học ngoài, chia thêm ba phần con theo sản phẩm. Bộ xác nhận chỉ học từ dự đoán trên phần con mà các mô hình cơ sở chưa học. Cách này tránh việc bộ xác nhận học theo độ tự tin quá cao trên dữ liệu vừa dùng để khớp mô hình.

- Chấm ngoài đúng 299 câu, 60 nhóm sản phẩm, 520 cặp gồm 420 tích cực, 60 tiêu cực và 40 trung lập. Có 64 câu không có cặp. 60 câu bổ sung thuộc 35 nhóm khác chỉ tham gia học mô hình cơ sở. Không tính 12 câu lặp thành dữ liệu mới.
- Giữ tách biệt ID, sản phẩm và dòng sản phẩm ở 3 phần ngoài và 9 phần con cho mỗi cách chia. Không truyền sao, ID, gợi ý hoặc bằng chứng tham chiếu của câu chấm cho mô hình.
- Đây là kết quả phát triển. Dữ liệu cũ đã ảnh hưởng đến việc chọn 60 câu bổ sung và thiết kế các đặc trưng. Hai cách chia dùng lại cùng 299 câu. Các khoảng 95% dưới đây dùng 2.000 lượt bootstrap ghép cặp theo sản phẩm trên dự đoán đã lưu, chưa tính toàn bộ bất định của quá trình chọn phương pháp.

## 3. Chấm phương pháp chính theo điều kiện đã khóa

| Chỉ số | Context trước đây | Xác nhận cặp, chia gốc | Xác nhận cặp, chia lại | Mục tiêu 3A |
|---|---:|---:|---:|---:|
| Micro-F1 cặp | 73,74% | **80,50%** | 78,37% | 75% |
| Macro-F1 khía cạnh | 77,98% | 84,62% | 82,36% | 78% |
| Macro-F1 cảm xúc khi biết khía cạnh | 61,52% | 68,70% | 63,57% | 65% |
| F1 cặp tiêu cực | 52,73% | 66,06% | 60,95% | 60% |
| F1 cặp trung lập | 35,44% | **43,75%** | **28,57%** | 50% |
| Nhóm thấp nhất | 65,53% | 76,24% | 73,39% | 68% |

**3A · INCONCLUSIVE.** Đạt 5/6 tiêu chí ở cách chia gốc và 4/6 khi chia lại. Khoảng 95% của F1 cặp ở cách chia gốc từ 77,18% đến 83,56%. Từng phần chấm ngoài lần lượt đạt 80,00%, 80,23%, 81,46%. Thay seed học của bộ xác nhận bằng 17 và 97 cho kết quả 80,62% và 80,46% trên cùng cách chia. Thay nhóm sản phẩm ảnh hưởng nhiều hơn thay seed học trong các lượt này.

| Cách chia | Context | Đối chứng từ vựng mạnh nhất đã chấm trong lượt | Mô hình chính | Chênh với context, khoảng 95% | Chênh với từ vựng, khoảng 95% |
|---|---:|---:|---:|---:|---:|
| Seed 42 | 73,74% | 79,25% | 80,50% | +6,76 [4,13 đến 9,19] | +1,25 [−0,66 đến 3,23] |
| Seed 137 | 72,95% | 76,85% | 78,37% | +5,42 [3,03 đến 7,87] | +1,52 [−0,62 đến 3,60] |

**3B · INCONCLUSIVE.** Cả hai chênh lệch so với từ vựng dưới 3 điểm và khoảng bất định chứa 0. Khi chọn lại đối chứng tốt nhất trong mỗi lượt bootstrap ở cách chia gốc, khoảng chênh lệch từ −0,89 đến +3,01 điểm. Đối chứng từ vựng mạnh nhất cũng có bộ xác nhận và điều kiện bằng chứng riêng cho cảm xúc bổ sung. So sánh cùng cấu trúc không áp điều kiện này cho cả hai nhánh cho kết quả 80,50% so với 79,18%. Không thể quy toàn bộ mức tăng so với context cho PhoBERT.

## 4. Điều gì đã thay đổi?

| Cấu hình trên cách chia gốc | F1 cặp | F1 trung lập |
|---|---:|---:|
| Context | 73,74% | 35,44% |
| Chỉ thêm điều kiện hai đoạn tách biệt vào context | 73,66% | 36,36% |
| Bộ xác nhận với các điểm cũ và thông tin về đoạn | 76,98% | 41,79% |
| Ngữ cảnh cục bộ mới, chưa có bộ xác nhận | 78,01% | 47,22% |
| Chỉ hồi quy logistic để xác nhận | 79,49% | 40,00% |
| Chỉ Extra Trees để xác nhận | 79,96% | 43,33% |
| Chỉ gradient boosting để xác nhận | 79,13% | 44,78% |
| Trung bình ba bộ xác nhận, ngưỡng chính | **80,50%** | 43,75% |
| Tăng ngưỡng lên 0,45 | 80,85% | 37,93% |

Ngưỡng 0,45 có F1 chung cao nhất trong bảng nhưng làm giảm F1 trung lập. Không chọn lại ngưỡng sau khi xem kết quả. Điều kiện hai đoạn tách biệt đơn thuần cũng không giải quyết được vấn đề. Kết quả ủng hộ việc kết hợp thông tin ngữ cảnh và học cách xác nhận cặp.

Trên cách chia gốc, số cặp đúng tăng từ 396 lên 417, số cặp thừa giảm từ 158 xuống 99, số cặp sót giảm từ 124 xuống 103. Precision đạt 80,81%, recall đạt 80,19%. Dự đoán thừa do sai khía cạnh giảm từ 98 xuống 66, thừa cảm xúc trên khía cạnh có thật giảm từ 60 xuống 33. Có 21 trường hợp dự đoán nhiều cảm xúc, nhưng chỉ 7 trùng với 23 trường hợp đa cảm xúc thật về vị trí câu và khía cạnh. Không thể suy ra mô hình hiểu tốt ý kiến trái chiều chỉ từ tổng số dự đoán.

| Ngành | Context | Mô hình chính | Mô hình chính khi chia lại |
|---|---:|---:|---:|
| Chăm sóc da | 74,43% | 79,42% | 78,57% |
| Trang điểm | 65,53% | 76,24% | 73,39% |
| Chăm sóc tóc | 83,71% | 87,01% | 84,42% |

Cần thận trọng với phản hồi tiêu cực về chăm sóc da. Mô hình chính tìm đúng 3/14 cặp ở cách chia gốc. Kết quả tổng thể chưa đủ để hiển thị tỷ lệ phàn nàn đáng tin cho khách hàng.

## 5. Thử riêng cho trung lập

[Thiết kế bổ sung](NEUTRAL.md) được lập sau khi thấy lỗi của phương pháp chính. Giữ nguyên mọi dự đoán tích cực và tiêu cực. Ở cách chia gốc, bộ xác nhận chung tìm đúng 14/40 cặp trung lập, bằng context nhưng giảm dự đoán thừa từ 25 xuống 10. Trong 26 cặp sót, 11 mất khía cạnh và 15 có khía cạnh nhưng thiếu cảm xúc trung lập.

| Cách dự đoán trung lập | F1 cặp | F1 trung lập | F1 cặp chia lại | F1 trung lập chia lại |
|---|---:|---:|---:|---:|
| Bộ xác nhận chung | 80,50% | 43,75% | 78,37% | 28,57% |
| Bộ chuyên biệt | 80,69% | 51,35% | 78,12% | 32,43% |
| Ba tín hiệu, ứng viên bổ sung định trước | 80,49% | 50,63% | 78,24% | 34,67% |

Ứng viên ba tín hiệu phối hợp bộ chung, bộ chuyên biệt và điểm ngữ cảnh cục bộ. Trên cách chia gốc, 20 đúng, 19 thừa và 20 sót. F1 trung lập tăng 6,88 điểm so với bộ chung nhưng khoảng 95% của chênh lệch từ −2,62 đến +18,62 điểm. Khi đổi nhóm sản phẩm, chỉ còn 13 đúng, 22 thừa và 27 sót. Các biến thể vượt 3A trên một cách chia chưa lặp lại được ở cách chia khác. Không thay kết luận đã khóa bằng biến thể thăm dò.

## 6. Hướng tiếp theo

1. Giữ bộ xác nhận chung và đối chứng từ vựng làm hai mốc. Giữ ứng viên ba tín hiệu cho thí nghiệm riêng về trung lập. Dừng việc điều chỉnh thêm trên cùng tập phát triển để tránh học theo lỗi đã biết.
2. Ưu tiên kiểm tra chất lượng nhãn. Với màu son và cảm giác, phân biệt mô tả đặc tính với đánh giá có thái độ. Tách riêng câu vừa mô tả vừa khen hoặc chê. Nếu có người thứ hai, cho họ gán độc lập một phần trước khi trao đổi. Giữ nhãn bất đồng và phiên bản quy tắc.
3. Nếu tiếp tục, khóa trước mô hình, cách chấm và danh sách sản phẩm chưa tham gia phát triển. Dùng một lô đại diện để ước lượng F1 chung và một lô giàu mô tả trung lập, phản hồi tiêu cực về da để phân tích lỗi. Không trộn lô chọn theo lỗi vào tỷ lệ chung. Chưa dùng tập dự trữ để tinh chỉnh.
4. Chưa có căn cứ yêu cầu mua GPU hoặc huấn luyện mô hình lớn hơn. Khi bảo vệ, có thể trình bày đóng góp thực nghiệm về xác nhận cặp và kiểm soát rò rỉ. Chưa thể tuyên bố mô hình vượt 80% trên sản phẩm mới hay PhoBERT thắng rõ đối chứng từ vựng.
