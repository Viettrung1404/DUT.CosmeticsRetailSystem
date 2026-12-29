# Kiểm soát chi phí

[Cập nhật Phase 09](phases/phase-09/RERANKER.md) xác nhận Workers Free và số liệu dự phòng mới nhất. Dùng Top 5. Phần dưới đây lưu thiết kế và lịch sử ban đầu với Top 10.

Giữ SEARCH_AI_FREE_ONLY=true. Backend chỉ cho phép gọi AI khi có tài khoản, token, trần ngày hợp lệ và SEARCH_FREE_VERIFIED_UTC đúng ngày UTC dạng YYYY-MM-DD. Đây là xác nhận vận hành thủ công theo ngày. Không đặt ngày tự động. API kiểm tra subscription đã trả HTTP 403 nên chưa có xác nhận cho lần chạy này. [Chẩn đoán quyền](CLOUDFLARE_403.md) tách riêng quyền billing và quyền xem model. Runner offline không dùng quota.

Trước khi cấp ngày, xác minh tài khoản Workers đang ở Free, còn số Neurons sau khi dành đủ cho Recommendations và các ứng dụng khác. Xác minh Neon và Aiven không dùng trial hoặc gói tính tiền. Không nhập thông tin thanh toán. Đặt SEARCH_AI_DAILY_NEURON_LIMIT theo số còn an toàn, tối đa 4.000. Không bảo đảm chi phí chỉ dựa trên biến môi trường. Kiểm tra lại [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/), [reranker](https://developers.cloudflare.com/workers-ai/models/bge-reranker-base/), [Neon](https://neon.com/docs/introduction/plans) và [Aiven](https://aiven.io/pricing/opensearch).

Bảng product_search_budget dùng khóa ngày UTC và task. Giữ chỗ giao dịch cho tổng và từng nhánh trước khi gọi. Dùng 15 đơn vị dự phòng cho mỗi embedding hoặc mỗi context. Đây là dự toán, không phải số đo của nhà cung cấp. Trần query 1.500, profile 500, rerank 2.000. Với Top 10 đủ context, tối đa 13 lần rerank chưa cache mỗi ngày theo dự toán hiện tại. Profile tối đa 33 sản phẩm/ngày. Không tăng trần theo suy đoán. Bảng này chỉ theo dõi Search. Cơ chế Recommendations cũ vẫn có ngân sách riêng, cần đối soát tổng thực tế trong dashboard.

Cache trong tiến trình lưu tối đa 500 mục trong 5 phút, khóa theo model và payload. Không retry trong request tương tác. Khi gặp lỗi, ngừng gọi trong 60 giây trên instance đó. Khi quota không rõ, giữ tắt các nhánh AI. Tắt cả job nếu việc kiểm tra quota hoặc dung lượng không khả dụng.
