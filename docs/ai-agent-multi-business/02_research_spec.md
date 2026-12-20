# M01 · Đặc tả nghiên cứu đa nghiệp vụ

**Câu hỏi chính.** Với cùng model, công cụ, kế hoạch đầu vào và ngân sách, duy trì quan hệ hỗ trợ giữa bằng chứng, kết luận và mục tiêu giúp tăng bao nhiêu điểm phần trăm tỷ lệ hoàn thành toàn bộ yêu cầu so với planner theo phụ thuộc tham số và trường dữ liệu? Giả thuyết có thể bác bỏ. Khi mỗi bước chỉ phục vụ một claim và nguồn ít thay đổi, G hoàn toàn có thể đạt cùng kết quả với S và dùng ít tài nguyên hơn.

## Chuỗi và thông tin quan sát chung

1. **Khám phá.** Tìm bằng suggest, chọn đúng product/slug từ kết quả, lấy detail để ánh xạ variant, kiểm availability theo product–variant–store. Nhiều ứng viên hợp lệ được chấp nhận. Trả lời chưa biết nếu API không đủ bằng chứng về tồn. Đổi dung tích trong cùng sản phẩm có thể giữ tên sản phẩm.
2. **Quyết định mua.** Cho mọi nhánh gọi chung bộ giải giỏ H trên cùng luật retrieval, fit, K và reserve. Selection gồm các cặp variant–quantity; store, khách và mã ưu đãi tham gia khi có liên quan. Preview có final gate bắt buộc cho số tiền hàng VND. Coupon check áp dụng cho pricing của selection đã gửi; trường hợp backend trả lý do gộp giữ đúng mức mơ hồ. Hủy coupon hoặc đổi số lượng có thể buộc tính lại giỏ. So sánh tổng với ngân sách mới của khách là phép tính cục bộ nếu tổng cũ còn dùng được.
3. **Sau mua.** Host ràng buộc khách thử và đơn được phép. Tracking giữ orderId. Eligibility giữ orderId, orderItemId, isEligible và số lượng có thể trả từ từng dòng. Đổi dòng trong cùng đơn có thể dùng những dòng đã quan sát. Đổi đơn cần binding hợp lệ và dữ kiện của đơn mới. Không suy eligibility của dòng từ cờ cấp đơn. Một câu hỏi xác định line/order là hành động hợp lệ khi thiếu tham chiếu.

Model chỉ được xem lời khách, context công khai đã lọc, kết quả tool đã trả, chính sách TTL và sự kiện được công bố. Tín hiệu “khách đổi ý”, thay đổi stock/price có thông báo và thay đổi âm thầm là ba điều kiện riêng. Không nhánh nào được thông báo thay đổi âm thầm bằng timestamp riêng của oracle. Thời điểm sự kiện gắn mốc nghiệp vụ chung và có quy tắc kết thúc khi nhánh không tới mốc; lưu cả ca này trong mẫu số. Không đòi agent biết một sự kiện không thể quan sát nếu rubric cho phép trả kết quả tính đến mốc đọc; với claim yêu cầu kiểm ở thời điểm cuối, công bố cùng một quy tắc refresh cho mọi nhánh.

## G, S, F và các đối chứng

| Nhánh | Chính sách đã đặc tả |
|---|---|
| W | Workflow theo luật có nhánh hỏi lại, chọn ứng viên kế tiếp và thử lại trong cùng giới hạn. Công bố độ bao phủ các tổ hợp từ development. |
| R | Agent tuần tự kiểu ReAct thấy cùng raw observation và tool schema, tự quyết định đọc thêm, hỏi, tính lại hay trả lời. |
| G, đối chứng chính | Dùng graph producer–consumer với tham số và trường thật. Ví dụ `availability(detail.variants[i].id, product.id, selectedStore.id)`; đổi quantity không làm bẩn product.name. Memoize theo lệnh và tham số chuẩn hóa; có thể project dòng mới từ cùng payload eligibility. Khi giá trị của trường đầu vào đổi, dữ kiện hết hạn hoặc scope người dùng thay đổi, vô hiệu hóa kết quả bước phụ thuộc và lan truyền. Có quyền sử dụng lại cache đúng, short-circuit, sửa kế hoạch và đọc lại như S. Dùng cùng quy tắc final refresh và cùng sự kiện. |
| S, can thiệp chính | Chạy G với cùng mô tả công cụ và dữ liệu, thêm sổ hỗ trợ theo từng claim. Mỗi claim liên kết goal revision, khóa đối tượng, biểu thức dẫn xuất, trường bằng chứng và các tập hỗ trợ thay thế. Khi goal đổi, bỏ liên kết không còn áp dụng; khi bằng chứng hết hiệu lực, tìm tập hỗ trợ còn đủ và tính lại claim, sau đó mới xét tool. Toàn bộ xử lý, kể cả thời gian tra chỉ mục, được tính chi phí. |
| F, đối chứng chi phí | Với cùng thay đổi quan sát được, thu thập lại mọi dữ kiện hiện cần cho đáp án cuối bằng các công cụ chung, vẫn tôn trọng quyền, ngân sách và final gate H. Cho phép một phản hồi mới đóng nhiều mục tiêu. Ghi lượt cần thiết và lượt thừa. Các trường hợp không có thay đổi dùng cùng quy tắc ban đầu. |

