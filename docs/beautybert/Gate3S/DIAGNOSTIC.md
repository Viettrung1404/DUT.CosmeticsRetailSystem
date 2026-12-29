# Phân tích bổ sung sau khi đã xem kết quả lần ba

Có 65 trường hợp cùng khía cạnh mang nhiều cực tính theo mô hình hai bước, 23 theo tham chiếu, 13 cùng xuất hiện ở cả hai. Đếm theo (câu, khía cạnh). Gồm cả kết hợp với mô tả trung lập.

Giữ nguyên kết quả, lựa chọn và ngưỡng chính. Chỉ thay cách gộp tại đầu ra, chấm lại cả nhánh có PhoBERT lẫn nhánh từ vựng tương ứng.

- Chỉ lấy cực tính tại đỉnh cao nhất của mỗi khía cạnh được phát hiện. Ghi cả các cặp đúng bị loại.
- Giữ thêm cực tính khác khi nhánh context cũng dự đoán cặp đó, dùng lex_context cho đối chứng cùng cấu trúc. Không thêm khía cạnh ngoài bước một.
- Kiểm tra kết hợp mềm bằng trung bình điểm context với điểm gộp theo cực tính của mô hình hai bước. Điểm gộp là giá trị lớn nhất của tích điểm khía cạnh và điểm cảm xúc đã chuẩn hóa trên các đoạn ứng viên. Ngưỡng chung chọn lại bằng F1 cặp trong train. So cùng cách gộp cho nhánh từ vựng.

Đây là thăm dò sau khi xem lỗi. Không chọn lại kiến trúc chính hoặc đổi phán quyết ở Gate 3. Không dùng nhãn thật để quyết định đoạn nào được giữ.
