# Vòng 4 · Giảm dự đoán trung lập thiếu căn cứ

Đã xem thống kê TP, FP và FN theo mức dấu hiệu, khía cạnh và điểm cạnh tranh trên 299 câu. Cách chia 137 có tới 10 cặp thừa về màu và 8 về cảm giác, nhiều trường hợp thiếu mô tả hoặc đã khen mạnh. Đây là điều chỉnh trên dữ liệu phát triển, có nguy cơ quá khớp. Không diễn giải là dự đoán độc lập dù các mô hình bên trong vẫn tách sản phẩm.

Khóa thay đổi cuối. Giữ nguyên hai điểm tích cực và tiêu cực của refine. Với trung lập, đòi hỏi mô tả hoặc mức tin cậy cao hơn khi không có cụm rõ ràng. Điểm ý kiến rất cao cần bằng chứng mạnh hơn. Giữ ưu tiên dạng vật lý và giá. So với áp dụng đồng nhất ngưỡng trung lập cao hơn. Không chỉnh sau khi xem lô mù. Nếu cấu hình precision đạt cả hai lần chia thì chọn nó. Nếu không thì ưu tiên cấu hình giữa refine và precision có số tiêu chí tối thiểu đạt cao hơn, sau đó F1 trung lập thấp nhất cao hơn, cuối cùng F1 cặp thấp nhất cao hơn. Báo riêng các lần thử trước.
