# Kiểm thử Studio trên Chrome Codex
Máy cục bộ ngày 21/12/2026. Chỉ chạy thao tác ghi bằng chế độ --qa cổng 4197 với bốn câu giả. Các phiên có tệp khác nhau.

- Bôi đen emoji đầu câu ở hai đơn vị UTF-16. Bản nháp lưu [0,1) code point. Hai cụm tiếng Việt sau emoji và đoạn cuối khớp văn bản gốc khi xuất.
- Đổi nhãn đầu từ absorb sang scent để kiểm tra cờ mixed. Chuỗi A, Z, A, F, S cho số lượt lần lượt 1, 0, 1, 2, 3.
- Tạm dừng và tải lại. Còn 3 lượt, thứ tự product, hard, skip. Xuất qua POST nhận ba dòng JSONL, nhãn đã sửa, cờ mixed và các đoạn đúng cả emoji.
- Dùng lại tab cho cổng thật 4196, xác nhận đúng tiêu đề, 300 mẫu, QA tắt, active=false, sáu đồng hồ bằng 0. Không nhấn bắt đầu trên hồ sơ người dùng. Phiên thật chưa được nghiệm thu bởi người gán nhãn.
