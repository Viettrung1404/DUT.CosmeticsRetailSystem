# Kiểm tra quyền Cloudflare

[Cập nhật kiểm thử Cloudflare và Chrome](CLOUD_RESULTS.md). Đã gọi model thật trên Workers Free. Chưa phát hành production. Những lần kiểm tra trước được giữ bên dưới.

## Xác minh lại ngày 20/12/2026 sau khi cập nhật policy

Token active. API subscriptions chuyển từ HTTP 403 (10000) sang 200. Metadata BGE-M3 và BGE Reranker Base đều trả 200. Chrome Codex P1 kết nối được qua chrome-devtools. Trang Workers plans đánh dấu Free ($0) là Current plan. Workers AI Usage hiển thị 0/10.000 Neurons tại thời điểm kiểm tra. R2 Paid là đăng ký riêng. Không dùng số liệu này cho ngày khác. Chưa gọi /ai/run hay bật production.

Nếu lỗi tái diễn, kiểm tra Billing Read và phạm vi tài khoản của policy trước khi thử lại. Kiểm tra riêng Workers plans và Usage qua phiên Chrome đã đăng nhập.

## Lịch sử trước khi sửa policy

Đã kiểm tra bằng cùng token và tài khoản của backend qua hai client HTTP. Các lần gọi đều là GET chỉ đọc. Không ghi ID tài khoản, token hoặc phản hồi thô. Có thể kiểm tra lại bằng `node search-research/diagnose-cloudflare.cjs`.

| Đường dẫn rút gọn | HTTP | Quan sát |
|---|---:|---|
| /user/tokens/verify | 200 | active |
| /accounts/…/subscriptions | 403 | 10000 Authentication error |
| /accounts/…/ai/models/search?search=bge-m3 | 200 | Tìm thấy chính xác @cf/baai/bge-m3 |
| /accounts/…/ai/models/search?search=bge-reranker-base | 200 | Tìm thấy chính xác @cf/baai/bge-reranker-base |
| /user/tokens/… của chính token | 403 | 9109, không thể đọc danh sách quyền chi tiết |

[Subscriptions](https://developers.cloudflare.com/api/resources/accounts/subresources/subscriptions/methods/get/) cần Billing Read hoặc Billing Write. [Model Search](https://developers.cloudflare.com/api/resources/ai/subresources/models/methods/list/) nhận quyền Workers AI. Token vẫn truy cập được nhóm API AI trong cùng account. Kết quả chỉ ra giới hạn quyền hiệu lực ở thao tác đọc billing. Chưa phân biệt được cấu hình token và vai trò thành viên của tài khoản.

Lần thử lại khi sửa lỗi danh mục cũng kiểm tra GraphQL Analytics cho tổng Neurons UTC của tài khoản. HTTP 200 nhưng nội dung trả lỗi not authorized for that account, không có dữ liệu. Không coi giá trị thiếu là 0. Edge đang mở đúng profile nhưng chrome-devtools không kết nối được trong thời hạn kiểm tra.

Theo [bảng giá Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/), cả Workers Free và Workers Paid đều có phân bổ 10.000 Neurons/ngày. Mức tiêu thụ dưới ngưỡng này không tự chứng minh gói Free. Không thay đổi token ứng dụng chỉ để đọc billing.

Việc kiểm tra subscriptions trước đây chặn nhầm khả năng chạy benchmark local. Không cần thêm quyền billing cho backend. Đã tách lệnh offline để tính embedding và reranking trực tiếp bằng BAAI trên máy, không chạy /ai/run, không tính phí Cloudflare. Không đổi token, quyền, gói dịch vụ hoặc biến môi trường thật.

Đọc được thông tin model không chứng minh quyền suy luận, Free tier hay số Neurons còn lại. Không cấp ngày xác minh và không bật AI online khi các dữ kiện này chưa được kiểm tra. Việc chạy production vẫn theo [ngân sách](FREE_TIER_BUDGET.md).
