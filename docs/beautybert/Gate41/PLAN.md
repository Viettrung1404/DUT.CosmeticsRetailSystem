# Gate 4.1 · Phân tích theo đoạn khi dùng nhãn AI

Tiếp theo [Gate 4](../Gate4/REPORT.md). Chủ dự án yêu cầu AI tự gán nhãn. Không yêu cầu thêm thao tác người dùng. Chỉ dùng [nguồn Lazada từ trucmtnguyen](../data-audit/README.md) đã kiểm kê trên máy, không gửi sang dịch vụ gán nhãn khác. Không thay nhãn người. Không học từ 30 câu P16, không đọc nội dung 334 câu P17. Không thay checkpoint đang dùng.

## Chia trước khi gán nhãn

- 299 câu có nhãn người để so sánh chéo theo sản phẩm, hai cách chia 42 và 137. 60 câu Gate 3R chỉ dùng phía học. Đối chứng gồm Stacking Gate 3T, từ vựng mạnh và đa nhiệm chỉ dùng nhãn người Gate 4. Giữ nguyên tất cả đầu ra cũ.
- Lấy thêm ứng viên ở chính 35 dòng sản phẩm chỉ dùng cho học, loại các câu đã dùng và nhãn yếu cũ. Ưu tiên tín hiệu từ ngữ mô tả, khen chê, tương phản, màu son và phản ứng. Đợt đầu 40 câu mỗi ngành. AI đọc và gắn từng đoạn theo [sổ tay](../annotation/GUIDE.md) và [bổ sung](../Gate3S/GUIDE.md) trước khi nhìn điểm dự đoán. Lưu nguồn, vị trí Unicode và trường hợp khó riêng.
- Lô chẩn đoán tối đa 60 câu theo dấu hiệu văn bản của các sản phẩm chưa học hoặc chấm. Cân bằng theo nhóm trong giới hạn nguồn. Gán nhãn trước khi xem dự đoán, chỉ dùng để phân tích lỗi, không huấn luyện hoặc cộng vào điểm đại diện.
- Tách một lô mới 60 câu từ các sản phẩm khác hai lô trên, mỗi ngành 20. Lấy ngẫu nhiên theo sản phẩm, seed 410, không dùng dấu hiệu cảm xúc để chọn. Giữ kín đến khi khóa cấu hình lẫn dự đoán. Gán nhãn thủ công bởi cùng AI, không hiển thị dự đoán. Lô có thể thiếu lớp và dòng son. Không xem nhãn AI tương đương một người kiểm chứng độc lập. ID sản phẩm theo listing, không bảo đảm phân biệt công thức.
- Kiểm tra chéo ID, sản phẩm, nội dung gần trùng, liên hệ cá nhân, mã nguồn dữ liệu, thứ tự và băm. Không công khai văn bản, bản gán nhãn hay mô hình.

## Thực nghiệm

Đánh giá đóng góp của nhãn AI, điểm theo từng đoạn, dự đoán đa nhãn và cân bằng lớp. Dùng đặc trưng PhoBERT đóng băng và cửa sổ từ vựng. Kiểm chứng trên cùng các phần ngoài. Mỗi bộ xác nhận chỉ học từ dự đoán chéo bên trong phần học. Không cấp đoạn tham chiếu khi suy luận. Có thể bổ sung thí nghiệm nếu chưa đạt, ghi riêng lý do và khóa mỗi thay đổi trước khi chấm. Không chọn ngưỡng bằng nhãn lô đại diện. Không lặp lại chọn tập kiểm tra đến khi điểm tốt.

Giữ mốc [Gate 4](../Gate4/PLAN.md) trên cả hai cách chia và lô mới. F1 cặp 80%, macro khía cạnh 78%, cảm xúc có điều kiện 65%, tiêu cực 60%, trung lập 50%, ngành thấp nhất 68%. Báo khoảng bootstrap ghép cặp theo sản phẩm, số cặp từng lớp, đối chứng và chi phí. Nếu không đạt hoặc thiếu bằng chứng thì INCONCLUSIVE. Ưu tiên cải thiện có thể lặp lại. Không được đổi chuẩn, sửa đáp án theo lỗi hoặc công bố điểm AI như kết quả test độc lập cuối.
