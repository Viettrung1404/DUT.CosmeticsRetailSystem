# P06 · Kết thúc phiên kiểm tra lặp

Người duyệt hoàn thành 300 câu chính và yêu cầu ngừng phần lặp. Đã bảo toàn toàn bộ 309 lượt, bản nháp và 62 phút 05 giây hoạt động. [Dấu vân tay phiên đã đóng](../evidence/p06-close.json) chỉ cho phép phân tích thăm dò chính lô này. Tệp gốc và bản dự phòng nằm trong thư mục data riêng trên máy.

## Có thể kết luận gì?

- 235 câu có nhận xét sản phẩm, 23 câu dịch vụ và 41 câu thiếu thông tin tạo thành 299 mẫu hợp lệ. Hai nhóm cuối có tập khía cạnh rỗng. Loại một câu khó. Không dùng bản nháp hoặc lượt kiểm tra lặp làm mẫu huấn luyện, đánh giá hay làm nhãn thay thế.
- 644 đoạn bằng chứng quy về 520 cặp khía cạnh và cảm xúc phân biệt trong từng câu. Có 420 cặp tích cực, 60 tiêu cực và 40 trung lập. Vì vậy cần xem cả kết quả theo lớp bên cạnh micro-F1.
- Đã kiểm tra mù 9 câu (3,01% của 299). Có 7/9 câu trùng toàn bộ tập cặp. Hai lần đánh dấu có tổng cộng 30 lượt khía cạnh, trong đó 13 khía cạnh trùng nhau theo câu. F1 khía cạnh tự gán lại bằng 26/30 = 0,867. Cực tính trùng ở 13/13 khía cạnh chung. Đây là độ lặp lại của một người trên mẫu nhỏ, không phải độ chính xác của mô hình.
- [Gate 2](../evidence/gate2-4acd0f0c6bba.json) giữ nguyên kết quả chưa đạt. Mốc tối thiểu là 30 câu lặp theo ngưỡng 10% ban đầu, còn kế hoạch lấy 37 câu. Đã bỏ qua 28 lượt chưa hoàn thành. Không nội suy hay tính chúng là đồng thuận.
- [Thay đổi sau phiên đầu](P06-session1.md) đưa gợi ý Codex vào 284 câu. Có 266 câu giữ nguyên đề xuất, 18 câu chỉnh sửa. Nguy cơ thiên kiến xác nhận và tập nhãn thiên về tích cực giới hạn diễn giải. Không có người duyệt thứ hai. Khi bảo vệ, gọi đây là đánh giá chéo thăm dò trên dữ liệu có hỗ trợ gán nhãn.

## Chia tập

Mỗi phần kiểm tra có 20 dòng sản phẩm không xuất hiện trong huấn luyện của chính phần đó. Ba phần có lần lượt 100, 99 và 100 câu. Tổng 60 dòng sản phẩm. Chỉ dùng số liệu này để lựa chọn bước nghiên cứu tiếp theo, không tuyên bố mô hình đạt chuẩn triển khai.