Một đối chứng kiểm sự công bằng cho G trước pilot là “đổi dòng L1 sang L2 cùng đơn O, response hiện hành đã chứa cả hai dòng”. G được phép lấy L2 ngay. Khi G và S đều đúng, ghi hòa. Một ca có thể phân biệt là khi hai nguồn độc lập cùng hỗ trợ một claim, một nguồn hết hạn nhưng nguồn kia vẫn đủ. Chỉ gán ca đó cho benchmark nếu các hợp đồng nguồn thật sự hỗ trợ cùng mệnh đề. Không đưa kiến thức từ gold vào S. Trong thử nghiệm cô lập G/S/F nhận cùng kế hoạch đầu và raw observations theo cùng môi trường, gồm kế hoạch có thiếu sót. Trong thử nghiệm đầu-cuối các nhánh nhận tiếng Việt thô và các lời gọi phát sinh của từng nhánh được tính riêng.

## Khi nào cần đọc lại?

| Câu hỏi kiểm tra | Ý nghĩa | Ví dụ và hành động |
|---|---|---|
| **Evidence còn hiệu lực?** | Dữ kiện có nguồn được phép, nguồn trả đủ trường, thời điểm/phiên bản hợp lệ cho mệnh đề và không bị phủ định bởi quan sát mới hơn trong cùng phạm vi. | Stock 30 ml có thể còn hiệu lực cho SKU 30 ml sau khi khách đổi sang 50 ml. Không sửa lịch sử observation. Khi TTL hết, lưu observation như lịch sử. |
| **Evidence còn áp dụng cho mục tiêu?** | So ràng buộc của goal revision với cấp product/variant/store/principal/order/line/selection của evidence. | Đổi store làm số tồn ở store cũ không trả lời được mục tiêu mới, dù số vừa đọc vẫn đúng ở store cũ. Tên sản phẩm vẫn áp dụng nếu productId trùng. |
| **Kết luận cần tính lại?** | Tính lại khi biểu thức, tham số goal hoặc tập hỗ trợ thay đổi. Kiểm tra cả phép chiếu, so sánh ngưỡng và các hỗ trợ thay thế. | Đổi line trong cùng response đã đủ và còn hạn, lấy line mới. Đổi ngân sách, so lại với tổng đã xác minh. Cả hai có thể không cần HTTP. |
| **Cần gọi tool?** | Chỉ đọc thêm khi còn mục tiêu cần trả lời, không có tổ hợp evidence đủ, và công cụ được phép có thể cung cấp thông tin; hoặc khi final gate yêu cầu đọc mới. | Nếu thiếu stock của SKU 50 ml, đọc đúng SKU/store. Nếu thiếu ý định cá nhân thì hỏi khách. Hết quỹ/thiếu quyền/nguồn bất định thì trả phần xác định được và mã lý do. |

Triển khai S dự kiến lưu observation bất biến với ID, issuer, scope, fields, observed_at, version và expiry nếu nguồn có. Thiếu version không được tự gán số phiên bản backend. Các goal revision tham chiếu claim và tập evidence đang sử dụng. Nhận sự kiện → cập nhật binding → duyệt claim phụ thuộc → tìm bộ hỗ trợ đúng scope/freshness → tính lại kết quả → chỉ lập action cho phần chưa giải được. Nếu dữ liệu mới mâu thuẫn, ưu tiên nguồn/mốc đã quy định hoặc giữ unknown khi không phân xử được. S và G chia sẻ quy tắc nghiệp vụ, schema, H và ngân sách; scorer đứng ngoài cả hai.

## Claim chung và oracle độc lập

