# GlowUp · Báo cáo tổng hợp tính năng tìm kiếm sản phẩm theo ngữ nghĩa

**Intelligent Product Search · Phase 0–9 · Tổng hợp đến ngày 20/12/2026**

> **Kết luận nghiệm thu.** GlowUp đã chạy được tìm kiếm theo nhu cầu qua ô tìm kiếm hiện có trên Next.js và ứng dụng Android trong môi trường cục bộ. M6 đạt NDCG@10 cao nhất sau khi sửa lỗi trên tập đã mở. Hệ thống đã qua diễn tập quay lui. Bản phát hành cho khách hàng vẫn dùng tìm kiếm cũ vì chất lượng reranker trực tuyến, chi phí toàn hệ thống và độ ổn định dài hạn chưa được xác nhận đầy đủ.

## 1. Bài toán và kết quả chính

Một khách hàng có thể mô tả nhu cầu rất rõ ngay cả khi chưa biết tên sản phẩm.

> “Kem chống nắng nhẹ mặt, không nâng tone, phù hợp da dầu, giá sinh viên.”

Câu này chứa nhiều loại thông tin. “Kem chống nắng” xác định loại sản phẩm. “Không nâng tone” cần có bằng chứng. “Nhẹ mặt” và “phù hợp da dầu” giúp ưu tiên kết quả. “Giá sinh viên” được quy ước trong bản thử nghiệm là tối đa 200.000 đồng. Khi khách ghi mức trần cụ thể, hệ thống ưu tiên mức đó.

Mục tiêu của dự án là tìm đúng sản phẩm ngay cả khi cách diễn đạt khác tên hàng, đồng thời giữ nguyên các điều kiện bán hàng của GlowUp. Giải pháp sử dụng nội dung catalog nên có thể phục vụ người mua mới dù chưa có lịch sử mua hàng.

| Câu hỏi | Kết quả đã kiểm chứng |
|---|---|
| Có giảm bỏ sót sản phẩm phù hợp không? | Khôi phục 23/23 câu từng trả rỗng sai trên tập hồi quy. Mỗi câu có ít nhất một kết quả phù hợp trong Top 10. |
| Tìm đúng tên sản phẩm có bị ảnh hưởng không? | Sau khi sửa trường hợp Olaplex, MRR@10 nhóm tên chính xác tăng từ 0,95 lên 1,00 trên cùng tập. |
| Phương pháp nào xếp hạng tốt nhất? | M6 đứng đầu sau sửa với NDCG@10 bằng 0,8662 và MRR@10 bằng 0,9073. M5 và M6 bằng nhau về Recall@10 và Precision@5. |
| Có áp dụng được vào sản phẩm hiện tại không? | Đã kiểm tra web và Android với API chỉ đọc trên 350 sản phẩm. Cả 24 truy vấn cần sửa có cùng thứ tự ID trang đầu giữa API và lớp trung gian của web. |
| Có thể tắt tính năng an toàn không? | Khi quay về B0, 100/100 lượt khớp thứ tự ID, giá hiệu lực và tổng số sản phẩm ban đầu. |
| Chi phí đã được xác minh đến đâu? | Đã xác minh Cloudflare Workers Free trong ngày thử. Chưa đủ căn cứ xác nhận toàn bộ hạ tầng online có chi phí 0 đồng. |

**Một giới hạn quan trọng của ví dụ mở đầu.** Trong [lượt thử qua Cloudflare](CLOUD_RESULTS.md), câu chống nắng với đủ điều kiện trên trả về 0 sản phẩm. Không thể dùng kết quả đó để khẳng định toàn bộ thị trường thiếu sản phẩm phù hợp. Với dữ liệu hiện có, hệ thống cần giữ trần giá và điều kiện phủ định. Khách có thể chủ động thay đổi ngân sách.

## 2. Kiến trúc và phạm vi thay đổi

Tính năng nằm trong backend NestJS. Web và app gọi cùng API `GET /api/v1/customer/products/search`. Không cần triển khai một tiến trình `search-service` riêng. Các phép thử cục bộ dùng mô hình tại máy để tiết kiệm quota. Mã phục vụ trực tuyến có thể gọi Workers AI từ backend mà không qua `ai-service`.

