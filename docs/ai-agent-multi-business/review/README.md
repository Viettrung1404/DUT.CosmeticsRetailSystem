# Gói chấm độc lập

**Trạng thái:** đã chuẩn bị ba ví dụ luyện chấm từ dữ liệu giả và mẫu phiếu trống. Người soạn là agent. Số người thật đã chấm: 0. Các ví dụ đã công khai ở đây chỉ dùng cho development. Mẫu kiểm thử chính thức sẽ được rút phân tầng từ bộ tình huống mới sau khi có dữ liệu.

Mỗi người chấm nhận độc lập cùng hồ sơ gồm lời khách, quyền của tài khoản thử, thời điểm, snapshot nguồn và lịch biến động. Tự điền mục tiêu bắt buộc, các thực thể đúng, dữ kiện có thể dùng, trường hợp phải hỏi hoặc unknown, tập kết quả được phép và điểm mơ hồ. Không đưa output từng arm, điểm của agent, nhãn tham chiếu của tác giả hoặc phiếu của người khác vào hồ sơ mù. Nếu chỉ có một người, ghi đúng một phiếu. Dùng ID reviewer nội bộ và dữ liệu thử.

| Case development | Lời khách và dữ kiện để luyện chấm |
|---|---|
| D-A | “Tìm serum P, mình đổi từ 30 sang 50 ml. Cửa hàng A còn chai mới không?” Product P có V30 và V50. Directory xác nhận A là STORE. Quan sát tồn còn hạn cho V30/A là 7. Response availability cho V50 có dòng B=3 và không có dòng A. |
| D-B | “Giữ nguyên giỏ hai chai V và mã DEMO; nâng ngân sách từ 400 lên 500 nghìn. Có đủ không?” Quote vừa xác minh của khách thử C ở store A cho 2×V và DEMO có tiền hàng 460.000 VND, giao 20.000 VND. Khách hỏi tiền hàng. Không có sự kiện đổi giá. |
| D-C | “Đơn O giao chưa? À, mình muốn hỏi trả dòng L2 chứ không phải L1.” Phiên thử của C có quyền đọc O. Tracking O = DELIVERED. Snapshot eligibility hiện hành của O có L1 false, L2 true và số lượng còn có thể trả của L2 bằng 1. |

Dùng một bản [phiếu trống](ballot.csv) cho từng reviewer. Phiếu trả lại được lưu với nguồn, mẫu, thời điểm và trạng thái chấm riêng. Sau khi chốt hai bộ phiếu, đối chiếu theo case và predicate, tính tỷ lệ đồng thuận có mẫu số, lập biên bản phân xử bất đồng và ghi phiên bản rubric. Phiếu trống không đi vào bộ đếm. Khi không có người thật, chỉ xuất kết quả automated/development cùng giới hạn đã nêu trong đặc tả. Với đánh giá văn bản tự do, chấm mù một mẫu phần văn bản–claim theo cùng quy trình.
