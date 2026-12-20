# Accounting, checkpoint và research corrections

Ledger hạch toán logical request trước dispatch, mỗi request simulator trong transport v1 tương ứng một hop adapter→backend. Timeout, 429 và retry đều tính attempts. Lặp cùng request ID là lỗi, retry dùng ID mới và retry_of chỉ về cùng operation. Simulator không dùng cache nên mỗi dispatch là miss. Budget mặc định cho physical HTTP/LLM/tokens bằng 0; hook kế toán bên ngoài được unit test bằng số giả, không thực thi kết nối. Deadline dùng monotonic clock (inject clock cho test).

Trước final, optional calls bị giới hạn ở capacity còn lại trừ reserve. Client có thể yield Basket/FinalSelection để chốt tập mandatory stock + preview và ingredient reads yêu cầu. Chỉ đúng action/target trong tập được trừ quỹ final. U20 không đủ cho hai stock + một preview sau T1. Trace giữ số dư, reserve, deadline và termination. Hết quỹ không cấp certificate vô nghiệm.

Runner nhận factory(seed) tạo agent riêng mỗi task. Config, manifest bytes, Python source runtime/research và uv.lock tham gia block hash; agent bên ngoài phải đổi agent_version khi thay implementation. SQLite PRIMARY KEY(block,task) ghi payload atomically sau mỗi task. Resume đọc record hoàn tất; nếu bị ngắt giữa task thì chạy lại task đó từ T0. JSON export bằng replace atomic. Đây là cơ chế replay offline; chưa có semantics retry cho giao dịch thật. Cùng input cho cùng kết quả logic, không yêu cầu runtime_ns giống nhau. [Runner](../../../../ai-service/research/runner.py)

## Decision log dùng cho các phase sau

1. So E với H trên cùng solver, C, rule invalidation, final gate và một lần sửa; chỉ khác policy chọn phép kiểm.
2. Thêm E-static dùng cùng score/cost và weights, đóng băng ranking tại T0, để đo lợi ích cập nhật sau observation.
3. Label cho một check là có/không giải quyết unknown hoặc đổi quyết định candidate so với outcome counterfactual trong cùng fixture. Feature chỉ từ observation công khai trước call: loại nguồn, tuổi, scope, completeness, khoảng cách stock/giá tới ngưỡng, cost. Ước lượng tần suất bucket có smoothing về prior trên development; dùng split theo family và kiểm calibration/Brier trước khóa test.
4. Trace của một policy bỏ sót actions nó không chọn. Trên synthetic, replay các actions hợp lệ từ cùng state với scheduler độc lập hoặc enumerate; báo support và propensity khi có sampling. Không học xác suất cho ô không có support từ dữ liệu quan sát đơn lẻ.
5. Scalability offline thay K và số role (ví dụ K=2/3/5, role=1/2/3), báo số tổ hợp, runtime, budget-exhausted, TSR/coverage. Demo chính vẫn hai role, top-3, một STORE.
6. Manifest đánh dấu cơ hội adaptive theo thiết kế case; báo kết quả trên cả hai tầng, sau pilot cần audit opportunity theo số action thật sự thay thế được.
7. Giữ simulated attempts, physical HTTP, algorithm runtime và network latency là bốn đại lượng riêng. Phase 3A không đo latency mạng.
8. Concord, EnvTrustBench và literature gần nhất vẫn cần xác minh sâu trước tuyên bố novelty. AEACV/E-static và các baseline nghiên cứu chưa được triển khai.
