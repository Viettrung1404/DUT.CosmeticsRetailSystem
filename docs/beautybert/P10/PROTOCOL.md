# P10 · Chẩn đoán và cải tiến trên lô đã khóa
Phần tiếp theo do chủ dự án yêu cầu sau P09. Chỉ nghiên cứu phi thương mại cục bộ trên đúng 299 mẫu. Không sửa P09, không mở lại phiên kiểm duyệt. Đây là phát triển trên tập đã xem kết quả, chưa có test độc lập.

1. Xác minh dấu vân tay phiên và checkpoint. Dùng ba fold sản phẩm, thứ tự train và metric P09. Kiểm tra lại B2/B3/B4 và đếm TP, FP, FN. Tách ghép sai ngành, dự đoán thừa trên câu không có nhãn, nhãn hiếm, token lạ và cắt câu.
2. Giữ hạt giống 42 và siêu tham số LoRA, thay riêng trọng số dương bằng căn bậc hai hoặc 1. Đo cả ngưỡng 0,5. Thử bỏ nhãn ngoài ngành theo taxonomy đã có. Không chọn ngưỡng dựa vào điểm fold ngoài.
3. Đối chứng PhoBERT đóng băng theo tầng và đơn vị học. Thay vì chỉ nén toàn câu, tận dụng bằng chứng có offset để dạy phân loại từ, rồi gộp điểm cao nhất từng cặp. Chỉ dùng nhãn và span của tập train. Dùng cả đối chứng từ vựng, thử phối hợp, thử bộ lọc theo ngành với các nhánh so sánh.
4. Chỉ số chính micro-F1 cặp trên cùng 299 câu. Đo precision, recall, macro-F1, từng ngành, cực tính và CI ghép cặp lấy mẫu lại 2.000 lần theo dòng sản phẩm. Các lựa chọn tự động dùng dự đoán ngoài mẫu của 3 fold con trong train. Đánh giá cấu hình được chọn bằng fold ngoài. Dùng tất cả nhãn khi fit ứng viên cục bộ cuối, không báo điểm train như điểm đánh giá.
5. Không dùng text gợi ý, số sao, mã sản phẩm, ID dòng, thẻ do người duyệt hay độ dài bằng chứng làm đầu vào khi suy luận. Không thêm mẫu, không phát hành nhãn hoặc mô hình. Lưu riêng hiện vật, kết quả, quyết định và cách tái lập.
