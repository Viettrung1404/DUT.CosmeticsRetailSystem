# Thử bổ sung sau khi thấy điểm chính

Kết quả chính 80,50% F1 cặp. Mô hình giữ đúng 14/40 cặp trung lập, giảm dự đoán thừa từ 25 xuống 10. Trong 26 cặp còn thiếu, 11 cặp mất luôn khía cạnh, 15 cặp có khía cạnh nhưng thiếu nhãn trung lập. Với màu son, nhánh ngữ cảnh mới tìm đúng 6/8 so với 3/8 khi kết hợp. Số liệu trên là căn cứ để chọn hướng bổ sung. Mọi phép thử dưới đây chỉ có tính thăm dò. Không chọn lại phương pháp chính, không thay quyết định Gate.

Giữ nguyên dự đoán tích cực, tiêu cực của phương pháp chính. Chỉ thay cách tìm mô tả trung lập. Tách chấm điểm với cùng cách làm cho nhánh từ vựng. Không dùng quy tắc đặc biệt cho màu son hay từng nhóm ngoài mẫu.

1. Ngưỡng trung lập 0,25 tương ứng gần nửa mốc F1 0,50. So sánh với giữ nguyên nhãn trung lập từ mô hình ngữ cảnh cục bộ và hợp hai tập ứng viên.
2. Chuyên biệt hóa bộ xác nhận cho trung lập. Dùng duy nhất các đặc trưng dự đoán chéo trong phần học, huấn luyện riêng ba bộ phân loại, lấy trung bình. So sánh với kết hợp trung bình điểm của bộ chung và bộ chuyên biệt. Giữ ngưỡng trung lập 0,25.
3. **Ứng viên bổ sung định trước.** Kết hợp tín hiệu bộ chung, bộ chuyên biệt và điểm ngữ cảnh cục bộ đã quy về cùng ngưỡng, trọng số bằng nhau. Điểm ngữ cảnh cục bộ dùng ngưỡng tối ưu F1 riêng trung lập trong phần học, co một nửa về ngưỡng chung của nhánh để giảm nhiễu. Đồng thời so với trung bình hai tín hiệu bỏ bộ chuyên biệt.
4. Đo F1 cặp, trung lập, các điều kiện 3A, chênh lệch ghép cặp theo sản phẩm so với phương pháp chính và đối chứng mạnh. Kiểm tra độ ổn định khi đổi seed của các bộ xác nhận với cùng các phần chia, không dùng seed tốt nhất để thay kết quả. Không coi bất kỳ kết quả nào trên tập này là test độc lập.
