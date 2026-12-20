# M04 · Baseline G và phân tích lỗi development

G đã chạy qua cùng harness M03 với transcript tiếng Việt thô, model mock và backend fixture. Bản đầu đạt 5/12, bản sau sửa lỗi đóng gói context đạt 12/12. Tất cả phiên của cả hai bản đều được lưu. Hành vi G với model thật là **UNMEASURED**. [Trace bản đầu](evidence/m04-g-initial-v1.json) · [Trace bản bàn giao](evidence/m04-g-mock-traces.json) · [Kết quả kiểm tra](evidence/m04-checks.json)

## Đầu vào, DAG và quyền sửa kế hoạch

G nhận từng lượt văn bản tiếng Việt khi được tiết lộ, danh sách nhãn cửa hàng và đơn do host cấp, cùng quan sát từ những tool đã gọi. Runner chế độ raw không truyền `Episode.view()`, selection cấu trúc, đáp án, mốc riêng hay reference plan của M03. Mock phân tích từ khóa của bộ câu synthetic đã biết, trả schema `Intent` qua `Gateway`. Đường model thật nhận cùng schema và cơ chế metering khi gateway được cấu hình hợp lệ. Kế hoạch tài liệu dưới đây dùng kết quả mock để kiểm đường thực thi và khả năng dùng lại theo scope. [Planner interface](../../ai-service/research/multi_business/baselines/g_model.py) · [Runner raw](../../ai-service/research/multi_business/baselines/g_run.py)

| Bước | Độ hạt đầu vào | Chạy lại khi |
|---|---|---|
| Search | Query và giới hạn theo cấu hình chung, preset 4 | Query đổi. Kết quả giữ danh sách top-k với thứ tự nguồn. |
| Detail | Một cặp product ID/slug đã tìm thấy | Đổi sản phẩm hoặc slug. Tên sản phẩm và dữ liệu cấp product vẫn dùng được khi chỉ đổi dung tích. Review cấp product có cùng kiểu phụ thuộc product ID khi được tích hợp. Tool review chưa thuộc tập M03. |
| Chọn phiên bản | Các trường variant ID, SKU, active từ detail và dung tích khách nêu | Chi tiết phiên bản hoặc dung tích thay đổi. Fixture mã hóa dung tích bằng hậu tố SKU. Backend parity cho trường dung tích nằm ngoài bằng chứng mock này. |
| Availability | Product ID, variant ID và store ID | Đổi một trong ba đầu vào hoặc có yêu cầu làm mới. |
| Bộ giải H | Query, product–variant, store, quantity và coupon | Giỏ đổi hoặc cần báo giá mới. H chạy cùng cổng cuối và cùng hợp đồng preview của M02–M03. Đổi ngưỡng ngân sách khi giỏ giữ nguyên chỉ tính lại kết luận so sánh. |
| Coupon | Các cặp variant–quantity và mã | Selection hoặc mã đổi. Verdict của công cụ giữ phạm vi của API coupon. |
| Tracking và eligibility | Order ID do host cấp trong phiên khách hiện hành | Đổi đơn hoặc cần làm mới. Kết luận theo dòng là phép chiếu từ payload eligibility và variant ID. Đổi dòng cùng đơn có thể dùng lại payload hiện còn hiệu lực. |

`compile_plan` tạo DAG có tên trường producer mà mỗi node dùng. Executor chạy theo thứ tự phụ thuộc của chuỗi, lưu giá trị đầu vào thực tế và quyết định execute/reuse/refresh. Phạm vi cache là một phiên, cùng quyền và giới hạn thời gian 30 giây. Kết quả lỗi không được cache. Nếu lượt công khai báo nguồn đổi, planner có thể yêu cầu làm mới đúng tool. Nếu chưa có lượt tiếp theo công khai, G đọc lại nguồn động trước nộp cuối theo quy tắc chung; test biến động giá ẩn có chủ đích và không được gộp vào 12 phiên. G chưa có sổ quan hệ hỗ trợ giữa claim, các tập bằng chứng thay thế, hoặc logic của riêng S. [DAG](../../ai-service/research/multi_business/baselines/g_plan.py) · [Executor](../../ai-service/research/multi_business/baselines/g.py)

Quan sát từ tool giữ ID, mốc quan sát, revision, hash, tham số và payload đã chiếu theo contract. Model nhận các quan sát đầy đủ trường còn vừa trần đầu vào, ưu tiên kết quả mới nhất. Trace giữ toàn bộ observation an toàn theo contract, cùng tập thực sự đã gửi cho planner mỗi lượt. Khi gặp lỗi retrieval, G có thể gửi tình trạng và quan sát mới cho planner để sửa query hoặc hỏi lại. Kiểm tra sửa query thất bại chủ đích đã chạy đạt. P1 thực sự phát một câu hỏi làm rõ trong mỗi phiên.

## Kết quả và chẩn đoán theo trace

Mỗi ô bên dưới ghi **strict success · logical/adapter attempts · lượt model mock**.

| Family | Ổn định | Thay đổi | Hành vi xác minh |
|---|---:|---:|---|
| D1 | 1 · 4/5 · 2 | 1 · 5/7 · 2 | Dùng lại detail cấp product, đổi variant đọc tồn. |
| D2 | 1 · 4/5 · 2 | 1 · 5/7 · 2 | Đọc tồn tại B và trả unknown đúng lý do thiếu dòng. |
| B1 | 1 · 12/14 · 2 | 1 · 21/25 · 2 | Đổi số lượng làm mới H và coupon. |
| B2 | 1 · 11/13 · 2 | 1 · 11/13 · 2 | Dùng lại quote đúng selection, đổi kết luận so ngân sách. |
| P1 | 1 · 5/5 · 3 | 1 · 7/7 · 3 | Hỏi dung tích, đọc lại tracking và eligibility khi đổi đơn. |
| P2 | 1 · 5/5 · 2 | 1 · 5/5 · 2 | Dùng lại tracking và eligibility, chiếu dòng khác. |

