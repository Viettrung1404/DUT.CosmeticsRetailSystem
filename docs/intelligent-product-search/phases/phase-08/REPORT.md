# Phase 08 · Ứng dụng

**Đạt tích hợp cục bộ ngày 20/12/2026** trên Next.js và Expo Go chạy Android 35. API đọc 350 sản phẩm qua ProductCustomerController, PublicCatalogService và PGlite/pgvector. BM25 nội bộ mô phỏng phần tìm từ khóa. BGE-M3 và BGE reranker base chạy tại máy, xếp lại tối đa 5 ứng viên. Không gọi thêm Cloudflare hay ghi dữ liệu thương mại. Production vẫn dùng legacy.

## So sánh trên cùng tập

[Hồi quy chi tiết](regression.json) giữ nguyên 150 truy vấn và 2.372 nhãn do AI chấm, không có người duyệt. Có 118 câu với ít nhất một nhãn từ 2 trở lên. Kiểm tra lại bản khóa Phase 07 trước khi chạy. Giữ thứ tự cũ cho 126 câu không đổi ý định. Với 24 câu còn lại, tính lại M5 và chạy ProductSearch.rank cho M6 bằng điểm reranker đã lưu trên cùng ứng viên Top 5. Lần chạy này đã biết lỗi của tập kiểm tra, nên chỉ dùng để đo hồi quy.

| Phương pháp | NDCG@10 | MRR@10 | Recall@10 | P@5 |
|---|---:|---:|---:|---:|
| M2 | 0,6203 | 0,7828 | 0,7178 | 0,3678 |
| M3 | 0,7433 | 0,7940 | 0,8302 | 0,4390 |
| M4 | 0,7533 | 0,8137 | 0,8302 | 0,4390 |
| M5 trước | 0,7060 | 0,6919 | 0,7497 | 0,3763 |
| M6 trước | 0,7261 | 0,7413 | 0,7497 | 0,3763 |
| M5 sau | 0,8484 | 0,8713 | 0,9171 | 0,4949 |
| M6 sau | **0,8662** | **0,9073** | **0,9171** | **0,4949** |

M6 tăng 0,0178 NDCG so với M5. Khoảng bootstrap 95% trên 57 nhóm câu là [−0,0002, 0,0403], còn chứa 0. Nhóm thành phần của M6 đạt 0,8861, thấp hơn M5 đạt 0,9037. Reranker chỉ đổi thứ tự 5 vị trí nên không tăng Recall@10 và P@5. So với M4, chênh lệch NDCG là +0,1129 với khoảng [0,0478, 0,1870].

## Kiểm tra chức năng

- Bộ nhận diện ý định trước đây đòi khớp nguyên văn với một số thành phần, nhu cầu và tên tiếng Anh. Đã mở lại truy xuất hybrid cho các cụm này. Cả 23 câu có kết quả liên quan trong Top 10. Không ghi nhận vi phạm ràng buộc theo nhãn. Nhóm ngoài catalog vẫn rỗng 10/10. Trên toàn bộ 32 câu không có nhãn dương, 22 câu rỗng như trước. Không suy diễn 10 câu còn lại là ngoài catalog.
- “Tinh chất” trong tên Olaplex No.0 từng ép sang serum da mặt. Nay tín hiệu tóc loại bỏ điều kiện sai. MRR nhóm tên chính xác tăng từ 0,95 lên 1. Cả web và app xếp Olaplex No.0 giá 805.000₫ đầu tiên. Tập ứng viên rộng vẫn có thể chứa sản phẩm khác danh mục ở các vị trí sau.
- [Kiểm tra qua HTTP](integration.json) dùng mô hình tại máy. Khi BM25 chỉ có tên, thương hiệu và danh mục, 22/24 câu có kết quả đã chấm phù hợp trong Top 10. Sau khi thêm thành phần như chỉ mục OpenSearch, đạt 24/24, trong đó 18 câu đúng ngay vị trí đầu. API và BFF trả cùng danh sách ID trang đầu cho cả 24 câu. Có 20 vị trí chưa có nhãn trong các Top 10 cục bộ, giữ null và không gán điểm 0. Điểm bảng trên chỉ tính từ bản khóa.
- Chrome và Android cùng trả 3 sản phẩm cho “sữa rửa mặt da dầu giá sinh viên”, trần 200.000₫, đầu tiên 159.000₫. “Lốp xe tải” trả rỗng. Đã mở lại truy vấn từ lịch sử Android. Xem ảnh [Olaplex](android-olaplex.png), [giá sinh viên](android-budget.png) và [ngoài catalog](android-empty.png).
- Kiểm tra hai trang 4 sản phẩm không trùng ID, lọc giá, danh mục, gợi ý và phân trang không ghi lặp lịch sử. TypeScript đạt trên web, mobile và build backend. 9 bộ Jest backend đạt 104 ca, chạy lại controller có thêm 2 ca đạt. Mobile đạt 73 ca, frontend đạt 122 ca và bỏ qua 14 ca. Đã kiểm tra giỏ hàng, giá, guest checkout và Recommendations bằng test tự động. Chưa giao dịch thật, kiểm tra iOS hay đo p95 trực tuyến cho phiên bản này.

