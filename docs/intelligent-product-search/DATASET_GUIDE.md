# Dữ liệu và chấm điểm

[Phase 01 đạt kiểm tra OpenSearch](phases/phase-01/REPORT.md). [Phase 02 đạt nghiệm thu dữ liệu development với hai bộ nhãn có AI hỗ trợ](phases/phase-02/REPORT.md).

Bộ câu hỏi cố định ở search-research/datasets/queries.json gồm 250 câu từ tên sản phẩm, thương hiệu và mẫu câu tự soạn. Tập dev có 100 câu, held có 150 câu. Không dùng tập held để điều chỉnh từ điển. Tách theo family nhằm hạn chế lặp lại cùng cách diễn đạt. Cần rà soát trùng ý nghĩa giữa các nhóm trước khi nghiên cứu chính thức.

Mở search-research/review.html offline và chọn pool.json của run cần đánh giá. Mỗi cặp hiển thị câu hỏi, nội dung catalog và giá khách tại snapshot khi có. Không hiển thị phương pháp hoặc thứ hạng. Nhập mã người chấm, chọn điểm, đánh dấu vi phạm khi có bằng chứng, ghi rồi xuất JSON trước khi đóng. Có thể tải lại draft.json để chấm tiếp. Không dùng mã người khác hoặc tự xác nhận thay họ.

| Điểm | Ý nghĩa |
|---|---|
| 3 | Đáp ứng đầy đủ |
| 2 | Đáp ứng phần lớn nhu cầu |
| 1 | Chỉ liên quan một phần hoặc thiếu căn cứ cho điều kiện quan trọng |
| 0 | Không phù hợp hoặc vi phạm điều kiện bắt buộc |

Riêng Phase 02 dev, một người duyệt cả hai bộ có AI hỗ trợ. B phải bao phủ đúng mẫu mỗi 5 cặp lấy 1. Ghi đồng thuận trước phân xử, kiểm tra tất cả bất đồng và mọi nhãn phù hợp thiếu căn cứ bắt buộc. Lưu nhãn phân xử riêng và chạy lại trên thứ hạng cố định. Điểm mô hình không quyết định nghiệm thu.

Lần held-out Top 5 Phase 07 dùng chế độ held-ai theo yêu cầu chủ dự án. AI xây dựng quy tắc theo nhóm, chấm tự động và ghi lý do từng cặp. Không có người chấm hay người duyệt. Xem [kết quả](phases/phase-07/REPORT.md). Với chế độ formal truyền thống, người thứ hai chấm độc lập second-review.json. Đặt kết quả hoàn tất vào labels.json và second-labels.json trong thư mục run. Báo cáo tỷ lệ đồng ý, lưu bất đồng và căn cứ phân xử riêng. Nhãn do AI hỗ trợ cần có thông tin hỗ trợ và người xác nhận thực tế. Không thể suy ra kết quả không có sản phẩm phù hợp chỉ vì các phương pháp không trả hit.

Các trường toneUp=false và fragranceFree=true cần chứng cứ thuộc tính rõ ràng theo [quy tắc trích xuất v3](ATTRIBUTES.md). Không suy diễn từ việc thiếu thông tin. Không ghi đè sản phẩm chỉ để làm đẹp chỉ số. Khi thêm phương pháp phải tạo pool mới từ toàn bộ phương pháp đủ dữ liệu.