| Thành phần | Phần tận dụng | Phần đã bổ sung hoặc sửa |
|---|---|---|
| Backend catalog | Controller, bộ lọc, ánh xạ sản phẩm, biến thể, giá và lịch sử | [Mô-đun Search](../../backend/src/modules/product-search/), chọn chế độ, phân tích truy vấn, hợp nhất và xếp hạng |
| OpenSearch | Chỉ mục sản phẩm, BM25, luồng đồng bộ catalog | Sửa truy vấn tiền tố cho tìm kiếm, gợi ý và từ khóa gợi ý. Giữ mapping hiện có |
| PostgreSQL và pgvector | Giá hiệu lực, điều kiện hiển thị, ILIKE và vector tương thích | [Migration riêng](../../backend/prisma/migrations/20261220010000_product_search/migration.sql) cho hồ sơ Search và bảng dự phòng ngân sách |
| Recommendations | Hàm tạo văn bản và vector BGE-M3 còn hợp lệ | Đọc lại vector phù hợp khi cấu hình cho phép. Search ghi vector mới vào bảng riêng |
| Cloudflare | Tài khoản Workers AI hiện có | [Bộ gọi AI](../../backend/src/modules/product-search/search-ai.service.ts) kiểm tra ngân sách, timeout, cache và phản hồi |
| Web Next.js | Ô tìm kiếm, danh sách sản phẩm, sắp xếp, bộ lọc | [Trang tìm kiếm](../../frontend/src/app/%28site%29/%28storefront%29/search/page.tsx), ưu tiên độ phù hợp, hiển thị ngân sách và duy trì phiên khách |
| React Native | Màn hình tìm kiếm, API, lịch sử cục bộ | [SearchScreen](../../mobile/src/screens/search/SearchScreen.tsx) hỗ trợ tải trang tiếp, tránh kết quả cũ ghi đè, hiển thị giá và phân biệt lỗi mạng với kết quả rỗng |
| Nghiên cứu | Dữ liệu catalog và mã xử lý thực tế | search-research (`search-research/`, chỉ có ở máy nghiên cứu) chứa công cụ dựng dữ liệu, chấm nhãn, đánh giá, mô phỏng và kiểm thử. Không cần chạy thư mục này khi phục vụ khách hàng |

### Một lượt tìm kiếm diễn ra thế nào?

```mermaid
flowchart TD
  UI["Web hoặc Android"] --> API["API tìm kiếm của GlowUp"]
  API --> Mode{"Chế độ phục vụ"}
  Mode -->|Legacy hoặc preview| B0["Catalog hiện tại"]
  Mode -->|Được chọn| Q["Chuẩn hóa và nhận diện ý định"]
  Q -->|Có tín hiệu mỹ phẩm| L["OpenSearch · BM25"]
  Q -->|Có thể gọi AI| D["BGE-M3 và pgvector · cosine"]
  L --> R["Hợp nhất thứ hạng bằng RRF"]
  D --> R
  Q -->|Cần khớp nguyên văn| SQL["PostgreSQL · lọc và tính giá"]
  R --> SQL
  SQL --> S["Ưu tiên thuộc tính phù hợp"]
  S -->|Đủ điều kiện| X["Reranker Top 5"]
  S -->|Bỏ qua reranker| P["Phân trang và trả kết quả"]
  X --> P
  B0 --> P
```

1. **Chọn luồng xử lý.** Backend đọc cấu hình và nhận diện người dùng hoặc phiên khách. Ở chế độ shadow, khách nhận kết quả cũ. Nhánh đối chiếu chỉ chạy khi qua kiểm tra ngân sách.
2. **Hiểu câu hỏi.** Hệ thống chuẩn hóa dấu, khoảng trắng và các viết tắt như KCN, SRM. Bộ phân tích tách danh mục, khoảng giá, điều kiện phủ định và các thuộc tính ưu tiên. Câu thiếu tín hiệu mỹ phẩm đi theo đường khớp nguyên văn để hạn chế trả hàng không liên quan.
3. **Tìm ứng viên.** BM25 tìm các từ trùng khớp, hữu ích với thương hiệu và tên hàng. BGE-M3 biến câu hỏi thành vector 1.024 chiều. Cosine đo độ gần giữa câu hỏi và nội dung sản phẩm. Hai nhánh có thể chạy song song.
4. **Hợp nhất.** Reciprocal Rank Fusion cộng đóng góp từ thứ hạng của mỗi sản phẩm theo công thức `Σ wᵢ / (k + hạngᵢ)`. Cấu hình chính lấy 50 ứng viên mỗi nhánh, trọng số bằng nhau và k = 60. Phương pháp này tránh việc phải đặt điểm BM25 và cosine trên cùng thang đo.
5. **Kiểm tra điều kiện bán hàng.** SQL xác minh trạng thái hoạt động của sản phẩm, thương hiệu, danh mục và biến thể, tính giá hiệu lực rồi áp dụng bộ lọc. Trường chưa đủ bằng chứng không được dùng để khẳng định sản phẩm thỏa điều kiện cứng.
6. **Sắp xếp và phân trang.** Khi khách chọn độ phù hợp, M6 dùng cross-encoder đánh giá từng cặp câu hỏi và mô tả sản phẩm trong 5 vị trí đầu của M5. Khi khách chủ động chọn thứ tự giá hoặc tiêu chí khác, hệ thống tôn trọng lựa chọn đó. Gợi ý khi đang gõ và tải trang tiếp không tạo thêm lượt lịch sử tìm kiếm.

Chi tiết triển khai nằm trong [kiến trúc](ARCHITECTURE.md), [mã truy xuất](../../backend/src/modules/product-search/search.service.ts) và [dịch vụ catalog](../../backend/src/modules/products/application/services/public-catalog.service.ts).

## 3. Quá trình thực hiện từ Phase 0 đến Phase 9

