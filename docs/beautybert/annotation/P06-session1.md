# P06 · Hiệu chỉnh sau phiên đầu

Đã dùng 900 giây, còn 75 phút. Trong 16 lượt có 7 trải nghiệm, 4 dịch vụ, 4 thiếu thông tin và 1 khó. Gate 2 tính 15 mẫu hợp lệ, trong đó 8 mẫu không có khía cạnh. Trung vị câu ngắn 35,469 giây vượt mục tiêu 20 giây. Tỷ lệ khó 6,25%. Người duyệt đã dành 603 giây cho 7 câu có nhãn. 29,468 giây đang thuộc bản nháp câu 17 và vẫn nằm trong ngân sách phiên đầu.

Bộ luật cũ chỉ sinh 5 đoạn khớp nguyên vẹn trong 25 đoạn đã lưu. Nó chỉ tìm lần đầu mỗi mẫu từ khóa, không bao quát các cách diễn đạt khác, không chọn sẵn loại câu. Đây là độ phủ quan sát trên một lượt duyệt có hỗ trợ, chưa phải điểm F1 độc lập.

## Thay đổi trước phiên 2

- Codex gợi ý theo ngữ cảnh cho 284 câu còn lại. Có 601 đoạn trên 225 câu trải nghiệm, 19 câu dịch vụ và 40 câu thiếu thông tin. Quy tắc cũ chỉ gợi ý 31 đoạn trên cùng 284 câu. Số lượng không phản ánh độ chính xác. Các cụm lặp nguyên văn mang cùng ý được gợi ý một lần. Khi có thông tin cá nhân hoặc nhận xét rác, dùng S để bỏ qua.
- Tệp riêng beautybert-research/data/prelabels-v1.json gắn với hash của pilot và ID từng mẫu. SHA-256 của tệp gợi ý là 49b89d6f6c2d0cbfe296d59f752abfc61f1206d4cfdf847035ddbb85e92866ef. Không đưa dữ liệu dẫn xuất lên Git. Nếu thiếu tệp, máy khác chỉ có bộ luật dự phòng. Không thay lô khi đang gán nhãn.
- Vị trí tính theo code point. Tô xanh cho khen, đỏ cho chê, xám cho trung lập. Bản nháp cũ có ưu tiên khi trùng đoạn. Thẻ đã xóa không tự thêm lại. Bấm A sau khi kiểm tra. Không tự chấp nhận nhãn. Bản ghi phân biệt codex-assisted-v1, rules, manual và blind. Lượt kiểm tra mù không đọc gợi ý.
- Một người duyệt có thể bị ảnh hưởng bởi gợi ý. Các nhãn có hỗ trợ không phải tập test độc lập. Không dùng chúng làm kết quả dự đoán của BeautyBERT. Đối chứng B1 và tiêu chí Gate 2 giữ nguyên. Khi bảo vệ, phân biệt kết quả hai cách hỗ trợ và số câu thực sự có khía cạnh.

## Đo lại

Chọn Sang phiên 2 rồi Bắt đầu phiên. Studio dừng sau 10 câu để xem tỷ lệ phải sửa và tốc độ. Chỉ có 4 câu dài tối đa 120 ký tự trong 10 câu này trước khi loại khó và bỏ qua. Ghi nhận như phép kiểm tra nhanh. Nếu vẫn chậm, xem lại thao tác trước khi dùng thêm giờ. Giữ nguyên 6 phiên và giới hạn 90 phút, dành phiên 6 cho kiểm tra mù.

Chrome QA chạy trên bản sao riêng. Đã kiểm tra giữ đoạn cũ câu 17, bổ sung 3 thẻ, chọn dịch vụ câu 18 và tự dừng sau 10 lượt. Tệp phiên thật giữ nguyên 16 lượt, bản nháp, revision 139 và 900 giây tại thời điểm kiểm tra. Đã chạy 12 kiểm thử tự động. Không chấm thử tốc độ của con người bằng thao tác tự động.
