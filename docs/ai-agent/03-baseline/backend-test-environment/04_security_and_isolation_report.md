# 04 · Quyền truy cập và cách ly

## Database và cấu hình

Launcher khóa URL ở `127.0.0.1:55434/glowup_readiness_test?schema=readiness_ai_contract_v1` và kiểm tra role `glowup_test`. Trước thao tác DB, launcher kiểm tra project/service Docker, health, cổng loopback, named volume và so `system_identifier` lấy trong container với giá trị truy vấn từ TCP. Dấu vân tay của cluster được lưu trong evidence. Reset dừng API trước khi drop đúng schema này. Có PostgreSQL ở cổng 5432 trên máy. Harness chỉ truy cập PostgreSQL ở cổng 55434. [Evidence DB](evidence/database-isolation.json)

Tiến trình API và Prisma CLI dùng danh sách biến hệ thống cho phép, cwd chuyên biệt và thông số test. Harness từ chối file .env trong cwd test hoặc thư mục Prisma. Kho bí mật local `backend/.env.test` được Git ignore. App giữ JWT guard, permission guard, validation pipes và response envelope của backend. Bộ lọc ingress local chỉ mở các route thực phục vụ health, auth và contract reads. Thay đổi stock, price và coupon chạy qua launcher có DB guard.

## Tích hợp

| Dependency | Cách ly trong lần chạy |
| --- | --- |
| GHN, Ahamove, SePay và các gateway online | Cấu hình credential trống hoặc feature tắt. Ingress chỉ phục vụ route được allowlist |
| SMTP, email, SMS, notification, Firebase và webhook | Không mang credential từ host. Delivery flags tắt và scheduler báo 0 job |
| Storage S3 và upload | Không cấu hình bucket/credential, route upload nằm ngoài allowlist |
| Redis Upstash | Thay dependency bằng cấu hình unavailable để dùng throttle/cache in-process. Container Redis riêng khỏe nhưng nằm ngoài đường dữ liệu API trong phép đo |
| OpenSearch, Cloudflare embedding, OAuth | Không nạp credential hoặc endpoint cloud. Search provider unavailable, dùng lexical fallback PostgreSQL |
| Các kết nối Node TCP | Preload chặn gọi `Socket.connect` trước khi thử kết nối. SQL qua Prisma native engine dùng URL đã xác minh |

HTTP suite quan sát 0 lần thử socket bị guard chặn và giữ nguyên số order, reservation, shipping quote, coupon usage, payment, outbox và email. Nó có tạo phiên đăng nhập synthetic. Docker tải image hạ tầng, còn backend contract traffic chỉ chạy loopback. Không có lời gọi carrier, payment, embedding hoặc email thật quan sát được trong lần kiểm thử và không tạo cloud resource có billing. Evidence ứng dụng và DB áp dụng cho suite đã chạy. [Evidence API](evidence/http-summary.json) · [Readiness runtime](evidence/server-isolation.json)

## Kết quả quyền và session

- Guest, bearer sai và bearer hết hạn bị từ chối ở protected route. Khách A và B đăng nhập độc lập và đọc được dữ liệu thuộc phiên tương ứng.
- Truy cập chéo không trả đối tượng đơn, shipment hoặc danh tính khách. Tracking trả 404 với cả sai chủ lẫn UUID không có. Return eligibility trả 403 sai chủ và 404 khi không tìm thấy, nên khác biệt status bộc lộ sự tồn tại của đơn ở mức metadata. Mức **trung bình**. Quyết định thống nhất denial cần chủ dự án phê duyệt. [Service tracking](../../../../backend/src/modules/customer-commerce/application/tracking.service.ts) · [Service RMA](../../../../backend/src/modules/returns/application/services/rma-eligibility.service.ts)
- **Mức cao nếu yêu cầu thu hồi tức thì.** Sau logout, một kiểm tra protected route bằng phiên vừa thu hồi trả HTTP 200, kỳ vọng 401. Guard lưu session hợp lệ trong bộ nhớ 15 giây theo source. Đề xuất chủ dự án xem xét quy tắc invalidation khi logout hoặc cơ chế kiểm tra phiên phù hợp với yêu cầu thu hồi. [JWT guard](../../../../backend/src/core/guards/jwt-auth.guard.ts#L99) · [Logout](../../../../backend/src/modules/auth/application/use-cases/logout.use-case.ts)
