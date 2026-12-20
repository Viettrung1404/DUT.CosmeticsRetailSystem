# M08 · Tổng hợp kết quả pilot và bàn giao đánh giá

**Hồ sơ M08 `COMPLETE`. Benchmark xác nhận `NOT_APPLICABLE`.** M07 đã chốt nhánh G/demo/báo cáo với quyết định `INCONCLUSIVE` và ngân sách bổ sung bằng 0. Manifest M07 chỉ ghim hiện vật development. Run matrix xác nhận chưa freeze, không lập lịch ô đánh giá nào và không có phiên gửi request. M08 tái sử dụng checkpoint M06 và trace M05 để xuất kết quả máy đọc được. [Protocol M07](08_evaluation_protocol.md) · [Ma trận M07](m07-run-matrix.json) · [Kết quả M08](evidence/m08-evaluation-results.json)

## Dữ liệu đã hoàn tất và phạm vi kết luận

| Thước đo | Pilot đã lưu | Đánh giá xác nhận M08 |
|---|---|---|
| Family và ô | 6 family, 12 biến thể ghép cặp, 24 ô G/S. Thêm 6 ô F cho các biến thể thay đổi. | 0 family được lập lịch, 0 ô thực thi. |
| Coverage | 12/12 cặp development và 6/6 ô F theo phạm vi tổng hợp. | N/A. Ma trận xác nhận rỗng. |
| Chênh lệch strict success S−G | **0 điểm phần trăm**. Cả 12 cặp đều đạt. Tính chênh lệch S−G theo biến thể, lấy trung bình trong mỗi family rồi cho sáu family trọng số bằng nhau. | N/A. |
| CI 95% | N/A. Replay mock trên fixture development đã chạm trần 12/12 và đang được báo mô tả. | N/A. Không có mẫu đánh giá xác nhận để bootstrap theo family. |
| Ô thiếu và lịch sử attempt | Đủ cặp trong phạm vi pilot được lưu. Hai plan lỗi và tám snapshot controls giữ làm chẩn đoán riêng, ngoài bảng tổng hợp này. | Không có ô được cấp để chạy hay resume. Không có attempt mới hoặc request ở trạng thái chưa rõ. |

Hai thế giới ổn định/thay đổi của mỗi family vẫn thuộc cùng nhóm. `experiment_version/family/variant/arm/replicate` lấy từ ô archive và `plan_id` là SHA-256 của kế hoạch đầu vào đã chuẩn hóa. Mỗi hàng truy ngược về ID ô trong trace M05. Bảng JSON ghim SHA-256 của manifest M07, checkpoint M06, trace M05, run matrix và mã tổng hợp. [Trace gốc](evidence/m05-replay-traces.json) · [Checkpoint M06](evidence/m06-six-family-pilot.json)

## Chi phí lưu từ pilot

| Nhánh | Ô | Strict success | Tool logic | Adapter attempts | HTTP vật lý | Lượt mock model | Input/output dự trù | Input/output mock báo | Retry |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| G | 12 | 12 | 95 | 111 | 0 | 14 | 74.856 / 7.000 | 18.261 / 647 | 0 |
| S | 12 | 12 | 95 | 111 | 0 | 14 | 74.856 / 7.000 | 18.261 / 647 | 0 |
| F, chỉ biến thể thay đổi | 6 | 6 | 82 | 94 | 0 | 7 | 37.194 / 3.500 | 9.072 / 325 | 0 |

Trên đúng sáu biến thể thay đổi, F dùng thêm **28 logical calls và 30 adapter attempts** so với G, đạt cùng số strict success. G và S hòa ở từng cặp về lượt gọi. S có thêm khoảng **0,121 ms trung vị/phiên** để kiểm support trong môi trường fixture. Các đơn vị input dự trù thuộc bộ đếm admission, và usage được mock báo không phải token của một lần gọi model thật. [Bộ đếm và runtime M05](evidence/m05-checks.json)

## Độ tin cậy, resume và bàn giao

Bằng chứng giữ nhãn **development, mock và fixture**, có kiểm tự động và rà code bằng agent ở M03. Có **0 phiếu người thật** và chưa phân xử. Các ô timeout, lỗi agent và retry nếu xuất hiện trong một đợt chính thức phải giữ theo mẫu số và chính sách đã khóa của đợt đó. M08 không áp một quy tắc lỗi mới vào trace cũ. Kiểm tra hiện vật không phát hiện lỗi cần amendment. [Trạng thái review M07](08_evaluation_protocol.md)

Chạy `scripts.multi_business.closeout_m08` theo RUNBOOK để kiểm lại provenance. Khi bảng M08 đã tồn tại, lệnh đọc lại và kiểm nội dung; nếu sai lệch, lệnh dừng và giữ nguyên bản đã lưu. Muốn chạy đánh giá chính thức sau này cần đợt được cấp nguồn lực, quyết định GO, freeze code/model/scorer/data/matrix, review người thật và ledger theo từng ô. Việc mở đợt mới có ID riêng và không đi qua lệnh tổng hợp archive này. [Lệnh resume](RUNBOOK.md)

**M09** tiếp nhận năm ca demo G đã ghim ở M07. **M10** sử dụng bảng 30 hàng pilot và báo cáo này để trình bày kết quả mô tả, giới hạn model mock và điều kiện còn thiếu cho đánh giá xác nhận. M08 phát sinh **0 lượt agent, 0 provider call, 0 backend HTTP và 0 đồng**. [Ma trận demo](m07-run-matrix.json)

