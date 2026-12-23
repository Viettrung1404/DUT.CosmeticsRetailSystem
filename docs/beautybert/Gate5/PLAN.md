# P17–P20 và Gate 5 · Giao thức khóa trước nhãn

Sau [Gate 4.1](../Gate41B/REPORT.md), chủ dự án cho phép mở lô P17 và yêu cầu AI tự gán. Đã kiểm tra băm, số lượng, tên sản phẩm và phân bố nhóm trước khi lập kế hoạch này, chưa đọc bình luận hoặc nhãn P17. Không sửa dữ liệu trước đây. Tiếp tục nghiên cứu cục bộ phi thương mại theo [hồ sơ Lazada](../data-audit/README.md) và [hồ sơ Tiki](../Gate41B/PLAN.md). Không tích hợp bán hàng hoặc dùng API trả phí.

| Mốc | Thiết kế và tiêu chí hoàn thành |
|---|---|
| P17 | Mở đúng 334 đánh giá Lazada đã cách ly, 18 dòng. Kiểm tra theo ID, dòng và gần trùng. Đóng băng dự đoán full_language và mọi biến thể trước khi gán. AI đọc từng câu theo [sổ tay](../annotation/GUIDE.md) và [bổ sung](../Gate3S/GUIDE.md), ghi đoạn Unicode, nguồn và mẫu khó. Lưu cả câu dịch vụ và thiếu thông tin. Chỉ loại câu vô nghĩa, lạc đề hoặc thông tin cá nhân không thể xử lý. Báo lô đầy đủ và độ nhạy khi loại gần trùng. |
| P18 | Thiết kế đầu đọc theo khía cạnh trên biểu diễn PhoBERT đóng băng. Học 14 phân bố chú ý theo từ, 42 cặp và bằng chứng từ. So sánh với lấy tối đa và tắt giám sát bằng chứng. Kiểm tra loss, gradient, lưu và tải lại. |
| P19 | Giữ 299 câu phát triển, hai cách chia 42 và 137 theo dòng. Giữ 499 câu phụ chỉ để học. Đối chứng từ vựng mạnh, Stacking PhoBERT, full và full_language của Gate 4.1. Đo riêng mô hình mới, tác động của chú ý, giám sát bằng chứng và luật ngôn ngữ. Huấn luyện bộ xác nhận bằng điểm chéo bên trong tập học. |
| P20 | Chấm đúng các cấu hình đã khóa cho cả hai sàn. Chọn ngẫu nhiên tối đa 30 câu Tiki mới mỗi ngành, seed 520, cân bằng theo dòng trong khả năng nguồn. Không học trên các dòng này, không dùng lại 60 câu Tiki đã chấm. Có thể trùng dòng với lô kiểm tra trước nên chỉ là kiểm chứng trên bình luận mới thuộc các dòng đã khảo sát. |
| Gate 5 | Báo cáo kết quả, độ nhạy theo sản phẩm, lỗi và đề xuất. Dừng trước triển khai. |

**Thứ tự chống rò rỉ.** Tách P17 và P20 trước. Chạy kỹ thuật P18–P19 trước khi đọc nhãn kiểm tra, sau đó gán và chấm P17, P20. Không thay phương pháp theo điểm hai lô. Dữ liệu kiểm tra chỉ độc lập về sản phẩm so với học. Cùng AI xây dựng thuật toán và gán nhãn, không có người duyệt độc lập.

## Quyết định trước thí nghiệm

Giữ nguyên sáu mốc và hàm tính của Gate 4.1. F1 cặp ≥80%, macro khía cạnh ≥78%, macro cảm xúc có điều kiện ≥65%, F1 cặp chê ≥60%, trung lập ≥50%, ngành thấp nhất ≥68%. Không thiếu cực tính. Ứng viên nghiên cứu chính là mô hình kết hợp điểm chú ý có giám sát bằng chứng và bộ xác nhận của nhánh large, giữ nửa trọng số corrected và bước ngôn ngữ của full_language. Giữ ngưỡng 0,38/0,33/0,25. Các biến thể chỉ dùng để so sánh. Không lấy phiên bản tốt nhất trên test. Đo riêng việc đưa thêm đầu đọc vào mô hình so với full_language.

- **GO cho thử nghiệm nội bộ liên sàn** nếu cùng ứng viên chính đạt cả sáu mốc ở cả hai cách chia phát triển và ở từng sàn, kiểm tra kỹ thuật hợp lệ. Chưa tương đương quyền triển khai sản phẩm.
- **NO_GO với cấu hình hiện tại** nếu cận trên khoảng 95% F1 cặp thấp hơn 80% ở ít nhất một sàn có từ 15 dòng, hoặc cả hai sàn đều như vậy. Các trường hợp chưa đủ bằng chứng còn lại là **INCONCLUSIVE**. Không suy rộng quyết định ra toàn bộ đề tài.
- Chỉ khẳng định lợi thế của kiến trúc mới nếu chênh lệch F1 cặp có cận dưới dương trên cả hai sàn so với full_language. Bootstrap ghép cặp 2.000 lượt theo dòng, seed 42. Với ít hơn 15 dòng chỉ mô tả. Dùng mức sàn gốc, tiêu chí liên sàn và quy tắc khoảng bất định cho Gate 5 là quyết định thiết kế mới. Không mở thêm tập thử đến khi có điểm đẹp.