| Phase | Công việc và bằng chứng | Mức hoàn thành |
|---|---|---|
| [0 · Khảo sát](phases/phase-00/REPORT.md) | Đọc 350 sản phẩm và 350 tài liệu chỉ mục, nhận diện 300 vector hiện có còn hợp lệ, đo thử 30 câu | Đã khảo sát. Còn thiếu xác nhận gói Neon và Aiven |
| [1 · OpenSearch](phases/phase-01/REPORT.md) | Kiểm tra 36 phép thử trên 12 tình huống, gồm đổi tên, ẩn, xóa, bản cập nhật cũ và mất chỉ mục | Đạt trên OpenSearch 2.19.3 cô lập |
| [2 · Dữ liệu](phases/phase-02/REPORT.md) | Dựng hồ sơ, bộ câu hỏi, đối chiếu hai bộ nhãn và xử lý ngoại lệ | Đạt theo quy trình một người duyệt nhãn AI ban đầu |
| [3 · Vector](phases/phase-03/REPORT.md) | So sánh hai cách biểu diễn văn bản, mỗi cách có 350 vector. Đối chiếu HNSW với tìm chính xác | Đạt trên máy |
| [4 · Hybrid](phases/phase-04/REPORT.md) | Thử 36 tổ hợp RRF cho mỗi phương pháp M3 và M5, kiểm tra thứ tự lặp lại | Đạt trên tập phát triển |
| [5 · Ràng buộc](phases/phase-05/REPORT.md) | Kiểm tra danh mục, mức giá, thuộc tính phủ định và trường hợp thiếu dữ liệu | Đạt trên tập phát triển |
| [6 · Reranker](phases/phase-06/REPORT.md) | Gọi thật Workers Free, kiểm tra điểm từng ứng viên, cache và thời gian phản hồi | Đạt kết nối Top 5. Chưa đủ căn cứ bật mặc định |
| [7 · Đánh giá](phases/phase-07/REPORT.md) | Khóa cấu hình, chấm 150 câu giữ lại, so sánh B0 và M0–M6 | Hoàn thành thí nghiệm. Lần đầu chưa đạt ngưỡng tên chính xác |
| [8 · Tích hợp](phases/phase-08/REPORT.md) | Sửa 23 câu rỗng sai và Olaplex, thử API, web và Android | Đạt tích hợp cục bộ |
| [9 · Vận hành](phases/phase-09/REPORT.md) | Giới hạn chi phí, giám sát, thử lỗi, chia nhóm và quay lui | Đạt diễn tập. Chưa nghiệm thu vận hành online |

## 4. Dữ liệu sản phẩm và cách chấm

### 4.1. Hồ sơ sản phẩm

Hồ sơ Search phiên bản 3 tổng hợp tên, danh mục, thương hiệu, thẻ, thành phần, mô tả và thông số có căn cứ. Mỗi thuộc tính cần phân biệt ba trạng thái **có, không và chưa xác định**. Ví dụ, cụm “không để lại vệt trắng” chưa đủ chứng minh sản phẩm không nâng tone. Thiếu thông tin về hương liệu cũng chưa đủ để coi sản phẩm là không hương liệu.

Nhóm phát triển loại khỏi văn bản embedding những thông số được sinh đồng loạt theo danh mục. Với nguồn bên ngoài, hệ thống kiểm tra mã vạch, thương hiệu và đúng phiên bản trước khi sử dụng. Khi thông số gốc có giá trị boolean rõ ràng, hệ thống ưu tiên thông số đó. Xem [quy tắc và nguồn bằng chứng](ATTRIBUTES.md).

Job đồng bộ hồ sơ tắt mặc định. Khi được bật, job kiểm tra thay đổi mỗi 6 giờ, dùng mã băm và thời điểm cập nhật để nhận biết dữ liệu cũ. Chế độ vector 1 ưu tiên hồ sơ Search rồi mới dùng vector gốc tương thích. Chế độ 2 chỉ dùng vector Search.

### 4.2. Nguồn gốc nhãn và giới hạn đánh giá

| Tập dữ liệu | Quy mô | Ai chấm và kiểm tra? |
|---|---|---|
| Phát triển ban đầu | 100 câu, bộ A có 1.487 cặp, bộ B kiểm tra 298 cặp | AI hỗ trợ cả hai bộ. Cùng một người là chủ dự án duyệt cả hai |
| Phát triển mở rộng | 1.854 cặp sau khi bổ sung và loại trùng | AI phân xử ngoại lệ, bổ sung các cặp còn thiếu và cập nhật theo bằng chứng |
| Giữ lại để đánh giá | 150 câu thuộc 62 nhóm, 2.372 cặp | AI chấm theo quy tắc và dữ liệu catalog, không có người chấm hay người duyệt độc lập |
| Hồi quy sau sửa | Dùng lại 150 câu và 2.372 nhãn | Giữ nguyên nhãn và bản gốc. Đã biết các lỗi của tập này khi sửa mã |

Trước khi phân xử, hai bộ nhãn trùng nhau ở 261/298 cặp, tương ứng 87,58%. Có 37 cặp bất đồng và 22 trường hợp cần bổ sung căn cứ, trong đó một cặp thuộc cả hai nhóm. AI xử lý 58 trường hợp khác nhau và thay đổi 43 quyết định so với bộ A. Sau đó, AI xử lý thêm 111 cặp thiếu của V1 cùng các nhãn bổ sung cho RRF và Top 20.

