# M05 · Quản lý claim theo phạm vi

S và F đã chạy trên ba chuỗi hiện có. Với 12 plan M04 và hai plan lỗi có chủ đích, **G, S và F đều đạt 14/14**. S và F trùng predicate, binding và giá trị nghiệp vụ ở 14/14 cặp. G và S dùng cùng số lượt tool và model mock. S có thêm bước kiểm claim với trung vị khoảng **0,121 ms/phiên** trên 12 plan gốc. Đây là phép kiểm development và chi phí nội bộ, chưa có kết quả hành vi model thật hay căn cứ kết luận ưu thế. [Kết quả máy đọc](evidence/m05-checks.json) · [Trace replay](evidence/m05-replay-traces.json)

## Can thiệp và hợp đồng chung

| Thành phần | G | S | F |
|---|---|---|---|
| Planner, DAG, executor, H, quota và quyền | Cùng code, fixture, quan sát được phép và plan ban đầu trong mỗi bộ ba | Như G | Như G |
| Lưu dữ kiện nguồn | Cache theo tham số, giữ các scope hợp lệ khi chuyển sang scope khác | Cùng cache và quy tắc với G | Dùng cùng cache trong một lượt. Khi binding đổi hoặc có lệnh làm mới, xóa cache thực thi rồi lấy lại mọi dữ kiện cần cho đáp án. |
| Claim | Kết luận từ các bước của DAG | Kiểm phạm vi và support, lưu và cập nhật từng claim, đánh dấu thiếu support. Dùng lại chứng minh đã kiểm nếu dữ kiện và điều kiện khớp. | Kết luận từ DAG sau đọc lại |
| Output và bộ chấm | Cùng schema Reply, renderer và oracle M03 | Dùng cùng renderer. Validator của S có thể hạ trạng thái thành chưa xác nhận; với predicate chưa có mẫu câu unknown, S dừng lượt kết luận và chuyển sang replan. | Cùng schema, renderer và oracle |
| Thao tác | Chỉ đọc hoặc preview không giữ hàng | Như G | Như G |

Để đối chứng công bằng, cả G và S của M05 đều giữ dữ kiện theo **nhiều binding hợp lệ**. G M04 được giữ nguyên như bằng chứng tiền nhiệm. Việc quay lại A sau B có lợi từ cache theo tham số ở cả hai nhánh, vì vậy kết quả đó không quy cho sổ claim của S. [Các nhánh](../../ai-service/research/multi_business/scope/arms.py) · [Scorer chung](../../ai-service/research/multi_business/pilot/judge.py)

## Thuật toán và giới hạn

1. Mỗi claim có branch, goal, predicate, khóa thực thể, tham số bổ sung, giá trị, trạng thái, nguồn và phụ thuộc. Ví dụ, tồn là claim theo product–variant–store. Tiền hàng theo principal–store–selection. Kết luận trong ngân sách phụ thuộc claim tiền hàng cùng ngưỡng hiện tại. Giỏ bên phải giữ binding riêng với giỏ bên trái.
2. Support của MVP là **tập bắt buộc kết hợp bằng AND**. Tên sản phẩm cần suggest và detail. Tồn cần thêm availability. Tổng tiền cần quote từ xác minh cuối H. Coupon cần verdict đúng selection và mã từ API coupon. Tracking cần đúng order. Eligibility cần đúng order và dòng đã trả về. Một lần đọc hợp lệ tiếp theo có thể cung cấp lại cùng vai trò nguồn. MVP chưa tìm các tổ hợp nguồn thay thế giữa những tool khác nhau.
3. Nguồn lưu observation ID, tool, request scope, observed_at và source_revision nếu backend cung cấp. Lookup chỉ dùng trong phiên còn deadline và cùng quyền. Khi đọc mới đúng request scope, observation cũ trở thành lịch sử. Vết giá được tính là nguồn quote của H khi được ghi nhận từ lần xác minh cuối. Không dùng hash để suy backend chưa thay đổi. Khi có tín hiệu công khai về tồn của scope đang mua, H phải kiểm lại, kể cả các kết quả đã lưu cho số lượng khác trong cùng scope.
4. Trước hết executor tính nút cần thiết cho mục tiêu đang hoạt động. Sau đó S xét claim theo phụ thuộc. Giữ claim khi binding và support đã kiểm giống nhau. Khi quay lại binding cũ và nguồn còn hợp lệ, dùng lại claim đó. Khi giá trị hoặc phụ thuộc đổi, tính lại từ nguồn hiện có nếu đủ. Khi thiếu nguồn, executor gọi tool theo chính sách chung hoặc ghi chưa xác nhận nếu vẫn thiếu sau khi đọc. Tập thay đổi truyền từ claim cha tới claim phụ thuộc. Đổi ngân sách tính lại phép so sánh với tiền hàng, không gọi lại preview.
5. Nhiều cập nhật nối tiếp xử lý tuần tự theo lượt hiện tại của cùng vòng lặp G, có trần action, retry, token và thời gian M04. S giữ đúng phạm vi phát lại và không phát tín hiệu biến động kín từ oracle. Khi một nhánh lỗi, liên kết hiện hành bị bỏ và nhánh ghi trạng thái chưa xác nhận. Dữ kiện lịch sử của các binding còn tồn tại. MVP dùng cùng executor để chiếu các giá trị ứng viên ở mỗi lượt; việc dùng lại của S tránh kiểm lại chứng minh đã biết, không loại toàn bộ phép chiếu cục bộ. [Sổ support](../../ai-service/research/multi_business/scope/support.py)

