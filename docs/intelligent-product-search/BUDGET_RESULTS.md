# Giá sinh viên, truy vấn ngoài catalog và tích hợp

[Mở web](http://127.0.0.1:4181/search) · [Mở app qua Expo Web](http://127.0.0.1:4180/app) · [Hướng dẫn chạy lại](DEMO.md)

## Quy tắc

- Mặc định thử nghiệm cho “giá sinh viên” hoặc “gia sv” là tối đa 200.000₫, bao gồm đúng 200.000₫. Đây là lựa chọn sản phẩm cần được xác nhận. Trần hoặc khoảng giá viết rõ trong câu được ưu tiên. Bộ lọc UI thu hẹp kết quả. “Giá rẻ” và “bình dân” vẫn là ưu tiên mềm.
- Nếu không thấy tín hiệu lĩnh vực mỹ phẩm, hệ thống chỉ tìm cụm từ trong catalog, loại bỏ một số tiền tố và hậu tố phổ biến. Không gửi câu đó sang model. Tên hãng hay thành phần vẫn có thể khớp trực tiếp. Đây là quy tắc từ vựng, có thể bỏ sót từ mới hoặc hiểu sai từ đa nghĩa. Chưa đánh giá mọi chủ đề.
- Controller trả thêm meta.studentMaxPrice khi áp trần mặc định. Web Next.js và SearchScreen của app hiển thị ngân sách từ phản hồi. Chế độ legacy, shadow trả cho khách và preview không bật tính năng mới. Chỉ bật nhánh mới khi cấu hình cho phép.
- Bản local dùng ProductCustomerController, PublicCatalogService, ProductSearch, phép lọc SQL và pgvector của backend. API demo dùng Express để gọi controller trực tiếp. PGlite, model local, BM25 trong bộ nhớ và giá theo snapshot thay thế hạ tầng từ xa. Không kiểm tra toàn bộ middleware, phiên đăng nhập, khuyến mãi động và ghi lịch sử. Chưa đổi cấu hình môi trường thật.

## Đối chiếu thực nghiệm

Cùng 350 sản phẩm và 100 câu development. Tái sử dụng M0, M1, B0 và vector đã lưu. Chạy lại hợp nhất, lọc và chấm 1.060 cặp bằng BGE reranker base. Xem [đối chiếu M2–M6](budget-comparison.json) và [đánh giá tự động](budget-catalog-check.json).

| Chỉ số | Trước | Sau |
|---|---:|---:|
| Câu ngoài catalog trả rỗng, M5 và M6 | 0/10 | 10/10 |
| Vượt 200.000₫ trong toàn bộ kết quả của 4 câu giá sinh viên, M6 | 18/21 | 0/4 |
| Sai danh mục trong Top 10 của 30 câu, M6 | 0/77 | 0/61 |
| Tổng câu rỗng M6 | 11/100 | 22/100 |

M2–M4 giữ nguyên thứ tự trên 100 câu. M5 và M6 chỉ thay đổi ở 10 câu ngoài catalog thuộc hai nhóm và 3 câu giá sinh viên. M6 còn 1 serum và 3 sữa rửa mặt trong 4 câu ngân sách. Kem chống nắng 475.000₫ chỉ xuất hiện khi nới trần đủ cao. Câu kem dưỡng đã rỗng từ trước. MRR@10 và NDCG@10 đều bằng 1, Recall@10 bằng 0,9918 trên 35 câu tra cứu có nhãn tự động. Chưa có nhãn người chấm cho nhu cầu ngữ nghĩa.

## Kiểm tra tích hợp local

- [100 câu qua HTTP](budget-http.json), mỗi câu gọi hai lần liên tiếp. Thứ tự trang đầu giống nhau giữa hai lượt. P50/P95 lượt đầu 1.264/1.376 ms, lặp ngay 28/63 ms. Model đã nạp sẵn, một số câu đã có cache từ phép kiểm tra trước. Không dùng phép đo này để xác nhận SLA online.
- API trả rỗng 20 câu. Khác biệt với 22 câu của M6 nằm ở negative-8 và negative-9. BM25 local xếp kem chống nắng Amuse thứ tư sau chuẩn hóa KCN. Hai danh sách M1 và M2 lưu trước không chứa sản phẩm này. Hồ sơ có bằng chứng không chứa hương liệu. Chưa có kiểm chứng phù hợp đi biển.
- [HNSW V2](ann-v2.json) trên 350 vector có Recall@10 bằng 1 so với quét chính xác cho 30 truy vấn sản phẩm, loại chính sản phẩm làm truy vấn. Đây là kiểm tra riêng của chỉ mục.
- 55 test backend, 32 test web, 73 test mobile và kiểm thử SQL cô lập đạt. TypeScript đạt trên cả ba. Đã sửa dữ liệu test có thứ tự ngẫu nhiên khi vector bằng nhau bằng cách dùng UUID cố định.
- Đã kiểm tra HTML web, BFF và bundle Expo trong jsdom, gồm tìm thủ công, ngân sách và kết quả rỗng. Export Hermes Android và iOS với cờ demo tắt thành công. Chưa cài app lên thiết bị. Chrome DevTools hai lần hết hạn kết nối Edge.
- Token Cloudflare active và metadata model đọc được. Subscriptions trả HTTP 403 mã 10000. Không gọi suy luận Cloudflare, không sửa quyền và không triển khai production. Xem [giới hạn miễn phí](FREE_TIER_BUDGET.md) và [rollback](ROLLBACK.md).

## Tái lập

Chạy từ thư mục gốc khi đã có dữ liệu và model của demo. Đặt biến PowerShell $run trỏ tới thư mục mới chưa tồn tại để không ghi đè bằng chứng. Các lệnh test HTTP cần bản demo đang chạy.

```powershell
$run = 'search-research/runs/budget-dev-v1'
New-Item -ItemType Directory -Path $run -ErrorAction Stop
foreach ($name in 'profiles','dev','baseline','dense') {
  Copy-Item "search-research/runs/category-dev-v1/$name.json" -Destination $run
}
node search-research/local.cjs pairs $run
python search-research/local-models.py $run .tmp/search-models rerank
node search-research/local.cjs finish $run
node search-research/catalog-check.cjs $run .tmp/search-sources.json
node search-research/evaluate.cjs $run pool
node search-research/compare-budget.cjs $run
npm --prefix search-research run test:demo
node search-research/tests/demo-audit.cjs $run
```

Trên máy đã có budget-dev-v1, có thể chạy trực tiếp ba lệnh cuối.
