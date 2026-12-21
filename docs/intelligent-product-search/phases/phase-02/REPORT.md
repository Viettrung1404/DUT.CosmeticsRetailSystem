# Phase 02 · Dữ liệu và nhãn

**PASS cho tập phát triển budget-dev-v1.** Theo điều chỉnh của chủ dự án, một người duyệt cả hai bộ nhãn có AI hỗ trợ. Người dùng xác nhận đã duyệt A và B, sau đó giao AI xử lý các ngoại lệ. Các quyết định mới do AI thực hiện. Chưa có đánh giá độc lập giữa hai người. Tiêu chí này chỉ áp dụng cho Phase 02.

## Nghiệm thu

| Điều kiện | Kết quả |
|---|---|
| Dựng lại hồ sơ, tách tập và pool | 350 hồ sơ, 100 câu dev, 150 câu giữ lại, 1.487 cặp khớp |
| Đúng nguồn, đủ nhãn, điểm 0–3, vi phạm phải có điểm 0 | A đủ 1.487 cặp, B đủ 298 cặp lấy mỗi 5 cặp một lần. Khớp SHA-256, câu, sản phẩm, văn bản và giá |
| Xử lý mọi bất đồng và kiểm tra mọi nhãn phù hợp thiếu căn cứ bắt buộc | 37/37 và 22/22. Một cặp trùng ở negative-5. Có 58 quyết định, 43 thay đổi so với A |
| Kiểm tra lại nhãn và tái lập kết quả | Không còn cặp điểm ≥ 2 sai danh mục, giá hay thiếu thuộc tính bắt buộc theo bộ phân tích hiện tại. Replay đủ B0 và M0–M6 |

Đồng thuận ban đầu của hai bộ AI là 261/298 (87,58%) khi xét cả điểm và vi phạm. Đây là mô tả trước phân xử. Không dùng tỷ lệ sau phân xử hay điểm mô hình làm ngưỡng đạt. Xem [đối chiếu gốc](ai-review.json), [đề xuất ban đầu](ai-disagreements.json), [22 cặp cần kiểm tra](evidence-check.json) và [quyết định cuối kèm lý do và mã băm](adjudication.json).

## Cách phân xử

- Dùng tên, danh mục, mô tả, thành phần và giá tại thời điểm chụp. Ví dụ, mô tả Malissa Kiss ghi vitamin A, C, E và Jomi ghi có thể thay thế giấy thấm dầu. Hai cặp lệch 0 và 3 được chốt 3 theo công dụng hoặc thành phần được nêu trực tiếp.
- Đối chiếu 10 sản phẩm của 22 cặp với nguồn catalog. 12 cặp thiếu căn cứ không hương liệu, 9 thiếu căn cứ không nâng tông, 1 thiếu cả hai. Cả 22 nhận điểm 1 và cờ vi phạm false. Cờ này chỉ biểu thị chưa xác định vi phạm. Không suy từ tên mùi hương hoặc thông số textureEffect sinh theo mẫu. Mô tả hiệu chỉnh tông màu của THE FACE SHOP cũng chưa xác nhận không nâng tông.
- Giữ nguyên dữ liệu sản phẩm. Các trường chưa biết vẫn cần bằng chứng bổ sung. Cùng một người duyệt và việc dùng chung quy tắc trích xuất với hệ thống tìm kiếm có thể gây thiên lệch.

## Điểm NDCG@10 trên thứ hạng cố định

| Phương pháp | A trên 76 câu | A trên 66 câu chung | Sau phân xử trên 66 câu chung |
|---|---:|---:|---:|
| B0 | 0.3704 | 0.4265 | 0.4263 |
| M0 | 0.1256 | 0.1446 | 0.1451 |
| M1 | 0.6480 | 0.6980 | 0.6964 |
| M2 | 0.5963 | 0.6281 | 0.6317 |
| M3 | 0.7440 | 0.7847 | 0.7882 |
| M4 | 0.7639 | 0.8068 | 0.8073 |
| M5 | 0.8046 | 0.9110 | 0.9192 |
| M6 | 0.8209 | 0.9274 | 0.9335 |

Chỉ tính NDCG, MRR và Recall khi pool có ít nhất một sản phẩm đạt 2 điểm. Sau phân xử, 10 câu mất đáp án đạt ngưỡng, nâng tổng số câu chưa có đáp án trong pool lên 34/100. Chưa thể kết luận cả catalog thiếu sản phẩm. Thay đổi điểm phản ánh cách chấm và mẫu câu được tính. Không có thay đổi thuật toán hay cuộc gọi model mới.

Xem [điểm A](ai-dev-metrics.json), [các câu thay đổi và đối chiếu cùng mẫu](shared-queries.json) và [kết quả cuối](adjudicated-metrics.json).

## Đối chiếu ngày 20/12/2026

- Khớp 350/350 hồ sơ với nguồn theo ID, danh mục, văn bản, thuộc tính, bằng chứng và hash. Kiểm tra giá dương trên bản chụp. Đây là kiểm tra nhất quán dữ liệu, chưa xác minh từng tuyên bố với nhà sản xuất.
- 250 câu duy nhất theo ID, gồm 100 câu phát triển thuộc 36 nhóm và 150 câu giữ lại thuộc 62 nhóm. Không trùng nhóm hoặc câu sau chuẩn hóa giữa hai tập. Không chạy truy xuất trên tập giữ lại. Kiểm tra tự động chưa loại được mọi câu gần nghĩa.
- Dựng lại danh sách chấm từ Top 10 của M0–M6, B0 và hai sản phẩm đối chứng mỗi câu. Khớp đủ 1.487 cặp, có 298 cặp chấm chéo. Không dùng danh sách baseline cũ.
- 340 sản phẩm chưa rõ nâng tone và 341 chưa rõ hương liệu. Để trống khi thiếu chứng cứ. Xem bảng thuộc tính (`search-research/runs/budget-dev-v1/attributes.csv`, chỉ có ở máy nghiên cứu), [thống kê](audit.json) và [quy tắc](../../ATTRIBUTES.md).

## Tái lập ngoại tuyến

Chạy `node search-research/adjudicate.cjs` từ gốc dự án với nguồn `.tmp/search-sources.json` và thư mục chạy cục bộ. Script xác minh hai bản sao trong `ai-review-v1`, dựng lại dữ liệu trong thư mục tạm và kiểm tra kết quả đã lưu từng byte. Tệp audit.json ghi trạng thái trước khi nhận nhãn. Trạng thái cuối ở adjudication.json.

Dùng nhãn cuối (`search-research/runs/budget-dev-v1/adjudicated-v1/labels.json`, chỉ có ở máy nghiên cứu) để phân tích dev. Thư mục runs và nguồn tạm nằm ngoài Git. Giữ hai bản gốc và lưu trữ cục bộ để chạy lại. Tập giữ lại và điều kiện đánh giá chính thức chưa thay đổi.
