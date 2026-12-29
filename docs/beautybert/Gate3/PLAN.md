# P11–P13 · Kế hoạch khóa trước khi huấn luyện

Tiếp theo [P10](../P10/REPORT.md), được yêu cầu dừng và đề xuất tại Gate 3. Chỉ dùng 299 đánh giá, 60 nhóm sản phẩm, 644 đoạn và 520 cặp của lô đã đóng. Giữ cả 64 câu có tập nhãn rỗng. Không sửa nhãn, mở Studio, thêm dữ liệu, trả phí hoặc thay đổi P00–P10.

## Hai quyết định riêng

- 3A yêu cầu đồng thời micro-F1 cặp ≥ 0,75, macro-F1 khía cạnh ≥ 0,78, macro-F1 cảm xúc trên khía cạnh thật ≥ 0,65, F1 cặp tiêu cực ≥ 0,60, trung lập ≥ 0,50, nhóm thấp nhất ≥ 0,68.
- 3B yêu cầu hơn đối chứng từ vựng mạnh ít nhất 0,03 micro-F1 cặp và cận dưới khoảng bootstrap ghép cặp 95% > 0. Đối chiếu cả đối chứng hai nhánh P10 lẫn biến thể có ngữ cảnh, so với đối chứng đạt F1 cao hơn. Không thay mô hình chính sau khi xem điểm.
- GO khi đạt điều kiện tương ứng. Khi thiếu độ phủ, chưa phân biệt được hay còn lỗi có thể khắc phục, giữ INCONCLUSIVE, ghi rõ tiêu chí trượt. NO_GO nếu có bằng chứng bác bỏ khả năng triển khai trong điều kiện đã xác định. Điểm phát triển trên lô đã xem ở P10 không thay cho test độc lập. Không đổi trạng thái Gate 2.

## Quy trình và đối chứng

1. P11 kiểm tra phiên và dự đoán ngoài mẫu P10. Tách lỗi không tìm thấy khía cạnh, sai cực tính, dự đoán thừa, đánh giá theo dạng câu. Soát span, mâu thuẫn tiềm năng và nhãn thưa, lưu danh sách nghi vấn riêng trên máy. Dấu hiệu không đồng nghĩa sai nhãn.
2. P12 giữ E01 từ vựng hai nhánh và E02 word6Joint cố định của P10. Thử ngưỡng riêng từng cực tính, trọng số theo tần suất hiệu dụng, focal loss, lấy mẫu cân bằng, huấn luyện thêm với ví dụ âm khó, cửa sổ ngữ cảnh và gộp cụm dự đoán. Không dùng đoạn thật của phần đánh giá làm đầu vào.
3. P13 so sánh E03 checkpoint gốc nếu truy cập được, E04 kết hợp tầng 6 và 9, E05 gộp cụm, E06 chú ý theo khía cạnh, E07 học chung có đối chứng tắt nhiệm vụ phụ, E08 LoRA và bản đóng băng cùng đầu ra. Soát phủ định, diễn đạt ngầm, cùng nghĩa khác từ ở mức chỉ báo từ vựng mới, câu nhiều cực tính. Ghi nguyên tổn thất, thời gian và giới hạn.
4. Dùng lại ba fold ngoài theo sản phẩm của P10 và ba fold con trong từng train. Cố định seed 42. Mỗi ứng viên lấy ngưỡng trong train, so sánh ngưỡng chung với ngưỡng từng cực tính (tối đa F1 lớp trên dự đoán chéo bên trong). Chọn quy trình chính trong nhóm có PhoBERT và đối chứng tăng cường trong nhóm từ vựng bằng cùng điểm 50% micro-F1 cặp, 25% macro-F1 ba F1 cặp theo cực tính, 25% macro-F1 cảm xúc có điều kiện. Cho phép trung bình điểm của các nhánh cùng thang đo. Mỗi fold ngoài chỉ nhận cấu hình chọn từ train. So sánh cấu hình riêng là thăm dò. Bootstrap 2.000 lượt lấy lại nhóm sản phẩm, seed 42 trên dự đoán ngoài mẫu. Không chọn ngưỡng hay tập con theo điểm ngoài.
5. Đầu ra gồm kết quả từng thử nghiệm, dự đoán cục bộ, kiểm thử, đánh giá 3A và 3B, hành động tiếp theo. Không tự động thay checkpoint P10 hay bước sang P14.

## Sau Gate 3, chỉ là dự kiến

P14 mở rộng có chọn lọc theo loại lỗi nếu được duyệt → P15 kiểm chứng kiến trúc đa nhiệm → P16 tối ưu máy và thử nhiều seed → Gate 4 nhắm F1 cặp ≥ 0,80 → P17 test mù trên sản phẩm mới và đánh giá sai số tổng hợp → Gate cuối → P18 cân nhắc tích hợp khi đạt chất lượng và quyền sử dụng. Đích đề xuất cuối là F1 cặp 0,82, macro khía cạnh 0,85, cảm xúc 0,80, tiêu cực 0,75, trung lập 0,65 và mỗi ngành 0,78. Đo thêm chất lượng bằng chứng và cơ chế từ chối dự đoán.
