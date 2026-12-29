# Báo cáo triển khai Intelligent Product Search

Đọc [báo cáo tổng hợp Phase 0–9](BAO_CAO_TONG_HOP.md) để xem kết quả cuối cùng, cách đánh giá, hình ảnh ứng dụng và điều kiện phát hành. Các mục dưới đây lưu tiến trình từng đợt.

[Phase 09](phases/phase-09/REPORT.md) đã qua 700 lượt HTTP tổng hợp, 100 lượt shadow và 100 lượt nội bộ trên bộ dữ liệu giả lập riêng. Đã thử quay lui. Chưa đạt nghiệm thu vận hành online.

[Kết quả Phase 08](phases/phase-08/REPORT.md) cập nhật các đợt kiểm tra dưới đây. Web và Android đã qua kiểm tra cục bộ. M6 đứng đầu theo NDCG@10 và MRR@10 khi chạy lại trên tập đã mở. Vẫn giữ legacy cho production.

[Phase 01 đạt kiểm tra OpenSearch](phases/phase-01/REPORT.md). [Phase 02 đạt nghiệm thu dữ liệu development với hai bộ nhãn có AI hỗ trợ](phases/phase-02/REPORT.md).

[Phase 03 · Vector](phases/phase-03/REPORT.md), [Phase 04 · RRF](phases/phase-04/REPORT.md) và [Phase 05 · Ràng buộc](phases/phase-05/REPORT.md) đã đạt tiêu chí trên tập phát triển cục bộ. Giữ legacy cho production.

[Phase 06 · Reranker](phases/phase-06/REPORT.md) và [Phase 07 · Đánh giá](phases/phase-07/REPORT.md) đã hoàn thành kiểm thử Top 5 trên Workers Free và đánh giá 150 câu held-out do AI chấm. Chưa đạt ngưỡng phát hành do MRR nhóm tên chính xác giảm 0,05. Cấu hình dùng thử thuộc tính mới qua SEARCH_VERIFIED_FRAGRANCE chỉ áp dụng khi bật riêng.

[Cập nhật kiểm thử Cloudflare và Chrome](CLOUD_RESULTS.md). Đã gọi model thật trên Workers Free. Chưa phát hành production. Những lần kiểm tra trước được giữ bên dưới.

[Cập nhật mới nhất về giá sinh viên, câu ngoài catalog và tích hợp web, app](BUDGET_RESULTS.md). Các số liệu cũ bên dưới được giữ để đối chiếu.

[Demo web và Expo Web, kết quả kiểm tra và tiến độ từng phase](DEMO.md). Bảng dưới ghi rõ phạm vi từng lần nghiệm thu. PASS trên dev chưa cho phép phát hành.

**Cập nhật** — [So sánh M2–M6 trước và sau khi lọc danh mục](LOCAL_RESULTS.md). [Quyền Cloudflare](CLOUDFLARE_403.md) vẫn chưa được xác nhận cho billing và usage. Các số liệu dưới đây ghi lại lần khảo sát ban đầu.

Giữ cấu hình mặc định legacy. Không ghi dữ liệu nghiệp vụ, không áp migration lên Neon, không chạy lại index trên Aiven, không chạy model Cloudflare. Thử nghiệm HTTP với PostgreSQL read-only. Các worker nền không thể ghi trong lần chạy này, không dùng phiên đó để nghiệm thu worker. Dừng các tiến trình thử nghiệm do phiên này khởi động.

