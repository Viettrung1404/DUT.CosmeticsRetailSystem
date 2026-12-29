# Chạy thử

Lượt Top 5 ngày 20/12/2026 đã hoàn tất [kiểm thử Workers Free](phases/phase-06/REPORT.md) và [đánh giá held-ai](phases/phase-07/REPORT.md). Bộ 150 câu đã mở, chỉ dùng lại để kiểm tra hồi quy. Chế độ formal truyền thống được giữ riêng. Chưa cho phép phát hành.

Để chạy lại M2–M6 trên GPU hoặc CPU mà không dùng API trả phí, dùng runner offline (`search-research/README.md`, chỉ có ở máy nghiên cứu). Lệnh --ai bên dưới dành riêng cho kiểm chứng Cloudflare sau khi xác nhận ngân sách.

Thực hiện từ thư mục gốc với Node 22, các dependency backend đã cài và Prisma Client sẵn sàng. Các lệnh sau không cần Docker hoặc Cloudflare.

```powershell
npm.cmd ci --prefix search-research
npm.cmd test --prefix search-research
Push-Location backend
node_modules/.bin/prisma.cmd validate
node_modules/.bin/tsc.cmd -p tsconfig.build.json --noEmit
node node_modules/jest/bin/jest.js --runInBand product-search/search.spec public-catalog- phase4-semantic product-search-sync
Pop-Location
```

Các lệnh sau đọc catalog và OpenSearch theo backend/.env, lưu kết quả vào search-research/runs theo thời gian. Không chạy khởi tạo Nest hoặc đồng bộ index. Không gọi AI khi thiếu --ai.

```powershell
node search-research/baseline.cjs
node search-research/ann.cjs
node search-research/baseline.cjs --dev
$run = (Get-ChildItem search-research/runs -Directory | Sort-Object Name | Select-Object -Last 1).FullName
node search-research/evaluate.cjs $run pool
```

Chấm theo [hướng dẫn](DATASET_GUIDE.md). Tệp kết quả sử dụng chế độ tạo mới để tránh ghi đè. Nếu có đủ labels.json chạy `node search-research/evaluate.cjs $run score`. Với đủ M2 và nhãn chạy `node search-research/sweep.cjs $run`.

## Chuẩn bị môi trường thử nghiệm tích hợp

1. Kiểm tra đúng database thử nghiệm có pgvector, bản sao dữ liệu và migration hiện tại. Rà soát migration pending trước khi chạy quy trình triển khai Prisma của dự án. Chỉ áp dụng migration 20261220010000_product_search cho môi trường đã chọn. Xác nhận hai bảng mới và index idx_search_profile_hnsw. Không reset database, không seed đè, không reindex Aiven dùng chung.
2. Dùng biến mẫu trong backend/.env.example. Bật SEARCH_PROFILE_SYNC trên một instance thử nghiệm. Kiểm tra source_hash, số lượng và độ mới. Chỉ bật SEARCH_PROFILE_EMBED khi đã qua [cổng chi phí](FREE_TIER_BUDGET.md). Chọn SEARCH_VECTOR_VERSION=2 cho thực nghiệm thống nhất. Đợi toàn bộ vector hoàn thành trước khi so sánh.
3. Bật SEARCH_ENGINE_MODE=internal, nhập danh sách user ID thử nghiệm vào SEARCH_INTERNAL_IDS. Bật riêng SEARCH_DENSE_ENABLED, SEARCH_CONSTRAINTS_ENABLED, SEARCH_RERANK_ENABLED sau khi có dữ liệu và quyền sử dụng phù hợp. Bật NEXT_PUBLIC_INTELLIGENT_SEARCH=true trước khi build frontend thử nghiệm. Kiểm tra /api/v1/health/ready trước khi thử web.
4. Chạy `node search-research/baseline.cjs --dev --ai`. Nếu phải chia ngày, đặt SEARCH_RESUME bằng đường dẫn run đã có raw.jsonl đầy đủ và summary.json. Dùng cùng snapshot, tham số và source, cấp lại ngân sách sau khi xác minh ngày mới. Chương trình tạo run mới, giữ kết quả đã có và bổ sung ô còn thiếu. Không gộp thời gian replay với đo trực tiếp.
5. Chỉ khi có đủ dữ liệu, khóa fingerprint của run development mới nhất trong SEARCH_LOCK. Bỏ SEARCH_RESUME trước khi chạy `node search-research/baseline.cjs --formal --ai`. Dùng `node search-research/evaluate.cjs $run formal` trên đúng thư mục formal để tạo pool rồi đánh giá sau khi có cả hai tệp nhãn. Không chạy formal để dò tham số.
6. Theo dõi từng giai đoạn triển khai theo [quy trình rollback](ROLLBACK.md).