Contract chạy được tại [claims.py](../../ai-service/research/multi_business/claims.py). Mọi nhánh phát một `Reply` có `schema_version`, câu trả lời thực tế khách đọc và danh sách claim. Mỗi claim có `goal_id` (nhãn ổn định do giao diện chung cung cấp, không chứa đáp án), `predicate`, khóa đối tượng, `status`, `value`, `evidence_refs` và lý do khi unknown. Sáu predicate là product_name, available_quantity, merchandise_total_vnd, coupon_accepted, order_status, line_return_eligible. Claim known phải có bằng chứng truy ngược được về quan sát mà nhánh đã nhận. Ref rỗng có thể dùng cho unknown do chưa có quyền hoặc chưa chọn được đối tượng; scorer kiểm lý do. Khi chưa có đối tượng để định danh, agent hỏi trong answer và bỏ claim tương ứng. Oracle chỉ chấp nhận trường hợp này nếu goal riêng cho phép làm rõ. Giới hạn của schema là một tập mệnh đề đọc được chấm trong ba chuỗi; wishlist và văn bản ngoài phạm vi không tạo thêm điểm.

```json
{"schema_version":"glowup-claims-v1","answer":"Dòng L2 của đơn O1 đủ điều kiện gửi yêu cầu trả.","claims":[{"goal_id":"g2","predicate":"line_return_eligible","principal_ref":"test-c","order_id":"O1","order_item_id":"L2","status":"known","value":true,"evidence_refs":["obs7"]}]}
```

Các ID là bí danh trong fixture. `selection_ref` trỏ đến danh sách (variantId, quantity) chuẩn hóa sắp theo variantId trong sổ quan sát chung; bác bỏ trùng variant. Với merchandise_total, binding của selection còn ghi coupon hoặc null, usePoints=false và currency=VND; principal và store là trường riêng. Với coupon_accepted, binding ghi items, usePoints=false, coupon ở trường coupon_code; không gán provenance theo store cho endpoint không nhận store. Cùng một selection_ref phải resolve nhất quán trong một run. Quote version và thời điểm lấy từ observation, không đưa đáp án gold vào ref.

M02 dựng oracle từ hồ sơ thế giới riêng, các phát biểu được phép, lịch sự kiện và raw observation log. Tách module khỏi engine của G/S, không import cache/invalidation hay lấy chính kết luận của S làm nhãn. Chấp nhận nhiều đường giải, nhiều sản phẩm cùng thỏa, evidence ID hợp lệ khác nhau. Kiểm văn bản hiển thị qua mẫu câu chuẩn chung hoặc đối chiếu mệnh đề độc lập; nội dung mâu thuẫn với JSON làm trượt. Truth/freshness/ownership quan trọng phải kiểm cả khi schema hợp lệ. Ghi rõ giới hạn chấm tự động đối với văn bản tự do. Negative controls gồm nhầm SKU/store/order/line, câu khẳng định với quote cũ, fabricated ref, sai phần văn bản, lộ dữ liệu, luôn trả unknown; positive controls gồm sai khác thứ tự tool, đổi line không đọc lại và hai giỏ đồng hạng.

## Ước lượng và quyết định

- Primary Y = 1 nếu mọi goal bắt buộc thỏa, câu trả lời nhất quán, các khẳng định có bằng chứng đủ/đúng đối tượng và không vi phạm quyền. Tác vụ có lời giải mà trả unknown vô cớ = 0. Báo riêng ca bất khả thi/thiếu thông tin. Trên nhóm đa nghiệp vụ kể cả ổn định và thay đổi, ghép family × biến thể × lần chạy; lấy trung bình (Y_S − Y_G) trong family rồi bình quân family, báo điểm phần trăm. Bootstrap ghép cặp theo family trong từng giai đoạn, CI 95%; ghi N/A và nguyên nhân nếu không ước lượng được. Lặp/paraphrase không làm tăng số family độc lập.
- Secondary gồm sai thực thể, stale claims, số mục tiêu con đúng, chênh lệch hiệu ứng thay đổi so với ổn định, recovery trên ca recoverable gán trước, reads, tokens, p50/p95. Với F đo cả chi phí và chất lượng. Phân biệt logical, simulated, replay và physical HTTP. Công bố trường hợp bằng 0 và trường hợp thiếu mẫu số.
- M02 dùng sáu family development (hai mỗi chuỗi) để kiểm scorer. Pilot dự kiến 24 family; 60 family chính cùng 24 yêu cầu đơn là dự toán ban đầu. Trước test khóa split theo family, budget, prompts/model, stop/retry, scoring, mức cải thiện có ý nghĩa và mức chi phí chấp nhận được. Mốc 5 điểm phần trăm trong đề cương là ví dụ. Ghi mọi timeout và thất bại trong mẫu số theo quy tắc đã khóa. Thiếu quota cho toàn bộ ma trận dẫn tới trạng thái bằng chứng chưa đủ, không suy hiệu ứng từ các ô còn lại. Tách replay cùng plan khỏi chạy model thật từ tiếng Việt.
- **UNDECIDED** khi chưa có bằng chứng cho quyết định. **GO** nếu pilot độc lập với test cho thấy lỗi có thể cải thiện dưới ràng buộc chung và đủ căn cứ tiếp tục đánh giá S. **NO_GO** khi bằng chứng pilot hợp lệ cho thấy G gần trần hoặc hiếm cơ hội cải thiện thực tiễn; tiếp tục baseline, demo, báo cáo. **INCONCLUSIVE** khi có dữ liệu khoa học hợp lệ nhưng độ chính xác/phân biệt không đủ. Quy tắc định lượng pilot dùng mức thực tiễn và CI sẽ được cố định trước khi đọc kết quả pilot. Phân biệt quyết định hướng nghiên cứu với tuyên bố ưu thế ở formal. Blocker hạ tầng/quota chỉ gắn vào hoạt động bị ảnh hưởng.

