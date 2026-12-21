# Cloudflare Workers AI và giao diện GlowUp · 20/12/2026

Lượt Top 5 ngày 20/12/2026 đã hoàn tất [kiểm thử Workers Free](phases/phase-06/REPORT.md) và [đánh giá held-ai](phases/phase-07/REPORT.md). Bộ 150 câu đã mở, chỉ dùng lại để kiểm tra hồi quy. Chế độ formal truyền thống được giữ riêng. Chưa cho phép phát hành.

Trạng thái thử nghiệm có kiểm soát. Giữ legacy trên production.

## Chi phí và phạm vi

Chrome Codex xác nhận Workers plans hiển thị Free, $0, Current plan. Usage trước thử nghiệm là 0/10k. Sau thử nghiệm, tổng hiển thị 0/10k và biểu đồ Text Embeddings có 0,02 Neurons. Không suy ra tổng tiêu thụ chính xác từ số đã làm tròn. Xem [bảng giá Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/). Không đổi gói, token, .env hoặc dữ liệu sản xuất.

Chỉ hai model được gọi trực tiếp. Hai lần kiểm tra độc lập và bốn câu trong giao diện tạo 6 lần embedding và 4 lần rerank thành công. Tổng giữ chỗ là 270/600 đơn vị dự phòng theo quy tắc 15 mỗi embedding hoặc mỗi đoạn cần chấm. Đây là sổ dự phòng cục bộ. Không dùng làm số đo của dashboard. Mỗi lượt chạy giao diện chỉ gửi bốn câu cố định ở cloud-test.cjs và những đoạn mô tả sản phẩm công khai tương ứng. Câu khác dùng model trên máy. Không gửi tài khoản, giỏ hàng hay kho truy vấn.

## Kết quả trực tiếp

BGE-M3 trả về 1.024 số hữu hạn. Hai lần đo 371 và 378 ms. BGE reranker base chấm ba đoạn trong 328 và 309 ms. Lần thứ hai kiểm tra cache không tăng giữ chỗ. **Kiểm tra chất lượng độc lập không đạt**. Với câu hỏi về sữa rửa mặt da dầu dưới 200k, son môi đạt 0,000065, sữa rửa mặt 0,12635 và dầu gội 0,30477. Cả hai lần thứ hạng đầu đều sai. Trên giao diện, backend áp điều kiện về danh mục và giá trước rerank.

| Truy vấn đầu tiên | Embedding | Rerank | Tổng tại dịch vụ catalog | Số sản phẩm |
|---|---:|---:|---:|---:|
| Sữa rửa mặt da dầu dưới 200k | 358 ms | 334 ms | 718 ms | 3 |
| Sữa rửa mặt da dầu giá sinh viên | 189 ms | 323 ms | 530 ms | 3 |
| Chống nắng nhẹ mặt không nâng tone cho da dầu giá sinh viên | 616 ms | Bỏ qua | 631 ms | 0 |
| Serum cấp ẩm da khô dưới 200k | 431 ms | Bỏ qua | 445 ms | 1 |

Mẫu quá nhỏ để kết luận p95. Truy vấn có tối đa một ứng viên không cần rerank. Chrome đã kiểm tra Next.js và app React Native qua Expo Web. Cùng câu sữa rửa mặt giá sinh viên cho cùng thứ tự 159.000₫, 135.000₫, 179.000₫. App trả rỗng với lốp xe tải. Web và app cùng trả Klavuu 155.000₫ cho câu serum. Đã sửa POST lịch sử trả 405 trong demo chỉ đọc, kiểm tra lại được 204. TypeScript web, 32 test web và bộ test tích hợp đạt.

## Tái lập

Chạy từ gốc dự án. Cần model và snapshot theo [hướng dẫn demo](DEMO.md). Xác minh gói Workers Free, đúng tài khoản và ngân sách UTC trong ngày trước khi cấp biến cho riêng tiến trình thử nghiệm. Không ghi ngày cố định vào .env. Dừng phiên demo cũ trước khi chạy phiên mới trên cùng cổng. Sổ PGlite trong runs/cloud-test-ledger chỉ dành cho thử nghiệm trên một máy.

- Với SEARCH_AI_FREE_ONLY=true và SEARCH_FREE_VERIFIED_UTC là ngày UTC đã xác minh dạng YYYY-MM-DD, chạy `node search-research/cloud-test.cjs`. Mã thoát 2 báo không xếp đúng đoạn đầu, mã 1 báo lỗi thực thi.
- Đặt thêm SEARCH_CLOUD_TEST=true khi chạy `node search-research/start-demo.cjs` để thử qua UI. Mặc định vẫn là local. Khi sang ngày UTC khác, chế độ thử chuyển sang local.
- [Kết quả development](BUDGET_RESULTS.md) và [điều kiện nghiệm thu](MASTER_PLAN.md) vẫn áp dụng. API demo dùng controller và dịch vụ thật, PGlite cô lập, vector sản phẩm BGE-M3 tính trên máy và BM25 local. Chưa kiểm chứng trên cụm OpenSearch, Neon và app native đang vận hành. Chưa có chấm độc lập hay mức tăng NDCG@10 tối thiểu 0,01 so với M5. Chưa triển khai canary.