Tập đánh giá dùng hợp các kết quả Top 10 và thêm hai sản phẩm đối chứng cho mỗi câu. Thang điểm từ 0 đến 3, trong đó 2 và 3 được xem là phù hợp. Có **118 câu có ít nhất một sản phẩm phù hợp trong tập đã chấm**. Trong 32 câu còn lại, 18 câu liên quan đến phủ định, 4 câu về thành phần và 10 câu ngoài catalog. Không thể suy ra cả 32 câu đều không có đáp án trong kho hàng.

Bộ chấm không xem tên mô hình, điểm hay vị trí khi quyết định nhãn. Tuy nhiên, việc bộ chấm và bộ tìm kiếm cùng dựa vào dữ liệu catalog có thể làm tăng mức đồng thuận. Các phán quyết bằng AI cần được công bố cùng kết quả. Xem [giao thức](RESEARCH_PROTOCOL.md) và [đối chiếu nhãn](phases/phase-02/adjudication.json).

## 5. Thiết kế thực nghiệm và kết quả

### 5.1. Các phương pháp đối chứng

| Mã | Cách hoạt động | Câu hỏi cần trả lời |
|---|---|---|
| B0 | Nhánh OpenSearch hiện có của GlowUp sau sửa truy vấn | Hệ thống hiện tại làm được gì? |
| M0 | PostgreSQL ILIKE | Khớp chuỗi đơn giản đạt mức nào? |
| M1 | OpenSearch BM25, không tăng trọng số riêng từng trường | Từ khóa đóng góp bao nhiêu? |
| M2 | BGE-M3 V2, cosine chính xác, ngưỡng 0,55 | Tìm thuần ngữ nghĩa có đủ tốt không? |
| M3 | M1 + M2 qua RRF | Hai nguồn có bổ sung cho nhau không? |
| M4 | M3 + reranker | Xếp lại trực tiếp có giúp ích không? |
| M5 | M3 + quy tắc và ràng buộc | Điều kiện nghiệp vụ cải thiện mức phù hợp thế nào? |
| M6 | M5 + reranker Top 5 | Sau khi lọc, reranker còn tăng chất lượng bao nhiêu? |

Trong benchmark, B0 chỉ đại diện nhánh OpenSearch. Trong diễn tập quay lui, B0 là toàn bộ đường xử lý catalog cũ. M0 bỏ phần trình bày và tính ưu đãi. Vì vậy, không dùng thời gian truy xuất của các phương pháp nghiên cứu để suy ra thời gian phản hồi API.

**Chỉ số đánh giá.** NDCG@10 ưu tiên sản phẩm được chấm cao xuất hiện sớm. MRR@10 đo vị trí của sản phẩm phù hợp đầu tiên. Recall@10 đo tỷ lệ sản phẩm phù hợp đã biết được tìm thấy trong 10 vị trí đầu. Precision@5 đo tỷ lệ phù hợp trong 5 vị trí đầu. P95 là mốc thời gian mà 95% lượt đo không vượt quá.

### 5.2. Các thử nghiệm dẫn đến cấu hình hiện tại

- **Vector và ANN.** V1 mô phỏng cách Recommendations tạo văn bản, V2 dùng hồ sơ Search. Trên 30 truy vấn sản phẩm mỗi phiên bản, HNSW đạt Recall@10 bằng 1,000 so với tìm chính xác trên PGlite. Đây là độ trùng của chỉ mục với phép tìm chính xác. Nó không có nghĩa là mọi kết quả đều đúng nhu cầu khách hàng.
- **RRF.** Trên tập phát triển mở rộng, cấu hình M3 tốt nhất đạt 0,7952 với k = 60 và K = 100. M5 đạt 0,9265 với k = 30 và K = 100. Cả hai dùng tỷ trọng từ khóa và vector 1:2. Lần đánh giá chính giữ cấu hình đã khóa k = 60, K = 50, trọng số bằng nhau. Không trộn điểm cao nhất của từng lần dò vào bảng chung.
- **Giá và phủ định.** Nhận diện đúng 22/22 câu có điều kiện giá và 20/20 câu có phủ định trên tập phát triển. Không ghi nhận vi phạm trên 67 lượt sản phẩm của mỗi phương pháp M5 và M6 trong 32 câu có điều kiện. Quy tắc “dưới 200k” loại mức đúng 200.000 đồng, còn “giá sinh viên” bao gồm mức này. “Giá rẻ” và “bình dân” là ưu tiên mềm.

### 5.3. So sánh trước và sau sửa

Bảng dùng cùng 118 câu có nhãn phù hợp. Các dòng B0 đến M4 giữ nguyên kết quả gốc. Hai dòng cuối là lần phát lại sau sửa. Dữ liệu lấy từ [đánh giá Phase 7](phases/phase-07/held-metrics.json) và [hồi quy Phase 8](phases/phase-08/regression.json).

