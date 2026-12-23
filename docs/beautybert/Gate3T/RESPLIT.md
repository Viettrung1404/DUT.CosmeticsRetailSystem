# Kiểm tra độ nhạy với cách chia sản phẩm

Thực hiện sau các thử nghiệm trên seed 42. Không lấy thêm dữ liệu. Dùng thêm một lượt chia StratifiedGroupKFold với random_state 137 thay cho 42 ở cả hai tầng. Đặt trước một lượt để xem mức thay đổi khi các dòng sản phẩm vào phần học và phần chấm khác nhau. Giữ nguyên seed học 42, cách tạo đặc trưng, ngưỡng và lô 60. Dựng lại từng mô hình cơ sở từ đầu cho từng phần. Kiểm tra trên seed 42 từ các điểm đã lưu để phát hiện khác biệt cài đặt.

So sánh context, hai bộ xác nhận chung, điều kiện bằng chứng riêng của đối chứng từ vựng, phương án ba tín hiệu và bộ chuyên biệt trung lập. Không tối ưu theo kết quả. Nếu chỉ đạt 3A ở một cách chia thì báo chưa ổn định. Giữ riêng kết luận chính, không gộp số lượng mẫu hoặc xem đây là bộ kiểm tra độc lập.
