# Vòng 2 · Ưu tiên mô tả có đoạn xác định

Sau vòng đầu, cấu hình balanced tìm 18/40 và 15/40 cặp trung lập. Riêng cách chia 137 có 9 dự đoán trung lập thừa về cảm giác và 7 về màu. Trên lô chẩn đoán chỉ tìm được 1/6. Kiểm tra một thay đổi ở đầu ra với các dấu hiệu mô tả từ hướng dẫn nhãn và phần học, không lấy cụm từ từng lỗi trên 299 câu để ghi nhớ đáp án.

Lấy trung bình điểm aug và span vì hai nhánh đều sử dụng dữ liệu bổ sung, cùng cải thiện F1 cặp trên cả hai cách chia. Giữ ngưỡng 0,38 dương, 0,33 âm. Đặt mốc so sánh trung lập 0,25 và 0,38. Ưu tiên tín hiệu trung lập có cụm từ mô tả cụ thể, xét dấu hiệu khen chê trong cùng vế. Không thêm cực tính chỉ vì sản phẩm có thuộc tính trong tên. Cho phép giữ cả mô tả và ý kiến nếu chúng nằm ở các đoạn riêng. Kiểm tra chỉ báo cụm giá tiền, màu sắc, kết cấu, mùi, bao bì, độ bám và bọt. Kiểm tra cả nguy cơ buộc dương thành trung lập. Báo riêng thay đổi F1, số cặp đúng tăng và dự đoán thừa.

Ứng viên chính local là kết hợp ngữ cảnh có điều chỉnh mô tả. Các thử nghiệm sau khi xem điểm vòng đầu đều mang tính phát triển. Không dùng lô mù để hiệu chỉnh.
