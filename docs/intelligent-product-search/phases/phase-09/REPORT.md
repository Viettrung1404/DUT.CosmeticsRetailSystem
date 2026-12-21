# Phase 09 · Nghiệm thu Search

**Đạt diễn tập kỹ thuật cục bộ. Chưa nghiệm thu triển khai online.** Ngày 20/12/2026, phạm vi được xác nhận là Search trong backend GlowUp. Không yêu cầu phát hành web hoặc app. Chưa chuyển lưu lượng người dùng, chưa đổi cấu hình máy chủ hoặc ghi dữ liệu Neon/Aiven. Chế độ mặc định là legacy, 0%.

## Diễn tập theo giai đoạn

[700 lượt HTTP tổng hợp](drill.json) trên 350 sản phẩm, 100 truy vấn development lặp lại theo từng bước. Dùng controller và catalog trong backend, PGlite, BM25 cục bộ, BGE-M3 và reranker chạy tại máy. Độ trễ từ middleware đến khi gửi xong phản hồi, tính bằng mili giây. Các lượt có dùng chung cache trong tiến trình, số liệu không đại diện cho triển khai online, lưu lượng thật hay khởi động lạnh.

| Bước | Đã kiểm tra | P50 | P95 | P99 |
|---|---|---:|---:|---:|
| 9A | B0 cho 100 lượt | 6,70 | 8,82 | 11,16 |
| 9B | 5 lượt thuộc shadow, cả 5 bị chặn do ngân sách chưa xác minh, B0 giữ nguyên | 6,32 | 7,16 | 7,56 |
| 9C | 100 lượt khách ngoài danh sách đều nhận B0 | 6,15 | 7,12 | 7,84 |
| 9D | 10 lượt đi vào thuật toán mới | 6,28 | 679,62 | 725,33 |
| 9E | 50 lượt đi vào thuật toán mới | 7,17 | 683,23 | 707,79 |
| 9F | 100 lượt đi vào thuật toán mới | 610,61 | 706,67 | 712,31 |
| Quay lui | 100/100 khớp B0 về thứ tự ID, giá và tổng số sản phẩm | 6,34 | 7,66 | 8,57 |

Không có HTTP 429 hoặc 5xx trong lượt diễn tập. 9F có 17/100 câu rỗng trên tập development, chưa phân loại toàn bộ là đúng hay sai. Có 90 lượt truy xuất và 69 lượt rerank. P95 lần lượt là 0,34 ms cho lexical, 79,37 ms cho dense, 0,09 ms cho fusion và 619,81 ms cho rerank. Không gọi Cloudflare trong diễn tập. Bộ đếm cache của SearchAI không đo cache mô hình local.

[Thử riêng shadow và internal](roles.json) với 4 sản phẩm giả lập và điểm AI giả lập. Có 497/10.000 định danh thuộc nhóm shadow 5%. Gửi 100 câu vào nhóm được chọn khi giả lập còn ngân sách, đối chiếu đầy đủ kết quả trả về với B0. Gửi thêm 100 câu cho định danh nội bộ được phép. Không ghi lịch sử hoặc sự kiện từ luồng shadow.

## Điều kiện phát hành

| Hạng mục | Kết luận |
|---|---|
| Chi phí | Đã xác nhận Workers Free, không mua dịch vụ. [Biên bản chi phí và reranker](RERANKER.md). Neon và Aiven yêu cầu đăng nhập, chưa có bằng chứng gói Free hiện hành |
| Vận hành | Code chạy trong backend, không cần deploy search-service hoặc ai-service. Chưa có bằng chứng Search chạy online độc lập máy cá nhân |
| Chịu lỗi | Test 429, timeout, cache, ngân sách, mất lexical, mất dense, SQL, dữ liệu thiếu và bảo vệ giá. Mô phỏng lỗi, không làm gián đoạn nhà cung cấp |
| Quay lui | Đạt kiểm tra cờ và bộ ngắt trên tiến trình thử nghiệm. Không xóa dữ liệu |
| Thương mại | Hồi quy giỏ hàng, giá, lịch sử, guest checkout và Recommendations. Chưa giao dịch trên production |
| Theo dõi | Có số liệu tổng hợp. Chưa quan sát 24 giờ ở từng mức. Không tự động tăng rollout |
| Reranker | Có kết nối thật, chưa đạt kiểm chứng thứ tự. Giữ tắt |

## Tái lập

Từ thư mục gốc, chạy các lệnh sau khi có snapshot và trọng số local của Phase 08. Chỉ chạy trên dữ liệu thử nghiệm. Không truyền thông tin xác thực.

```powershell
npm --prefix search-research test
node search-research/tests/catalog.cjs --phase9
node search-research/demo.cjs --drill
node search-research/verify-held.cjs
```

Kiểm tra dữ liệu Phase 07 vẫn ghi nhận lỗi tên chính xác trên bản gốc. [Kết quả sửa ở Phase 08](../phase-08/REPORT.md) là kiểm thử hồi quy. Xem [quy trình vận hành](../../ROLLBACK.md) trước khi mở bất kỳ lưu lượng nào.