## Chạy lại

Từ thư mục gốc với dữ liệu, mô hình và các gói đã cài trên máy này, chạy riêng từng tiến trình API, Next.js và Metro trong các cửa sổ PowerShell. Chỉ dùng adb reverse trên máy ảo thử nghiệm đã khởi động. Trong Expo Go kết nối 127.0.0.1:8089.

```powershell
node search-research/demo.cjs --integration
```

```powershell
$env:NEXT_DIST_DIR='.next-phase8'
$env:SEARCH_DEMO='false'
$env:NEXT_PUBLIC_INTELLIGENT_SEARCH='true'
$env:SITE_URL='http://127.0.0.1:4281'
$env:BACKEND_API_BASE_URL='http://127.0.0.1:4280/api/v1'
$env:BACKEND_TIMEOUT_MS='30000'
Set-Location frontend
node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 4281
```

```powershell
adb -s emulator-5580 reverse tcp:3000 tcp:4280
adb -s emulator-5580 reverse tcp:8089 tcp:8089
$env:EXPO_NO_DOTENV='1'
$env:EXPO_OFFLINE='1'
Set-Location mobile
node node_modules/expo/bin/cli start --localhost --port 8089 --max-workers 2
```

Kiểm tra khi API báo Demo ready và web đã sẵn sàng.

```powershell
node search-research/verify-held.cjs
node search-research/phase8.cjs --report
node search-research/tests/phase8.cjs --report
```

## Lịch sử trước tích hợp Android

[Cập nhật kiểm thử Cloudflare và Chrome](../../CLOUD_RESULTS.md). Đã gọi model thật trên Workers Free. Chưa phát hành production. Những lần kiểm tra trước được giữ bên dưới.

[Cập nhật mới nhất về giá sinh viên, câu ngoài catalog và tích hợp web, app](../../BUDGET_RESULTS.md). Các số liệu cũ bên dưới được giữ để đối chiếu.

**PARTIAL**

Đã có [demo local](../../DEMO.md). Bốn truy vấn khớp danh sách qua API và BFF, trang Next.js trả HTML có sản phẩm đứng đầu. Kiểm thử DOM nhấn câu mẫu trên bundle Expo Web và xác nhận tên, giá, số kết quả và trạng thái đóng gợi ý. TypeScript web và app đạt, 20 test web và 5 test app đạt. Kiểm tra này dùng API demo. Chưa kiểm tra trực quan Edge, thiết bị native hay giao dịch trên backend thật. Phần dưới ghi lại đợt kiểm tra trước.

Đã qua kiểm tra TypeScript build backend, web và mobile. HTTP health/ready và trang search trả 200. Đã chạy 27 test Jest và script PGlite.

Hai lần kết nối Edge hết hạn. ADB không có thiết bị. Chưa kiểm tra UI, tài khoản, giỏ hàng và checkout toàn luồng.

Xem [bằng chứng và giới hạn](../../FINAL_REPORT.md), [cách kiểm tra](../../RUNBOOK.md) và [điều kiện nghiệm thu](../../MASTER_PLAN.md).
