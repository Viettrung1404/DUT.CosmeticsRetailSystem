# Giao thức đánh giá

Lượt Top 5 ngày 20/12/2026 đã hoàn tất [kiểm thử Workers Free](phases/phase-06/REPORT.md) và [đánh giá held-ai](phases/phase-07/REPORT.md). Bộ 150 câu đã mở, chỉ dùng lại để kiểm tra hồi quy. Chế độ formal truyền thống được giữ riêng. Chưa cho phép phát hành.

M0 sử dụng đường SQL ILIKE của catalog, gồm truy vấn lấy sản phẩm, bỏ bước trình bày và ưu đãi. M1 dùng multi_match không boost trên index hiện tại, B0 là truy vấn OpenSearch của GlowUp đã sửa. B0 ở đây chỉ đo nhánh OpenSearch. Các phép đo này có phạm vi khác nhau và không dùng để công bố độ trễ API đầu cuối.

M2 dùng vector Search V2 đồng nhất. M3 kết hợp M1 và M2 bằng RRF. M4 xếp lại phần đầu M3. M5 áp ràng buộc cho M3. M6 xếp lại M5. Thứ tự benchmark có thể khác catalog online do catalog còn hợp nhất ILIKE, từ khóa đã boost và đường cứu truy vấn theo danh mục. Phải đánh giá riêng luồng online trước khi chọn mặc định.

Pool lấy hợp Top 10 các phương pháp có đủ mọi truy vấn, thêm hai sản phẩm ngoài pool mỗi câu theo thứ tự hash. Replay tính NDCG@10 với gain 2^grade−1, MRR@10, Recall@10 theo nhãn đã chấm, Precision@5 và tỷ lệ vi phạm. Điểm ≥ 2 được tính là phù hợp. Tách nhóm không có đáp án trong pool, cần kiểm tra ngoài pool trước khi kết luận. Bootstrap ghép cặp 10.000 lần theo family, seed 20261220. Khoảng tin cậy không loại bỏ thiên lệch từ pooling hoặc câu hỏi theo mẫu.

Dò RRF k thuộc 10, 30, 60, 100, K thuộc 20, 50, 100 và trọng số 1:1, 2:1, 1:2. Đo rerank 5, 10, 20. Khi thiếu nhãn, score hoặc vector, báo thiếu thay vì chấm bằng 0. Replay thay đổi Top N chỉ mô phỏng thứ tự từ điểm sẵn có, cần đo lại API thực theo từng cấu hình để so độ trễ và Neurons. Chạy development mới khi đổi source hoặc dữ liệu. Trước lần held-out phải khóa cả phiên bản index, dữ liệu, tài khoản, model và cấu hình. Fingerprint chương trình kiểm tra corpus và tập tin chính, không tự chứng minh index ngoài không đổi.

ANN chạy riêng trên PGlite, dùng 30 sản phẩm làm truy vấn, bỏ chính sản phẩm đó. Ép hai plan để đo độ trùng Top 10. Không ngoại suy chi phí từ PGlite sang Neon.