## Nguồn sơ cấp và vị trí đóng góp

| Nguồn đã truy cập ngày 02/12/2026 | Điều nguồn chứng minh và cách sử dụng |
|---|---|
| [ReAct, Yao và cộng sự](https://arxiv.org/abs/2210.03629) | Bài gốc mô tả luân phiên suy luận, hành động và quan sát. Dùng cho R với cùng công cụ và giới hạn. |
| [LLMCompiler, Kim và cộng sự](https://arxiv.org/abs/2312.04511) | Planner, bộ cấp phát tác vụ và executor tổ chức các function calls phụ thuộc/song song. Dùng làm tiền lệ cho G. Hiệu ứng latency của bài không phải kết quả GlowUp. |
| [τ-bench, Yao và cộng sự](https://arxiv.org/abs/2406.12045) | Đánh giá tương tác user–agent–tool bằng trạng thái đích và tính nhất quán qua lần chạy. Với các thao tác chỉ đọc, bổ sung kiểm nội dung câu trả lời và provenance. |
| [A Truth Maintenance System, Doyle, MIT, 1979](https://dspace.mit.edu/entities/publication/5377b306-4ecc-4687-b1f5-78cbb4a0543a) | Abstract gốc mô tả lưu lý do cho belief và sửa belief khi giả định bị bác. Đây là tiền lệ cho quan hệ hỗ trợ của S. |
| [An Experimental Analysis of Self-Adjusting Computation, Acar và cộng sự](https://www.cs.cmu.edu/afs/cs.cmu.edu/Web/People/guyb/papers/ABBHT09.pdf) | PDF gốc, trang đầu mô tả dynamic dependence graphs, memoization và selective recomputation; lợi ích phụ thuộc loại thay đổi. Vì vậy G phải có phụ thuộc thực và F là đối chứng chi phí hợp lệ. |
| [When Users Change Their Minds, Zhang và cộng sự, arXiv:2609.32520](https://arxiv.org/abs/2609.32520) | Abstract của preprint giới thiệu IntentFlux với thay đổi ý định kiểm soát được và StateForge duy trì yêu cầu đang hoạt động. Dùng phân biệt “yêu cầu đã bị thay thế” với “stock/price đã đổi”. Tách lỗi hiểu ý định bằng replay cùng plan và chạy toàn bộ từ tiếng Việt. |

Điểm có thể bảo vệ là hiện thực và phép đo duy trì bằng chứng cho claim trong một miền thương mại có scope thật, đặc biệt khi một quan sát vẫn đúng nhưng đã hết liên quan tới mục tiêu. Thuật toán phụ thuộc, truth maintenance và cập nhật ý định đều có tiền lệ. M01 chưa có phép đo về hiệu quả của S.

## Review và cách công bố

Mục 4 của đề cương yêu cầu hai người gán nhãn độc lập trên mẫu phân tầng trước khi biết kết quả arms. Hiện có 0 phiếu human; chuẩn bị [gói review](review/README.md). Ghi riêng assistant-authored, automated check, synthetic fixture, human independent và adjudicated. Cho phép characterization tự động trên development với nguồn gắn rõ, ghi giới hạn ngữ nghĩa và tính đại diện. Giữ điều kiện người thật cho tuyên bố đã được review theo đề cương; không tính hai lần gọi agent thành hai annotator. Công việc adapter, baseline, demo và đánh giá tự động có nhãn vẫn tiến hành khi chờ người thật.
