# 03 · Kiểm chứng API qua HTTP

Backend dùng source NestJS trong workspace và PostgreSQL test đã chạy đủ 44 migrations. Các controller catalog, directory, inventory, pricing, checkout, coupon, tracking và return eligibility được gọi qua localhost. Repo đang có chỉnh sửa checkout từ trước lượt này, nên kết quả phản ánh source trong workspace lúc chạy. [HTTP request/response đã lọc](evidence/http-evidence.jsonl) · [Assertions](evidence/http-summary.json) · [Adapter Phase 3D](evidence/adapter-evidence.json)

| API | Quan sát |
| --- | --- |
| Suggest | SQL lexical fallback trả UUID, slug và name của sản phẩm active. Sản phẩm inactive vắng trong hits |
| Product detail | Ba slug active và một slug inactive trả 500. Ingredient projection chưa xác minh qua live detail |
| Store directory | List có hai STORE. Directory detail của WAREHOUSE trả 404 |
| Availability | Match productId và variantId. Cặp sai hoặc product inactive trả 404. East có row 0 và East thiếu row đều báo available 0. Kho có thể có hàng cùng lúc East báo 0. Availability không trả trường type |
| Preview | Echo store, variantId, productVariantId và quantity. 100.000đ bằng ngân sách, 100.001đ vượt ngân sách. Điểm mặc định 0. Giỏ 280.000đ trừ 5.000đ ưu đãi dòng và 10.000đ coupon cho tiền hàng 265.000đ, phí giao riêng 15.000đ |
| Coupon | A sử dụng coupon riêng của A. B và coupon hết hạn nhận `valid: false`; preview B với mã của A trả 400. Coupon validate riêng dừng ở selection và principal |
| Tracking và return | A và B có trạng thái giao và eligibility khác nhau. Tracking sai chủ trả 404. Return sai chủ trả 403, UUID vắng trả 404. Guest bị từ chối ở tracking |
| Guest checkout | Checkout khách hàng cần JWT. Guest preview riêng cần session hợp lệ và có thể báo giá giao từ online warehouse. Chọn STORE tường minh ở guest route trả 400 |
| Fault transport | Loopback server riêng phát 429 kèm Retry-After, 503 và một phản hồi trễ để kiểm tra timeout. Mỗi fault thực hiện một HTTP attempt |

Tổng tiền dùng `totalAmount - shippingFee`, đối chiếu với `subtotal - lineDiscount - couponDiscount` và tổng `cashValue` theo dòng. Preview xác minh `reservation: false` và không tạo row giữ tồn. `quoteVersion` và `calculatedAt` là metadata quan sát. Test T1 xác nhận thay đổi tồn, giá và coupon qua API trước khi khôi phục T0.

Khi tạm dừng container PostgreSQL test, `/health/live` của NestJS vẫn trả 200 và `/health/ready` trả 503. Sau khi khởi động lại container, readiness trở về 200. [Dependency health evidence](evidence/health-evidence.json)

## Mismatch và phạm vi sử dụng

**Cao, catalog detail.** HTTP kỳ vọng 200 cho sản phẩm active và 404 cho sản phẩm inactive. Actual là 500 vì query đọc `p.video_url`, còn migrations hiện có chưa tạo `products.video_url`. SQLSTATE là `42703`. Có thể gọi `Invoke-WebRequest http://127.0.0.1:3101/api/v1/customer/products/contract-serum-full` sau setup để quan sát. Đề xuất migration nghiệp vụ được duyệt riêng và chạy lại trên DB sạch. [Query catalog](../../../../backend/src/modules/products/application/services/public-catalog.service.ts#L364) · [Prisma model](../../../../backend/prisma/schema.prisma#L247)

**Session thu hồi.** Kiểm tra endpoint bảo vệ sau logout nhận 200 thay vì 401. Phase 3F cần xem kết quả session riêng với kết quả login/JWT. [Báo cáo quyền](04_security_and_isolation_report.md#kết-quả-quyền-và-session)

**STORE scope.** Raw customer preview hiện chấp nhận WAREHOUSE đang active khi kho có đủ hàng. Ví dụ fixture chỉ có hàng ở kho nhận quote 90.000đ. Adapter xác minh STORE qua directory trước khi gọi preview nên chặn kho từ bước đầu. Nếu backend cũng phải giới hạn explicit pickup vào STORE, chủ dự án cần quyết định thay đổi nghiệp vụ. [Store resolver](../../../../backend/src/modules/orders/application/services/store-resolver.service.ts#L35) · [Adapter](../../../../ai-service/app/backend_contracts.py)

HTTP attempts và p50/p95 của NestJS được tính từ thời gian phía client, gồm response parsing, trong một lần chạy tuần tự. File adapter tách HTTP thật đến NestJS, HTTP đến fault server và local refusal có 0 attempt. Những số này đo khả năng tái lập local. Số simulated request cost từ Phase 3F vẫn thuộc ledger nghiên cứu riêng.