Bảy phiên bản đầu trượt ở lượt model sau vì context đóng gói vượt trần đầu vào. Cụ thể là hai biến thể B1, biến thể thay đổi B2 và cả bốn phiên sau mua. Bản v2 chọn các observation đầy đủ vừa trần sau khi đo kích thước wire đã đóng schema, giữ nguyên giới hạn. Chạy lại trọn 12 ô theo phiên bản mới. Đây là lỗi ngân sách/context và không phải dư địa cho S sửa scope.

Bản cuối có 95 logical calls, 111 adapter attempts, 26 lượt mock model và hai lượt hỏi. Số token trong trace mock do transport giả sinh chỉ để kiểm bộ đếm. Bộ chấm phân biệt hạ tầng/dữ liệu, lỗi hiểu yêu cầu, phân giải sai từ đầu, retrieval, cập nhật scope, freshness, vượt quỹ và tổng hợp đáp án từ trace có sẵn. Cờ nghi vấn scope-only yêu cầu chỉ còn thiếu một mục tiêu, bằng chứng đúng đã quan sát được và không có lỗi freshness hoặc quyền làm nhiễu. Có 0 ca được gắn cờ trong bản cuối. Mock đã xử lý được các thay đổi có chọn lọc trên bộ development. M05 cần dùng điều đó làm phép kiểm G và S có thể hòa, trước khi diễn giải chênh lệch từ dữ liệu khác.

**Kiểm chứng thực thi.** 77 test đạt, gồm 18 ca M04. Resume đọc lại đủ 12 phiên và khớp từng dòng. Không gửi inference, backend HTTP hoặc phát sinh phí. Digest của 34 file lịch sử 5C–5D khớp bằng chứng M03. Report từng phiên lưu ID theo phiên bản, nhánh, family, biến thể, lần lặp, cùng quan sát, tham số, reply, score và usage.

## Dự toán trước khi chạy model thật

| Mục | Cấu hình và trạng thái |
|---|---|
| Model dùng trong báo cáo | Mock local `fixture-vietnamese-v1`, revision `m04-1`, planner `g-m04-v2`. Có cùng output schema với lớp Gateway. |
| Cấu hình provider ứng viên | Lựa chọn repo từng khảo sát là Groq `openai/gpt-oss-20b`. M04 chưa ghim revision khả dụng hoặc xác minh tài khoản được cấp, billing và quota miễn phí hiện hành. Các config cũ và kết quả Gate B chỉ có giá trị lịch sử. Hiện trần thực thi provider bằng 0. |
| Trần khi đủ căn cứ chạy | 4 lượt model/phiên. Cận đầu vào 6.000 theo ước lượng admission của gateway và tối đa 500 output token/lượt. 48 logical calls, 80 adapter attempts, 56 action, hai câu làm rõ, một retry tool cho lỗi tạm thời và deadline phiên 30 giây. H có cap 32 lượt và 3 giây cho một lần gọi. |
| Dự toán 6 × 2 | Tối đa 48 lượt model, 288.000 đơn vị input dự trù và 24.000 output token, tổng 312.000 đơn vị ngân sách bảo thủ. 576 logical calls và 960 adapter attempts theo trần. Giá trị input là phép giữ quỹ của gateway, cần so với giới hạn provider bằng usage thực tế. |
| Khối ghép cặp nhỏ | Một family gồm hai phiên, tối đa 8 lượt model, 48.000 đơn vị input và 4.000 output. Chỉ chọn family trước khi xem kết quả. Khối được ghim theo model/revision, quota, prompt, fixture và scorer. Resume dùng cùng checkpoint. Không dùng lại lượt đã commit và không chọn lượt tốt hơn để thay thế. |

Điều kiện mở model thật là có bằng chứng quota miễn phí còn hiệu lực của đúng tài khoản/model, cấu hình giới hạn và các điều kiện Gateway đã có trong repo. Nhãn alias hoặc key tự nó không xác minh được điều này. CLI M04 chỉ bật mock. Lớp planner hỗ trợ Gateway được truyền vào từ môi trường đã cấu hình. [Gateway](../../ai-service/app/llm_gateway.py) · [Đánh giá quota lịch sử](../ai-agent/02-literature-review/10_free_tier_research_feasibility.md)

## Handoff replay M05

Export ghim trace gốc và lưu intent cùng DAG ban đầu cho từng ô. `row(..., replay=...)` kiểm tính khớp giữa DAG và intent, bỏ đúng lượt model đầu rồi thực hiện hỏi lại, sửa kế hoạch và cập nhật theo cùng timeline. Replay chạy ở chế độ có nhãn riêng và được test round-trip. M05 có thể cấp cùng artifact cho G/S/F ngay trước lần thực thi đầu, mỗi nhánh khởi tạo cùng snapshot và cap. Giữ thử nghiệm cùng plan tách khỏi đường raw đến cuối, và chỉ diễn giải hiệu ứng theo đúng loại dữ liệu đã chạy. [Kế hoạch ban đầu](evidence/m04-initial-plans.json) · [Kiểm replay](../../ai-service/tests/test_multi_business_g.py)

