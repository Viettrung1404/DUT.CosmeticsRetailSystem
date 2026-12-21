# Phase 01 · OpenSearch

**PASS** theo các tiêu chí trong [kế hoạch](../../MASTER_PLAN.md).

Ngày 20/12/2026, máy thử nghiệm chạy OpenSearch 2.19.3 với JVM đi kèm, chỉ lắng nghe loopback. [Kết quả](isolated.json) ghi 36 kiểm tra đạt trên 12 tình huống cho search, suggest và searchHints. Dùng CatalogIndexWorker, ProductMapper và OpenSearchProductService của backend. Mô phỏng hàng đợi Prisma và ba sản phẩm bằng bộ nhớ. Index và phép tìm kiếm chạy thật.

- Truy vấn tiền tố không dấu và cụm đầy đủ trả đúng thứ tự. Khi trùng điểm, ưu tiên lượng bán rồi mã sản phẩm. Kiểm tra riêng phân trang offset 1, limit 1.
- Tạo, đổi tên và danh mục, ẩn, gửi phiên bản cũ, tắt biến thể, tắt danh mục hoặc thương hiệu, bật lại và xóa. Bản cũ không làm sản phẩm đã ẩn xuất hiện trở lại.
- Xóa index riêng, gọi cả ba API và xác nhận trả null. Ba cảnh báo ResponseError trong lần này là lỗi chủ động tạo. Bộ PGlite kiểm tra đường PostgreSQL khi nhánh truy xuất không khả dụng. Chạy thêm 50 test Jest trên bốn bộ kiểm thử thành công.
- Aiven đã được kiểm tra đọc ở [lần khảo sát](../../smoke.json). Chưa ghi lên Aiven và chưa kiểm thử hàng đợi production. Đã xóa index tạm và dừng node thử.

Để tái lập, chạy OpenSearch độc lập với cluster.name bằng glowup-phase1-isolated, network.host bằng 127.0.0.1, http.port bằng 19267, transport.port bằng 19367 và discovery.type bằng single-node. Dùng bản core không plugin trên máy thử. Từ thư mục gốc chạy `npm --prefix search-research run test:opensearch` rồi `npm --prefix search-research test`. Script opensearch.cjs (`search-research/tests/opensearch.cjs`, chỉ có ở máy nghiên cứu) kiểm tra tên cluster, tạo index UUID riêng và dọn đúng index đó.