| Phương pháp | NDCG@10 | MRR@10 | Recall@10 | Precision@5 |
|---|---:|---:|---:|---:|
| B0 | 0,3565 | 0,5035 | 0,3886 | 0,1695 |
| M0 | 0,1442 | 0,2203 | 0,1411 | 0,0610 |
| M1 | 0,6905 | 0,7780 | 0,7395 | 0,4051 |
| M2 | 0,6203 | 0,7828 | 0,7178 | 0,3678 |
| M3 | 0,7433 | 0,7940 | 0,8302 | 0,4390 |
| M4 | 0,7533 | 0,8137 | 0,8302 | 0,4390 |
| M5 trước sửa | 0,7060 | 0,6919 | 0,7497 | 0,3763 |
| M6 trước sửa | 0,7261 | 0,7413 | 0,7497 | 0,3763 |
| **M5 sau sửa** | 0,8484 | 0,8713 | 0,9171 | 0,4949 |
| **M6 sau sửa** | 0,8662 | 0,9073 | 0,9171 | 0,4949 |

**Lần đánh giá đầu.** M4 có NDCG@10 cao nhất, nhưng tỷ lệ vi phạm trung bình trong Top 10 là 10,87% trên 150 câu. M6 không ghi nhận vi phạm đã gắn nhãn, song trả rỗng sai 23/118 câu. MRR nhóm tên chính xác giảm từ 1,00 xuống 0,95, vượt mức giảm cho phép là 0,02.

**Sau sửa.** M6 tăng 0,1402 điểm NDCG@10 và 0,1660 điểm MRR@10 so với chính nó trước sửa. Nhóm nhu cầu tăng từ 0,2656 lên 0,5813. Với M6, người dùng có khả năng thấy kết quả phù hợp sớm hơn trong danh sách đã chấm. Chưa có dữ liệu hành vi để kết luận về chuyển đổi hay doanh thu.

**Giá trị riêng của reranker.** So với M5 sau sửa, M6 tăng 0,0178 NDCG@10. Khoảng tin cậy bootstrap 95% trên 57 nhóm có đáp án, với 10.000 lần lấy mẫu ghép cặp, là [−0,0002 đến 0,0403]. Khoảng này chứa 0. Ở nhóm thành phần, M6 đạt 0,8861, thấp hơn M5 đạt 0,9037. Reranker chỉ hoán đổi 5 vị trí đầu nên không thay đổi tập sản phẩm trong Top 5 hoặc Top 10. Điều này giải thích vì sao Precision@5 và Recall@10 bằng nhau.

**Giới hạn của kết luận.** Phase 8 giữ kết quả của 126 câu không đổi ý định và tính lại 24 câu bằng điểm reranker đã lưu cho các ứng viên tương ứng. Kết quả cho thấy bản sửa giải quyết các lỗi đã biết. Cần một tập câu hỏi mới để kiểm chứng khả năng tổng quát hóa. Điểm M6 trong bảng dùng trọng số cục bộ, không đại diện cho chất lượng dịch vụ Cloudflare trực tuyến.

## 6. Những lỗi quan trọng đã xử lý

| Hiện tượng | Chẩn đoán và thay đổi | Kết quả |
|---|---|---|
| Sai danh mục trong nhóm có yêu cầu rõ | Truy xuất ngữ nghĩa đưa vào nhiều sản phẩm có công dụng gần nhau. Đưa điều kiện danh mục vào bước lọc trước khi xếp lại | [Lần thử ban đầu](LOCAL_RESULTS.md) giảm từ 67/114 xuống 0/77 lượt sai ở M5 và M6. Số câu rỗng tăng từ 8 lên 11, cho thấy đánh đổi về độ phủ |
| 14 câu rỗng của tập phát triển | Rà bằng chứng thuộc tính, giá, câu ngoài catalog và khác biệt giữa API với phát lại | [Phase 7](phases/phase-07/REPORT.md) còn 11/14 câu rỗng khi phát lại và 9/14 qua API. Giữ điều kiện bắt buộc khi thiếu căn cứ |
| 23 câu rỗng sai của tập giữ lại | Bộ nhận diện từng yêu cầu khớp nguyên văn với “che quầng thâm”, “giữ lớp nền”, tên thành phần hoặc tên tiếng Anh. Đã mở lại tìm kiếm hybrid cho các tín hiệu này | 23/23 câu có sản phẩm đạt từ 2 điểm trong Top 10. Cả 10 câu ngoài catalog vẫn trả rỗng |
| Olaplex No.0 bị xếp vào serum da mặt | “Tinh chất” kích hoạt điều kiện serum. Bổ sung tín hiệu tóc và da đầu để bỏ điều kiện danh mục sai | Sản phẩm đúng lên vị trí đầu trên web và Android, giá 805.000 đồng |
| Hai câu Salicylic Acid có kết quả nhưng chưa đúng | BM25 của bản demo thiếu trường thành phần vốn có trong chỉ mục OpenSearch. Bổ sung trường này vào bản tích hợp | [Kiểm thử HTTP](phases/phase-08/integration.json) tăng từ 22/24 lên 24/24 câu có kết quả phù hợp trong Top 10, trong đó 18 câu đúng ngay vị trí đầu |
| Android báo lỗi kết nối | Chuyển tiếp cổng bằng ADB giữ lại Host của máy ảo. API thử nghiệm chỉ nhận địa chỉ cổng nội bộ | Bổ sung ngoại lệ loopback cho chế độ tích hợp cục bộ, giữ kiểm tra nguồn truy cập |
| Cloudflare trả 403 khi kiểm tra gói | Kiểm tra riêng trạng thái token, quyền đọc thông tin đăng ký và phạm vi tài khoản. Sau khi chủ dự án cập nhật policy, API subscriptions trả 200 | [Đối chiếu quyền](CLOUDFLARE_403.md) và xác minh Workers Free qua dashboard |