| Phase | Phạm vi | Trạng thái |
|---|---|---|
| [00](phases/phase-00/REPORT.md) | Khảo sát và hạn mức | PARTIAL |
| [01](phases/phase-01/REPORT.md) | OpenSearch | PASS |
| [02](phases/phase-02/REPORT.md) | Dữ liệu và nhãn | PASS (dev) |
| [03](phases/phase-03/REPORT.md) | Vector | PASS (dev) |
| [04](phases/phase-04/REPORT.md) | RRF | PASS (dev) |
| [05](phases/phase-05/REPORT.md) | Ràng buộc | PASS (dev) |
| [06](phases/phase-06/REPORT.md) | Reranker | PASS thử Top 5 online |
| [07](phases/phase-07/REPORT.md) | Đánh giá | PASS đánh giá AI, chưa đạt phát hành |
| [08](phases/phase-08/REPORT.md) | Ứng dụng | PARTIAL |
| [09](phases/phase-09/REPORT.md) | Triển khai | BLOCKED |

## Bằng chứng thực nghiệm

Chạy 30 truy vấn [smoke](smoke.json) và [100 câu development](development.json). Dưới đây là lần development cuối. Thời gian tính bằng ms cho từng nhánh. Không so sánh trực tiếp tốc độ vì M0 gồm thêm thao tác đọc catalog. Tại thời điểm đo chưa có nhãn nên số câu rỗng không phải tỷ lệ bỏ sót thực tế.

| Nhánh | P50 | P95 | Số câu rỗng |
|---|---:|---:|---:|
| M0 SQL | 202 | 884 | 86 |
| M1 multi_match | 87 | 165 | 0 |
| B0 OpenSearch đã sửa | 86 | 115 | 60 |

[ANN](ann.json) dùng bản sao 300 vector còn hợp lệ, tìm 10 hàng xóm cho 30 vector và bỏ chính sản phẩm truy vấn. Recall@10 đạt 0,9967. PostgreSQL cục bộ xác nhận quét tuần tự và HNSW theo hai plan ép riêng. Không suy ra Recall tìm kiếm câu tiếng Việt từ thí nghiệm này.

## Kiểm thử kỹ thuật

- Prisma validate thành công. Kiểm tra kiểu theo tsconfig.build.json của backend và tsconfig của frontend, mobile thành công.
- Jest ban đầu có 5 suite, 27 test qua. Lần kiểm tra mới nhất có 45/45 test đạt. Gồm Search mới, catalog freshness, catalog search, product search sync và Recommendations semantic.
- Chạy npm test tại search-research thành công. Dùng PGlite vì Docker Desktop không có daemon. Dữ liệu giao dịch và model của bài thử này được mô phỏng. Database thật chỉ dùng cho các phép đọc riêng.
- Backend không loại test khi chạy tsc toàn repo báo 7 lỗi TypeScript trong test Products, Returns, Shipping chưa chỉnh sửa. Không đánh dấu toàn bộ backend đạt.
- Gọi GET /api/v1/customer/products/search với “kem chống nắng” và relevance trả 11 sản phẩm. HTML /search có “Phù hợp nhất” khi bật cờ web. API dùng legacy. Chưa có bằng chứng trình duyệt hoặc mobile tương tác.
- Cú pháp trang chấm đã được kiểm tra. Nhãn đã phân xử thuộc lần chạy budget-dev-v1 riêng ở Phase 02. Dữ liệu chi tiết ở search-research/runs/2026-12-20T07-29-13.240Z trong workspace, được bỏ qua khi commit. Lần này có trước đánh giá held-out tại Phase 07.

## Những điểm cần kiểm chứng

API kiểm tra subscription trả 403. Không được suy ra đang dùng gói nào từ lỗi này. Dịch vụ Search giới hạn theo ước lượng, không tự đọc dashboard billing. Nguồn dùng chung với Recommendations còn cần đối soát. Chưa có lý do để bật cho khách hàng hoặc tuyên bố chi phí $0 đã được chứng minh.

Tách client Search để không thay đổi timeout, retry và ngân sách đang dùng của Recommendations. Chỉ tái sử dụng model, hàm định dạng vector, kết nối, dữ liệu và luồng catalog. Không dùng ai-service. Cấu hình public chỉ nên bật sau các bước trong [runbook](RUNBOOK.md).
