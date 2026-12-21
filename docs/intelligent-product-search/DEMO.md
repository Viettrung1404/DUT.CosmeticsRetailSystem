# Demo tìm kiếm GlowUp trên máy

**Bản tích hợp Phase 08** chạy [Next.js](http://127.0.0.1:4281/search) và Expo Go trên Android với API cục bộ cổng 4280. [Hướng dẫn chạy, ảnh Android và số liệu](phases/phase-08/REPORT.md). Phần bên dưới mô tả bản demo Expo Web trước đó.

[Phase 01 đạt kiểm tra OpenSearch](phases/phase-01/REPORT.md). [Phase 02 đạt nghiệm thu dữ liệu development với hai bộ nhãn có AI hỗ trợ](phases/phase-02/REPORT.md).

[Phase 03 · Vector](phases/phase-03/REPORT.md), [Phase 04 · RRF](phases/phase-04/REPORT.md) và [Phase 05 · Ràng buộc](phases/phase-05/REPORT.md) đã đạt tiêu chí trên tập phát triển cục bộ. Giữ legacy cho production.

[Phase 06 · Reranker](phases/phase-06/REPORT.md) và [Phase 07 · Đánh giá](phases/phase-07/REPORT.md) đã hoàn thành kiểm thử Top 5 trên Workers Free và đánh giá 150 câu held-out do AI chấm. Chưa đạt ngưỡng phát hành do MRR nhóm tên chính xác giảm 0,05. Cấu hình dùng thử thuộc tính mới qua SEARCH_VERIFIED_FRAGRANCE chỉ áp dụng khi bật riêng.

[Cập nhật kiểm thử Cloudflare và Chrome](CLOUD_RESULTS.md). Đã gọi model thật trên Workers Free. Chưa phát hành production. Những lần kiểm tra trước được giữ bên dưới.

| Giao diện | Địa chỉ |
|---|---|
| Trang tìm kiếm Next.js | [Mở web](http://127.0.0.1:4181/search) |
| SearchScreen của app qua Expo Web | [Mở app trong khung điện thoại](http://127.0.0.1:4180/app) |
| Expo Web toàn màn hình | [Mở màn hình tìm kiếm](http://127.0.0.1:4180/search) |
| Kiểm tra API local | [Trạng thái](http://127.0.0.1:4180/api/v1/health) |

## Cách trình diễn

1. Chọn “Serum cấp ẩm da khô dưới 200k” trên cả hai giao diện. Kiểm tra tên, loại và giá sản phẩm.
2. Đổi thành “Sữa rửa mặt da dầu dưới 200k”. Chọn giá tăng dần rồi giảm ngân sách trong bộ lọc. Đối chiếu với kết quả lúc đầu.
3. Chọn “Kem chống nắng nhẹ mặt, không nâng tone, phù hợp da dầu, giá sinh viên”. Thử thêm “dưới 200k”. Một truy vấn có thể rỗng nếu không đủ bằng chứng cho điều kiện bắt buộc. Giá sinh viên áp trần 200.000₫. Thay cụm đó bằng “tối đa 500k” để xem sản phẩm Anessa 475.000₫. Thử “mua lốp xe tải” để kiểm tra trạng thái rỗng.
4. Tự nhập thêm câu khác và nhấn Enter. Model tính vector cho câu mới. Tối đa 64 truy vấn gần đây được lưu trong bộ nhớ tiến trình. App có lịch sử riêng ở trình duyệt.

## Kết quả đã kiểm tra

Xem [đối chiếu ngân sách, truy vấn ngoài catalog và kiểm tra HTTP](BUDGET_RESULTS.md). Màn hình app chạy trên Expo Web. Đã export bundle Android và iOS riêng với cờ demo tắt.

## Trạng thái theo kế hoạch

| Phase | Đã có cho demo | Điều kiện còn thiếu để nghiệm thu |
|---|---|---|
| 00–01 | Khảo sát, sửa truy vấn OpenSearch, baseline | Đã kiểm tra CRUD OpenSearch cô lập. Theo dõi hạn mức trước khi chạy online |
| 02–03 | 350 hồ sơ, ảnh, giá, BGE-M3 local | Đã xử lý 111 cặp V1. Kiểm tra vector và ANN trên môi trường đích |
| 04–05 | RRF, lọc danh mục, giá, phủ định | Mở rộng kiểm tra từ đa nghĩa, dạng sản phẩm và nhu cầu chưa được gán nhãn |
| 06 | BGE reranker base chạy local cho tối đa 10 ứng viên | Cloudflare online miễn phí, đo timeout và chi phí |
| 07 | [100 câu development](LOCAL_RESULTS.md) | Đã đánh giá held-out bằng AI. Còn lỗi MRR theo tên và p95 trực tuyến |
| 08 | Next.js và Expo Go Android đã qua kiểm tra cục bộ | Chưa kiểm tra iOS và giao dịch trên môi trường triển khai |
| 09 | Cờ tách riêng cho demo. Tìm kiếm mặc định giữ nguyên | Đủ điều kiện chất lượng và chi phí trước khi canary, theo dõi và rollback |

## Cách chạy lại

Tại thư mục gốc chạy `npm --prefix search-research run demo`. Đợi dòng `Demo ready` và Next.js sẵn sàng. Nhấn Ctrl+C trong terminal chạy lệnh để dừng. Đóng tab không giải phóng GPU. Khi thay đổi app, chạy `node search-research/start-demo.cjs --build-app` để tạo lại bản Expo. Khi demo đang chạy, kiểm tra bằng `npm --prefix search-research run test:demo`.

Máy này đã có model trong `.tmp/search-models` và dữ liệu trong `search-research/runs/category-dev-v1`. Các tệp lớn nằm ngoài Git. Xem cách chuẩn bị model và thực nghiệm (`search-research/README.md`, chỉ có ở máy nghiên cứu). Bản demo cần profiles.json và cards.json có cùng mã sản phẩm. Tạo cards.json một lần bằng `node search-research/demo-cards.cjs` từ dữ liệu công khai qua giao dịch chỉ đọc. Không ghi đè snapshot cũ. Vector sản phẩm được tạo tự động theo nội dung profiles.json.

## Giới hạn

Đây là bản demo chức năng tìm kiếm trên máy. API gọi controller và dịch vụ catalog của dự án trên PGlite từ bản chụp. BM25 chạy trong bộ nhớ trên tên, thương hiệu và danh mục. Nhánh vector dùng cosine trên toàn bộ bản chụp, dùng lại mã RRF, điều kiện và xếp hạng trong dự án. Kết quả có thể khác benchmark dùng OpenSearch. Không dùng số đo ở demo để nghiệm thu hiệu năng production.

Hai cổng chỉ lắng nghe tại 127.0.0.1. Không cần mở ai-service, chạy worker nghiệp vụ hoặc deploy thêm dịch vụ. Ảnh dùng URL công khai của catalog. Các luồng đăng nhập, giỏ hàng, thanh toán và thay đổi dữ liệu nằm ngoài phạm vi demo. Không có gọi suy luận Cloudflare. Không thay đổi .env và không bật tính năng cho khách hàng.