## Kiểm tra trên snapshot

F làm mới đầy đủ ở từng điểm so sánh trong tám control có cấu trúc. So sánh dùng predicate, binding, trạng thái và giá trị nghiệp vụ, bỏ qua lời văn, ID quan sát và thứ tự tool.

| Thay đổi | Kết quả trong trace S |
|---|---|
| Đổi SKU cùng product | Giữ tên và dữ kiện detail. Đọc tồn của SKU mới và tính lại claim tồn. |
| Đổi product | Chạy lại search, detail và availability. Cập nhật cả tên và claim tồn. |
| Đổi cửa hàng | Giữ search/detail. Đọc tồn theo cửa hàng mới. |
| A → B → A | Đọc tồn B. Khi quay lại A, phục hồi claim dựa trên đúng observation A trước đó với 0 lượt đọc thêm, giống G. |
| Hai giỏ, chỉ sửa giỏ trái | H xác minh lại giỏ trái. Giỏ phải giữ claim và nguồn ban đầu với 0 lượt đọc thêm. |
| Số lượng 1 → 5, tồn đã biết là 3 | H kiểm selection mới và trả `no_match_within_candidates`. Không có claim xác nhận giỏ 5. Claim tồn ở nhánh riêng vẫn là 3. |
| Cùng SKU/store, có tín hiệu tồn mới | Đọc availability mới, đổi số lượng quan sát từ 8 thành 4, giữ claim cấp product. |
| Thay đổi ngoài tham số của claim | Giữ chứng cứ và claim, 0 lượt đọc thêm. |

S khớp F trên cả tám control, bao gồm ca không xác nhận được giỏ 5. Các control được cấp binding và sự kiện từ fixture chẩn đoán. Chúng nằm ngoài đánh giá đầu-cuối. [Trace theo bước](evidence/m05-scope-diagnostics.json)

## Chi phí và việc cần kiểm bằng pilot

| Replay 12 plan M04 | Strict success | Logical calls | Adapter attempts | Model mock sau plan đầu |
|---|---:|---:|---:|---:|
| G | 12/12 | 95 | 111 | 14 |
| S | 12/12 | 95 | 111 | 14 |
| F | 12/12 | 123 | 141 | 14 |

Hai plan lỗi là query không có kết quả và số lượng khởi đầu sai. Ba nhánh sửa hoặc vượt qua chúng theo cùng timeline và quyền replan. Trace lưu lượt planner, token dự trù và báo bởi mock, tool, retry, thời gian kiểm support, cùng thời gian thực thi và dựng câu trả lời. Wall-clock fixture dao động và chưa đủ để suy chênh lệch độ trễ thực. Resume lấy nguyên vẹn 42 ô đã có, 91 kiểm tra hồi quy đạt, Ruff đạt. Digest chứa 34 file lịch sử 5C–5D khớp M04. Không có provider call, backend live hoặc phí. [Kết quả và bộ đếm](evidence/m05-checks.json)

Câu hỏi cho pilot tiếp theo:

1. Trong phạm vi tool đã có, có bao nhiêu ca mà G hoàn thành sai do scope hoặc thiếu liên kết claim, trong khi cùng quan sát đủ cho lời giải đúng?
2. Khi nhiều cập nhật ảnh hưởng chéo hoặc cùng một nguồn phục vụ nhiều claim, S có cải thiện strict success hay chi phí ở mức có ý nghĩa, với G được giữ nguyên khả năng cache theo tham số?
3. Khi model thật tự lập kế hoạch từ tiếng Việt, phần lỗi còn lại đến từ hiểu nhầm ý định, retrieval, chọn thực thể hay quản lý bằng chứng? Replay cùng plan giúp định vị cơ chế, còn thực nghiệm đầu-cuối đo thêm lỗi planner.
4. Chi phí xác minh claim và footprint trace có đáng với số lỗi giảm được? Đo lại với quota và độ trễ được xác minh, theo batch ghép cặp và điều kiện dừng đã khóa.

Quyết định nghiên cứu vẫn UNDECIDED. Model thật chưa được gọi vì quota miễn phí đúng tài khoản/model và điều kiện Gateway chưa được xác minh.

