# Intelligent Product Search · GlowUp

[Phase 09 đã diễn tập các bước và rollback tại máy](phases/phase-09/REPORT.md). Phạm vi là Search trong backend. Chưa tăng lưu lượng thật. [Reranker online](phases/phase-09/RERANKER.md) đang tắt.

[Phase 08 đạt kiểm thử tích hợp cục bộ trên Next.js và Android](phases/phase-08/REPORT.md). Hồi quy sau sửa đạt 23/23 câu được khôi phục và MRR theo tên bằng 1. Giữ nguyên kết luận lần đánh giá độc lập tại Phase 07. Phase 09 chưa phát hành.

[Phase 01 đạt kiểm tra OpenSearch](phases/phase-01/REPORT.md). [Phase 02 đạt nghiệm thu dữ liệu development với hai bộ nhãn có AI hỗ trợ](phases/phase-02/REPORT.md).

[Phase 03 · Vector](phases/phase-03/REPORT.md), [Phase 04 · RRF](phases/phase-04/REPORT.md) và [Phase 05 · Ràng buộc](phases/phase-05/REPORT.md) đã đạt tiêu chí trên tập phát triển cục bộ. Giữ legacy cho production.

[Phase 06 · Reranker](phases/phase-06/REPORT.md) và [Phase 07 · Đánh giá](phases/phase-07/REPORT.md) đã hoàn thành kiểm thử Top 5 trên Workers Free và đánh giá 150 câu held-out do AI chấm. Chưa đạt ngưỡng phát hành do MRR nhóm tên chính xác giảm 0,05. Cấu hình dùng thử thuộc tính mới qua SEARCH_VERIFIED_FRAGRANCE chỉ áp dụng khi bật riêng.

[Cập nhật kiểm thử Cloudflare và Chrome](CLOUD_RESULTS.md). Đã gọi model thật trên Workers Free. Chưa phát hành production. Những lần kiểm tra trước được giữ bên dưới.

[Cập nhật mới nhất về giá sinh viên, câu ngoài catalog và tích hợp web, app](BUDGET_RESULTS.md). Các số liệu cũ bên dưới được giữ để đối chiếu.

[Mở hướng dẫn demo, tiến độ và điều kiện còn thiếu theo phase](DEMO.md).

Phạm vi gồm API catalog của khách, tìm kiếm web và mobile, bộ đánh giá tiếng Việt và bảng phụ Search trong PostgreSQL. Mọi thành phần chạy độc lập với ai-service. Xem [thực nghiệm local](LOCAL_RESULTS.md), [thuộc tính](ATTRIBUTES.md) và [chẩn đoán Cloudflare](CLOUDFLARE_403.md). Đọc [báo cáo](FINAL_REPORT.md), [trạng thái](STATE.json) và [quy trình chạy](RUNBOOK.md) trước khi tiếp tục.

| Phase | Tận dụng và thay đổi | Điều kiện để chuyển sang vận hành |
|---|---|---|
| 0 | Đọc Neon, Aiven, cấu hình Cloudflare. Chụp số liệu 30 câu | Kiểm tra tài khoản, gói miễn phí và ngân sách trong ngày |
| 1 | Sửa phrase_prefix trong search, suggest, hints. Giữ mapping | Kiểm thử ba truy vấn, đồng bộ CRUD cô lập, fallback và kiểm tra thứ tự |
| 2 | Tạo profile từ dữ liệu công khai, bộ câu hỏi, trang chấm và quy tắc chia tập | Khớp nguồn và pool, một người duyệt hai bộ AI, xử lý toàn bộ bất đồng và trường hợp thiếu căn cứ, tái lập điểm dev |
| 3 | Đọc lại BGE-M3 tương thích, ghi vector riêng qua job và so sánh ANN | Đủ vector trên cùng snapshot, kiểm tra chất lượng V1/V2 và Recall ANN ≥ 0,95 |
| 4 | Chạy lexical và vector song song, hợp nhất theo RRF | Kiểm tra kết quả lặp lại và tham số bằng development |
| 5 | Chuẩn hóa, phân tích giá, phủ định, thuộc tính | Giá và phủ định đúng ≥ 95% trên development, không có vi phạm cứng đã nhận diện |
| 6 | Tái xếp hạng qua Cloudflare, cache, giới hạn ngân sách | Gọi thành công trên gói Free, đối soát chi phí, kiểm tra tiếng Việt và timeout |
| 7 | Đánh giá M0–M6 và B0, bootstrap theo nhóm | Đánh giá đủ 150 câu bằng nhãn AI theo yêu cầu, lưu lý do và đối chiếu ngưỡng phát hành |
| 8 | Tích hợp catalog, web và mobile, giữ API | Kiểm tra UI và hồi quy thương mại, giá, phân trang, lịch sử, Recommendations |
| 9 | Cờ cấu hình, theo dõi, canary và rollback | Đã xác minh free, không lỗi nghiêm trọng, đủ thời gian quan sát |

Điều kiện đưa vào sử dụng gồm NDCG@10 tổng thể ≥ B0, nhóm nhu cầu tăng ít nhất 0,05 và MRR@10 nhóm tên chính xác giảm tối đa 0,02. Yêu cầu P95 nóng ≤ 1.200 ms cho hybrid và ≤ 2.000 ms với reranker. Chỉ bật reranker khi NDCG@10 tăng ít nhất 0,01 so với M5. Thiếu bằng chứng thì giữ legacy.

Xem [kiến trúc](ARCHITECTURE.md), [nghiên cứu](RESEARCH_PROTOCOL.md), [dữ liệu](DATASET_GUIDE.md), [chi phí](FREE_TIER_BUDGET.md) và [rollback](ROLLBACK.md).
