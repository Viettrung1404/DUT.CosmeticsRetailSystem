# Triển khai và quay lui Search

Search chạy bên trong backend. Web và app tiếp tục dùng API tìm kiếm cũ. Không triển khai dịch vụ riêng cho thư mục search-research. [Kết quả kiểm tra và điều kiện còn thiếu](phases/phase-09/REPORT.md).

## Mở theo từng bước

Dùng backend/.env.example làm mốc. Mặc định legacy 0%, ba cờ AI, lọc và rerank tắt. RRF 60, lexical 50, dense 50, reranker Top 5, timeout embedding 700 ms và rerank 800 ms. Xác minh đủ bảng, hồ sơ và độ phủ trước khi bật nhánh mới. Chỉ sau khi đối soát Workers Free, Neon, Aiven và lượng còn lại mới cấp SEARCH_FREE_VERIFIED_UTC theo ngày UTC, SEARCH_AI_FREE_ONLY=true và giới hạn ngày tối đa 4.000. Không tự động gia hạn. [Reranker online vẫn tắt](phases/phase-09/RERANKER.md).

| Bước | SEARCH_ENGINE_MODE | SEARCH_ROLLOUT_PERCENT | Phạm vi |
|---|---|---:|---|
| 9A | legacy | 0 | Toàn bộ B0, đo tỷ lệ lỗi nền |
| 9B | shadow | 5 | So sánh ngầm khi còn ngân sách, trả B0 |
| 9C | internal | 0 | Chỉ ID tài khoản xác thực trong SEARCH_INTERNAL_IDS, phân tách bằng dấu phẩy |
| 9D | hybrid | 10 | Canary |
| 9E | hybrid | 50 | Mở rộng |
| 9F | hybrid | 100 | Toàn bộ nếu đủ điều kiện |

Mỗi bước phải có ít nhất 100 truy vấn đại diện và 24 giờ theo dõi trước khi đổi cấu hình. Người vận hành ghi thời gian UTC, phiên bản, tỷ lệ lỗi B0, lưu lượng thực và tổng hợp riêng, chi phí, giá, ràng buộc, quyền hiển thị và kết quả kiểm tra mua hàng. Không tự động tăng tỷ lệ. Đặt SEARCH_BASELINE_ERROR_RATE bằng tỷ lệ 5xx B0 từ 0 đến 1. Giữ cùng phiên bản và cờ trên các replica.

Chia nhóm theo ID tài khoản hoặc phiên khách. Khi NEXT_PUBLIC_INTELLIGENT_SEARCH=true, Next chuyển phiên ẩn danh từ cookie glowup-search vào X-Session-Id. App đã gửi mã phiên cho khách. Thiếu cả ID và phiên thì dùng B0 trong rollout một phần. Không dùng header phiên để cấp quyền internal. Truy vấn preview không chạy AI.

## Quan sát và ngắt

Mỗi tiến trình tổng hợp search_window trong 5 phút có hoạt động. Theo dõi số lượt theo mode, P50/P95/P99 trong ms, cache, fallback theo nguyên nhân, tỷ lệ rỗng, 429, 5xx, số lần gọi và dự phòng Cloudflare. Bộ đếm reserved không phải Neurons thực. Đối soát dashboard toàn tài khoản. Mỗi loại thời gian lưu tối đa 10.000 mẫu gần nhất trong cửa sổ. SEARCH_MONITOR_COVERAGE=true mở truy vấn chỉ đọc mỗi giờ tính số vector hợp lệ, cũ và tổng số sản phẩm đang hoạt động. Không ghi câu tìm, cookie, token hoặc URL xác thực.

Bộ ngắt theo tiến trình theo dõi API và xử lý catalog. Khi 5xx vượt B0 hơn 0,01 hoặc P95 vượt 1.200 ms (2.000 ms khi bật reranker) trong hai cửa sổ 5 phút liên tiếp đủ 30 mẫu mỗi cửa sổ, luồng mới chuyển sang fallback giữ lọc. Cửa sổ trễ được chốt khi nhận mẫu cửa sổ kế tiếp. Bất thường giá, danh mục hoặc sản phẩm ngừng hoạt động phát hiện ở đầu ra sẽ chặn phản hồi và ngắt nhánh mới. Cạn hoặc không xác minh được ngân sách thì không gọi thêm AI. Reranker lỗi giữ thứ tự trước khi rerank. SQL vẫn lọc quyền, giá và thuộc tính đã có bằng chứng. Giám sát toàn cụm và quyết định mở lại thuộc người vận hành.

## Quay lui đồng loạt

Áp dụng trên mọi instance và khởi động lại backend để nạp biến môi trường.

```env
SEARCH_ENGINE_MODE=legacy
SEARCH_ROLLOUT_PERCENT=0
SEARCH_RERANK_ENABLED=false
SEARCH_DENSE_ENABLED=false
SEARCH_CONSTRAINTS_ENABLED=false
SEARCH_PROFILE_SYNC=false
SEARCH_PROFILE_EMBED=false
SEARCH_FREE_VERIFIED_UTC=
SEARCH_MONITOR_COVERAGE=false
```

Không xóa bảng, vector hoặc dữ liệu Recommendations. Kiểm tra lại ID, giá, thứ tự, tổng số, phân trang, lịch sử và mua hàng trên cùng snapshot. Khi cần khôi phục giao diện, đặt NEXT_PUBLIC_INTELLIGENT_SEARCH=false và build lại web.