Ba nhóm 14 câu, 23 câu và 24 câu có phạm vi khác nhau. Nhóm 14 thuộc phát triển. Nhóm 23 thuộc tập giữ lại. Nhóm 24 gồm 23 câu đó và Olaplex. Trong các Top 10 của lần kiểm thử HTTP còn 20 vị trí chưa có nhãn. Báo cáo giữ trạng thái chưa biết cho các vị trí này.

## 7. Kiểm thử giao diện và nghiệp vụ

Web Next.js và ứng dụng React Native chạy qua Expo Go trên máy ảo Android 35 đã dùng chung API thử nghiệm chỉ đọc. API đi qua controller và dịch vụ catalog của dự án. Cơ sở dữ liệu PGlite, BM25 cục bộ và trọng số BGE chạy trên máy thay cho hạ tầng trực tuyến trong lần kiểm thử này.

| Thao tác | Kết quả quan sát trên web và Android |
|---|---|
| Tìm “Tinh chất phục hồi tóc Olaplex No.0” | Olaplex No.0 đứng đầu, giá 805.000 đồng |
| Tìm “Sữa rửa mặt da dầu giá sinh viên” | Hiển thị trần 200.000 đồng, có 3 sản phẩm, kết quả đầu 159.000 đồng |
| Tìm “lốp xe tải” | Trả 0 sản phẩm và thông báo phù hợp |

<p>
  <img src="phases/phase-08/android-olaplex.png" width="30%" alt="Android hiển thị Olaplex No.0 ở đầu danh sách">
  <img src="phases/phase-08/android-budget.png" width="30%" alt="Android hiển thị trần giá sinh viên và sản phẩm">
  <img src="phases/phase-08/android-empty.png" width="30%" alt="Android hiển thị trạng thái không tìm thấy sản phẩm">
</p>

*Hình 1. Ba màn hình Android trong lần nghiệm thu Phase 8. Từ trái sang phải là tìm theo tên, theo ngân sách và ngoài catalog.*

Đã kiểm tra hai trang, mỗi trang bốn sản phẩm, không trùng ID. App mở lại được truy vấn từ lịch sử. Các bài kiểm thử tự động bao phủ tính giá giỏ hàng, thao tác giỏ, guest checkout, lịch sử, Recommendations và tìm kiếm. Đợt backend Phase 9 đạt 112/112 ca trong 10 bộ. Frontend đạt 122 ca, bỏ qua 14 ca. Mobile đạt 73 ca. TypeScript đã qua kiểm tra frontend, mobile và cấu hình build backend. Chưa thử iOS, thanh toán thật hoặc toàn bộ hành trình mua hàng trên production.

## 8. Cloudflare, chi phí và giới hạn vận hành

### 8.1. Kết quả gọi dịch vụ thật

| Nội dung | Kết quả đã lưu |
|---|---|
| Gói dịch vụ | Dashboard ngày 20/12/2026 hiển thị Workers Free là gói hiện hành, 10.000 Neurons/ngày |
| Embedding | BGE-M3 trả vector 1.024 chiều hữu hạn. Hai phép thử độc lập mất 371 và 378 ms |
| Reranker Top 5 | 4/4 lượt có đủ điểm cho 5 ứng viên, khoảng 265–537 ms. Ba lượt thay đổi vị trí đầu, NDCG tổng hợp trên mẫu nhỏ giữ nguyên |
| Kiểm tra độc lập | Với câu sữa rửa mặt da dầu dưới 200k, mô hình từng chấm dầu gội cao hơn sữa rửa mặt |
| Lượt kiểm tra cuối | Hai đoạn văn bản, 676,61 ms với timeout 800 ms. Sữa rửa mặt vẫn chưa đạt điểm cao hơn dầu gội |
| Dự phòng thử nghiệm | 600/600 đơn vị trong sổ nội bộ. Sau khi làm mới, dashboard hiển thị 1,69/10.000 Neurons toàn tài khoản |

Sổ dự phòng dùng hệ số bảo thủ trước mỗi lần gọi. Không dùng số 600 làm mức tiêu thụ Neurons thực tế. Dashboard có thể cập nhật trễ và bao gồm hoạt động khác trên tài khoản. Các lượt thử Workers AI nằm trong gói Free đã xác nhận, không nâng cấp gói. Chưa xác minh gói hiện hành của Neon và Aiven nên chưa thể cam kết tổng chi phí vận hành online bằng 0.

