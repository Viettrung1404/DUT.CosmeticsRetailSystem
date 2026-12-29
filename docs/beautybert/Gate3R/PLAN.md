# Gate 3 lần 2 · Kế hoạch trước khi xem nhãn mới

Theo đề xuất được duyệt sau [P13](../Gate3/REPORT.md), chưa mở P14. Giữ nguyên kết luận, mã lô và checkpoint trước. Chỉ nghiên cứu trên máy bằng [snapshot Lazada của trucmtnguyen](../data-audit/README.md), không đưa dữ liệu, bản chuyển thể, nhãn hoặc mô hình lên Git hay dịch vụ bên ngoài.

1. R1 kiểm tra 62 trường hợp đã gắn cờ bằng dự đoán ngoài mẫu, tìm các kiểu bất đồng, lưu giả thuyết kiểm tra cục bộ. Không tự sửa nhãn cũ.
2. R2 loại sản phẩm cũ và dòng nghi trùng qua tiêu đề, kiểm tra ID, quyền, trùng và gần trùng. Dành riêng sáu listing mới mỗi ngành cho test tương lai trước khi sàng lọc bằng mô hình. Giữ toàn bộ câu qua lọc cơ bản của các listing này, không xếp hạng hay gán nhãn. Đây là dự trữ chưa chấm, chưa đảm bảo đại diện thị trường.
3. R3 lấy 20 câu phát triển mỗi ngành từ các listing mới khác. Ưu tiên bất đồng giữa nhánh ngữ cảnh và từ vựng, tín hiệu tiêu cực, mô tả trung lập, phủ định, từ tương phản và nhãn thiếu. Mỗi listing tối đa ba câu. Chuẩn bị gợi ý cho người duyệt, kiểm tra Unicode, phục hồi và cách ly dữ liệu.
4. R4 người duyệt xác nhận 60 câu. Tách thời gian khỏi pilot cũ. Đề xuất giới hạn mới 30 phút chủ động kể cả tối đa sáu lượt lặp mù sau khoảng nghỉ. Thời gian ưu tiên hơn số lượng. Không tính gợi ý, bản nháp hoặc câu lặp thành nhãn huấn luyện. Chưa đủ lượt lặp thì ghi thiếu bằng chứng. Không mở lô 299.
5. R5 báo số cặp hiếm mới, nhóm, sản phẩm, tỷ lệ sửa và độ nhất quán. So sánh huấn luyện có và không có phần bổ sung trên chính ba fold ngoài của 299 câu, giữ tập đánh giá không đổi. Dùng cấu hình đã cố định, so sánh với đối chứng từ vựng mạnh. Không dùng 60 câu chọn chủ động để tuyên bố điểm tổng quát. Không mở tập dự trữ.
6. Xét lại Gate 3A và 3B theo [ngưỡng đã khóa](../Gate3/PLAN.md). Không chọn mô hình bằng điểm ngoài. Nếu thiếu bằng chứng thì tiếp tục ghi INCONCLUSIVE. Dừng trước P14.

Câu được chọn có chủ đích nên chỉ đo hiệu suất thu nhãn hiếm và tác động trên lô phát triển. Muốn khẳng định tiết kiệm nhãn so với chọn ngẫu nhiên cần có nhánh lấy mẫu ngẫu nhiên độc lập sau này.
