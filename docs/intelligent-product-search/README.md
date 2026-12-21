# Tìm kiếm sản phẩm GlowUp

Đọc [báo cáo tổng hợp](BAO_CAO_TONG_HOP.md) để xem kết quả, [kiến trúc](ARCHITECTURE.md) để tìm mã xử lý và [quy trình vận hành](ROLLBACK.md) để kiểm tra cấu hình, giới hạn chi phí và cách quay lui.

## Chạy từ bản clone

Search nằm trong [backend NestJS](../../backend/src/modules/product-search/). Web và app dùng API catalog hiện có. Làm theo [hướng dẫn khởi động dự án](../../README.md). Cấu hình mặc định trong [backend/.env.example](../../backend/.env.example) giữ tìm kiếm cũ và tắt gọi AI cho Search. Trước khi bật chế độ mới, kiểm tra [migration](../../backend/prisma/migrations/20261220010000_product_search/migration.sql) và dữ liệu hồ sơ trên cơ sở dữ liệu đích.

Sau khi cài các gói backend, có thể chạy các kiểm thử sau từ thư mục gốc. Các bài này dùng dữ liệu giả lập và không cần khóa Cloudflare thật.

```powershell
Set-Location backend
node node_modules/jest/bin/jest.js --runInBand 'product-search/(rollout|search).spec|public-catalog-search.spec|product-customer.controller.spec'
```

## Phạm vi tài liệu thực nghiệm

Git lưu báo cáo, kết quả tổng hợp và ảnh kiểm thử. Các đường dẫn ghi “chỉ có ở máy nghiên cứu” trỏ tới công cụ, nhãn hoặc kết quả chi tiết được giữ riêng. Lệnh dùng `search-research/`, dữ liệu `.tmp/` và các URL demo trên localhost trong báo cáo chỉ áp dụng cho môi trường đã chuẩn bị sẵn dữ liệu và trọng số. Bản clone không có đủ đầu vào để tái lập các lượt đo lịch sử.