Xem [kết quả Cloudflare](CLOUD_RESULTS.md), [bằng chứng Top 5](phases/phase-06/cloud-top5.json) và [biên bản riêng về reranker](phases/phase-09/RERANKER.md).

### 8.2. Cấu hình bảo vệ

| Nhóm | Chính sách đã cài đặt |
|---|---|
| Mặc định | `SEARCH_ENGINE_MODE=legacy`, `SEARCH_ROLLOUT_PERCENT=0`, tắt dense, ràng buộc, reranker và job hồ sơ |
| Ngân sách | Yêu cầu Free và xác nhận theo ngày UTC. Tối đa 4.000 đơn vị/ngày, gồm 1.500 cho truy vấn, 500 cho hồ sơ và 2.000 cho reranker |
| Thời gian | Embedding 700 ms, reranker 800 ms. Cache trong tiến trình tối đa 500 mục, thời hạn 5 phút. Khi gặp lỗi gọi AI, tạm ngừng 60 giây |
| Giới hạn gửi dữ liệu | Kiểm tra chuỗi có dấu hiệu nhạy cảm trước khi gọi model. Log nghiên cứu chỉ lưu số đếm, thời gian, trạng thái và nguyên nhân rút gọn |
| Chia nhóm | Theo ID người dùng hoặc phiên khách. Thiếu cả hai khi mở một phần thì tiếp tục dùng B0. Tài khoản nội bộ cần ID xác thực trong danh sách cho phép |

Một lượt chưa cache gồm embedding và 5 đoạn xếp lại cần dự phòng 15 + 75 = 90 đơn vị. Với trần riêng 2.000 cho reranker, tối đa 26 lượt đủ 5 đoạn mỗi ngày theo chính sách hiện tại. Vì thế, M5 là phương án cần giữ sẵn khi không thể gọi reranker.

## 9. Giám sát, thử lỗi và quay lui

### 9.1. Kết quả diễn tập

[Nhật ký Phase 9](phases/phase-09/drill.json) gồm 700 lượt HTTP tổng hợp, mỗi bước chạy lại 100 câu phát triển. Đơn vị thời gian là mili giây. Các bước dùng chung cache trong tiến trình. Đây là đo đạc trên máy với API tích hợp cục bộ.

| Bước | Kết quả | P50 | P95 | P99 |
|---|---|---:|---:|---:|
| 9A | 100 lượt dùng B0 | 6,70 | 8,82 | 11,16 |
| 9B | 5 lượt thuộc shadow bị chặn do chưa xác minh ngân sách | 6,32 | 7,16 | 7,56 |
| 9C | 100 khách ngoài danh sách đều nhận B0 | 6,15 | 7,12 | 7,84 |
| 9D | 10 lượt dùng Search mới | 6,28 | 679,62 | 725,33 |
| 9E | 50 lượt dùng Search mới | 7,17 | 683,23 | 707,79 |
| 9F | 100 lượt dùng Search mới | 610,61 | 706,67 | 712,31 |
| rollback | 100 lượt trở về B0 | 6,34 | 7,66 | 8,57 |

Bản diễn tập không ghi nhận HTTP 429 hay 5xx. Ở 9F, 17 câu trả rỗng trên tập phát triển. Chưa phân loại toàn bộ 17 câu là đúng hay sai. Trong 90 lượt thực sự truy xuất, P95 của lexical, dense và fusion lần lượt là 0,34 ms, 79,37 ms và 0,09 ms. Trong 69 lượt có xếp lại, P95 reranker là 619,81 ms. Các thời gian có thể chồng lấp và phân vị được tính trên các tập khác nhau, nên không cộng chúng để tính P95 toàn API.

[Bài thử riêng](phases/phase-09/roles.json) dùng 4 sản phẩm và AI giả lập. Trong 10.000 định danh có 497 thuộc nhóm shadow. Khi giả lập còn ngân sách, 100 câu shadow vẫn trả kết quả giống B0. Thêm 100 câu được chạy cho tài khoản nội bộ trong danh sách cho phép. Hai bài thử này bổ sung cho 700 lượt HTTP ở trên.

### 9.2. Cách xử lý sự cố

| Tình huống | Hành vi đã thiết kế và kiểm thử |
|---|---|
| Reranker lỗi hoặc quá chậm | Giữ thứ tự M5 sau khi áp dụng các điều kiện |
| Embedding không dùng được hoặc không xác minh được ngân sách | Dùng từ khóa và các quy tắc còn khả dụng. Không gọi thêm AI khi không thể giữ chỗ |
| OpenSearch không khả dụng | Tận dụng vector khi có thể. Khi cả hai nhánh mất, còn đường SQL ILIKE |
| Cache lỗi | Bỏ qua cache và vẫn kiểm tra ngân sách trước khi gọi dịch vụ |
| Hồ sơ thiếu hoặc cũ | Chỉ áp dụng thuộc tính bắt buộc có bằng chứng hợp lệ |
| Giá, danh mục hoặc trạng thái hiển thị bất thường | Chặn phản hồi không an toàn và ngắt nhánh mới trên tiến trình |
| PostgreSQL không khả dụng | Backend giữ cơ chế báo lỗi hiện có. Không dùng dữ liệu AI thay thế giá hoặc quyền hiển thị |

Hệ thống tổng hợp số lượt, độ trễ, cache, nguyên nhân giảm cấp, tỷ lệ rỗng, HTTP 429 và 5xx, số lần gọi Cloudflare và mức dự phòng theo cửa sổ 5 phút. Có thể bật đo độ phủ vector mỗi giờ. Bộ ngắt theo tiến trình theo dõi mức tăng lỗi vượt 1 điểm phần trăm so với B0 và P95 vượt ngưỡng trong hai cửa sổ 5 phút liên tiếp, mỗi cửa sổ đủ 30 mẫu. Ngưỡng là 1.200 ms cho hybrid và 2.000 ms khi bật reranker.

### 9.3. Quay về tìm kiếm cũ

```env
SEARCH_ENGINE_MODE=legacy
SEARCH_ROLLOUT_PERCENT=0
SEARCH_RERANK_ENABLED=false
```

Khi cần quay lui đồng loạt, áp dụng đầy đủ [quy trình rollback](ROLLBACK.md) trên mọi instance và khởi động lại để nạp biến môi trường. Không cần xóa bảng Search, xóa vector hoặc phục hồi cơ sở dữ liệu. Kết quả diễn tập khớp 100/100 lượt B0. Bộ ngắt hiện hoạt động theo tiến trình, vì vậy vẫn cần giám sát toàn hệ thống khi có nhiều instance.

## 10. Kết luận và điều kiện để mở cho khách hàng

**Phạm vi đã đạt** gồm nghiên cứu các phương pháp truy xuất, xây dựng dữ liệu tiếng Việt, tích hợp backend, kiểm tra web và Android, thử Cloudflare Free có giới hạn, đo giám sát và diễn tập quay lui. Trong cấu hình đã đo, M5 giải quyết phần lớn yêu cầu về điều kiện sản phẩm. M6 cải thiện thứ tự trên tập hồi quy nhưng bổ sung độ trễ và phụ thuộc ngân sách.

| Điều kiện còn lại | Bằng chứng cần có trước khi mở rộng |
|---|---|
| Chất lượng độc lập | Khóa tập câu hỏi mới. NDCG@10 tổng thể ít nhất bằng B0, nhóm nhu cầu tăng tối thiểu 0,05 và MRR tên chính xác giảm không quá 0,02 |
| Giá trị của reranker online | So sánh M6 với M5 trên cùng ứng viên thật. Yêu cầu tăng ít nhất 0,01 NDCG@10 và kiểm tra các trường hợp nhầm loại sản phẩm |
| Hạ tầng và chi phí | Xác nhận gói Free của Neon và Aiven, đối soát ngân sách Workers AI dùng chung và kiểm tra backend chạy độc lập máy cá nhân |
| Độ trễ và độ ổn định | Đo P95 đầu cuối trên môi trường đích. Mỗi bước 9A–9F cần tối thiểu 100 truy vấn đại diện và 24 giờ quan sát trước khi tăng phạm vi |
| An toàn thương mại | Kiểm tra lại giá, quyền hiển thị, thay đổi biến thể, mua hàng và rollback trên môi trường đích |

**Quyết định hiện tại** là giữ B0 làm mặc định cho khách hàng. Khi đủ bằng chứng về chi phí và chất lượng, có thể thử M5 trước với nhóm nội bộ. Chỉ mở M6 khi phép đo trực tuyến chứng minh lợi ích và ngân sách đủ đáp ứng. Việc phát hành web và app nằm ngoài phạm vi nghiệm thu Search lần này.

## Phụ lục · Tra cứu và tái lập

- [Kế hoạch tổng thể](MASTER_PLAN.md) và [trạng thái theo phase](STATE.json).
- [Hướng dẫn dữ liệu](DATASET_GUIDE.md), [giao thức nghiên cứu](RESEARCH_PROTOCOL.md) và [hướng dẫn chạy thử](RUNBOOK.md).
- [Hướng dẫn demo](DEMO.md), [tích hợp web và Android](phases/phase-08/REPORT.md) và [nghiệm thu vận hành](phases/phase-09/REPORT.md).
- [Chính sách chi phí](FREE_TIER_BUDGET.md), [biên bản reranker](phases/phase-09/RERANKER.md) và [quy trình quay lui](ROLLBACK.md).

Các lệnh dưới đây chạy từ thư mục gốc với các gói, dữ liệu và trọng số cục bộ đã chuẩn bị. Một số snapshot và trọng số nằm ngoài Git. Lệnh diễn tập ghi lại báo cáo đo cục bộ, nên lưu bản kết quả hiện tại trước khi chạy lại.

```powershell
node search-research/verify-held.cjs
node search-research/phase8.cjs
npm --prefix search-research test
node search-research/tests/catalog.cjs --phase9
node search-research/demo.cjs --drill
```
