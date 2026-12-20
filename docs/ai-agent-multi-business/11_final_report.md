# M10 · Báo cáo nghiên cứu agent đa nghiệp vụ GlowUp

**Kết luận INCONCLUSIVE.** Có nền tảng agent và demo ba chuỗi đọc được nghiệm thu trên NestJS thử với planner mock. Trên pilot development, S và G đạt 12/12 mỗi nhánh, hòa về strict success và số lượt gọi ở cả 12 cặp. Sáu nhóm chưa đủ độ phủ để kết luận tương đương hay suy hiệu quả của S với model thật. Nhánh hiện tại kết thúc ở G, demo và hồ sơ tái lập. [Pilot](07_pilot_report.md) · [Kết quả đánh giá](09_evaluation_results.md) · [Tích hợp](10_integration_and_demo.md)

## 1. Bài toán và kết quả tiền đề

Khi khách đổi dung tích, cửa hàng, số lượng hoặc đơn đang hỏi, một quan sát có thể còn đúng cho đối tượng cũ nhưng đã hết liên quan đến yêu cầu hiện tại. Agent cần giữ những kết luận có căn cứ còn phù hợp, tính lại kết luận dẫn xuất và đọc nguồn mới khi thiếu dữ kiện. Câu hỏi chính là phần quản lý hỗ trợ theo claim của S có nâng strict success so với G, planner đã theo dõi phụ thuộc theo tham số và trường dữ liệu, hay không. [Đề cương nguồn](../ai-agent/de-cuong-agent-da-nghiep-vu.md) · [Đặc tả M01](02_research_spec.md)

**Tiền đề riêng Phase 5C–5D.** H và E-adaptive từng được đối chiếu theo chính sách xác minh giỏ. Trên Block V synthetic ở cap 14, 96 tác vụ thuộc 94 family đủ điều kiện, ước lượng H − E-adaptive là **−0,5904 simulated adapter attempts/task**, CI ghép cặp 95% **[−1,0266; −0,1648]**, với trọng số family bằng nhau. Phase 5D tái phân tích archive, giữ diễn giải `descriptive_only` và giữ H mặc định. Kết quả đó dẫn tới quyết định dùng cùng H trong chuỗi mua của nghiên cứu mới. CI, dữ liệu và kết luận Phase 5 thuộc hồ sơ riêng. [Phase 5C](../ai-agent/05-experimental-evaluation/5c-verification-policy-evaluation/01_completion_report.md) · [Phase 5D](../ai-agent/05-experimental-evaluation/5d-ablation-and-robustness/01_completion_report.md)

## 2. Nghiên cứu liên quan

- ReAct luân phiên suy luận và hành động. LLMCompiler tách planner, điều phối và thực thi lời gọi. G dùng ý tưởng phụ thuộc dữ liệu để giữ những bước còn áp dụng khi tham số đổi. [ReAct](https://arxiv.org/abs/2210.03629) · [LLMCompiler](https://arxiv.org/abs/2312.04511)
- Doyle lưu lý do hỗ trợ một kết luận để cập nhật khi giả định bị bác bỏ. Acar và cộng sự dùng phụ thuộc động và memoization để xác định phần phải tính lại. S vận dụng các ý tưởng đó vào phạm vi product/SKU/store/order/line và bằng chứng từ tool. [A Truth Maintenance System](https://dspace.mit.edu/entities/publication/5377b306-4ecc-4687-b1f5-78cbb4a0543a) · [An Experimental Analysis of Self-Adjusting Computation](https://www.cs.cmu.edu/afs/cs.cmu.edu/Web/People/guyb/papers/ABBHT09.pdf)
- τ-bench dùng hội thoại, công cụ và trạng thái đích để chấm tác vụ. GlowUp bổ sung predicate cho câu trả lời chỉ đọc và truy nguồn từng claim. Preprint của Zhang và cộng sự dùng thay đổi ý định có kiểm soát để đo intent drift. Điều này gợi ý tách lỗi hiểu ý định khỏi lỗi dùng sai bằng chứng qua replay cùng plan và phép đo đầu-cuối riêng. [τ-bench](https://arxiv.org/abs/2406.12045) · [When Users Change Their Minds](https://arxiv.org/abs/2609.32520)

## 3. Phương pháp và phần hiện thực

| Thành phần | Thiết kế đã áp dụng |
|---|---|
| Mặt bằng chung | Ba chuỗi gồm search → detail → availability, H → preview/coupon và tracking → eligibility. Binding theo mục tiêu. Quote dùng xác minh cuối của H. Mọi nhánh replay cùng quyền, tool, input plan, snapshot, ngân sách và định dạng claim. |
| G | Lập đồ thị phụ thuộc từ tham số thực và trường kết quả. Giữ cache theo binding, đọc lại khi đầu vào hay hiệu lực thay đổi. Được hỏi làm rõ, sửa plan và dùng payload có nhiều dòng để kết luận về dòng mới cùng đơn. |
| S | Thêm sổ support theo claim sau executor dùng chung. Kiểm đúng nguồn và đúng scope, giữ support còn hiệu lực, cập nhật claim phụ thuộc và trả chưa xác nhận nếu thiếu căn cứ. Bản MVP cần đủ các nguồn bắt buộc theo AND, chưa tìm tổ hợp nguồn thay thế giữa các tool. |
| F | Làm mới toàn bộ dữ kiện cần cho đáp án khi có thay đổi quan sát được, cùng giới hạn và quy tắc nghiệp vụ. Dùng để đối chiếu tính đúng và chi phí đọc lại. |
| W và R | Workflow theo luật và agent tuần tự là các đối chứng đặc tả cho thiết kế rộng hơn. Pilot hiện hành dùng G/S/F. |

Quan sát ghi scope, thời điểm, ID và revision nếu nguồn cung cấp. Hash chỉ nhận diện payload. Đổi SKU giữ detail cấp sản phẩm nếu cùng product. Đổi ngân sách có thể tính lại từ quote đúng giỏ còn hiệu lực. Thiếu dòng kho trả unknown có lý do. Chưa có tín hiệu quan sát thì agent không thể biết biến động âm thầm. Điểm đóng góp là hiện thực các quyết định này có thể truy nguyên và phép so sánh với G đủ mạnh. [Hợp đồng adapter](03_adapter_contracts.md) · [Cơ chế S](06_scope_mechanism.md)

## 4. Dữ liệu, đối chứng và kiểm toán

Sáu family synthetic do agent soạn, hai family cho mỗi giai đoạn. Mỗi family có biến thể ổn định và thay đổi, một replicate. M03 reference chạy bằng công cụ fixture và có các slot chuẩn được phép ở chế độ tham chiếu. M04 mock nhận câu tiếng Việt và xuất plan. M05 dùng đúng plan đầu đã ghim từ M04 cho ba nhánh. Ref và tám control binding có cấu trúc đứng riêng. Các family pilot có nhiều mục tiêu trong từng giai đoạn, chưa đo hội thoại xen kẽ các giai đoạn. [Harness M03](04_harness_and_scoring.md) · [Raw M05](evidence/m05-replay-traces.json)

Gold và kiểm support tách khỏi executor, cache và cơ chế S. Scorer kiểm định danh, predicate, giá trị, nguồn quan sát, mốc nghiệp vụ và câu hiển thị. Câu hiển thị được đối chiếu theo mẫu chuẩn dùng chung, có thể đổi thứ tự và khoảng trắng. Gold của mỗi fixture cố định lựa chọn nghiệp vụ được thiết kế, đồng thời chấp nhận nhiều đường quan sát đúng cho lựa chọn đó. Bộ đếm stale có control quote cũ riêng và chưa đại diện cho mọi dạng hết hạn. Đánh giá câu tự do hoặc tập nhiều thực thể hợp lệ cần kiểm định lại scorer. Unknown tùy tiện trên ca đủ dữ kiện làm trượt strict success. [Scorer](../../ai-service/research/multi_business/pilot/judge.py) · [Controls](evidence/m05-scope-diagnostics.json)

Đã đối chiếu 26 model context M04 và đường vào replay: lời khách, danh mục alias được phép, plan trước, observations và lỗi. Kiểm toán không thấy oracle hay selection riêng truyền vào planner ở hai đường đo này. World và planner chạy cùng tiến trình tin cậy. Reference và controls có structured binding được gắn nhãn riêng. G M04 v1 và v2 được giữ lại; cache theo nhiều binding của G/S/F được ghi nhận ở M05 trước pilot M06. Chuỗi mới chưa tạo test xác nhận, chưa freeze benchmark và chưa chạy held-out. Digest 34 file lịch sử Phase 5C–5D còn khớp pin. [Kiểm toán M10](evidence/m10-archive-audit.json) · [Rà độc lập](review/m10_agent_review.md) · [Protocol M07](08_evaluation_protocol.md)

## 5. Kết quả

| Phép đo | Độ phủ và kết quả | Mức diễn giải |
|---|---|---|
| Khả thi của reference M03 | 12/12 | Có đường giải qua tool fixture. |
| G từ tiếng Việt M04 | v1 5/12, v2 12/12 | Mock trên development, hai phiên bản giữ riêng. |
| Pilot G và S | 6 family, đủ 12 cặp. G 12/12, S 12/12, **S−G = 0 điểm phần trăm** | Ghép cùng biến thể và plan, trung bình trong family rồi trọng số đều giữa các family. 12 hòa cùng đạt, 0 thắng, 0 thua. **CI N/A**, toàn cặp chạm trần trong pilot mô tả, chưa có mẫu xác nhận. |
| Chi phí F so với G | F 6/6 và G 6/6 trên sáu biến thể thay đổi | F thêm 28 logical calls và 30 adapter attempts. |
| Đánh giá xác nhận | 0 family, 0 ô được lập lịch/thực thi | Coverage và CI N/A. Chưa có attempt ledger xác nhận và không có ô dở chờ chạy. |

M05 lưu 42 ô, gồm 36 ô thường và 6 ô chẩn đoán từ hai plan lỗi. Bảng M08 giữ 30 hàng, tức 24 ô G/S và 6 ô F thay đổi. Sáu ô F ổn định và sáu ô plan lỗi được loại theo phạm vi đã công bố. Không thiếu ô pilot. Mốc 5 điểm phần trăm trong đề cương chỉ là ví dụ. Chưa có ngưỡng thực tiễn được khóa cho benchmark xác nhận. [Bảng số liệu](evidence/m08-evaluation-results.json) · [Đối chiếu M10](evidence/m10-archive-audit.json)

## 6. Lỗi, chi phí và giới hạn

- **Lỗi.** M04 v1 có 7 ca dừng bởi `model_input_or_deadline_cap`; v2 sửa thu gọn ngữ cảnh trên development và đạt 12/12. Trong pilot G/S, không quan sát lỗi scope của G cần S cứu, strict success giảm do S, hay cải thiện một phần trên ca trượt. D2 thay đổi có thiếu nguồn kho ở B. Cả ba nhánh báo `store_not_returned` có evidence và đạt rubric phần biết/phần chưa biết. Không có quyền bị từ chối trong các ô pilot được báo. M09 có kiểm quyền riêng cho đơn B, yêu cầu không được dispatch ra endpoint riêng tư. [M04](05_g_baseline_and_failures.md) · [Audit](evidence/m10-archive-audit.json) · [Trace minh họa](evidence/m10-trace-examples.json)
- **Chi phí.** G/S mỗi nhánh dùng 95 logical calls, 111 adapter attempts, 14 lượt model mock sau plan đã cấp chung, 0 retry và 0 physical HTTP. Mỗi nhánh có input/output dự trù 74.856/7.000 theo bộ đếm admission và mock báo 18.261/647. F ở sáu ca thay đổi dùng 82/94 lượt logic/attempts so với 54/64 của G trên đúng sáu ca, mỗi nhánh 7 lượt mock. Phần plan đầu tạo một lần mỗi ô ở M04 và nằm ngoài bộ đếm replay. S có thêm trung vị 0,1206 ms/phiên để kiểm support ở host fixture. Các số này mô tả replay nội bộ, chưa đo token provider, latency thực hay chi phí đầu-cuối. [Bảng M08](evidence/m08-evaluation-results.json) · [Bộ đếm M10](evidence/m10-archive-audit.json)
- **Độ tin cậy.** Fixture do agent soạn, có kiểm tự động, rà mã M03 và rà độc lập M10 bằng agent. Có **0 phiếu người thật**, chưa phân xử. Pilot nhỏ, cùng plan và luật mock, nên chưa đo được lỗi tự lập plan hoặc mức tổng quát trên test. Phạm vi callback kiểm quyền, freshness và thiếu dữ kiện đã xác minh có trong hợp đồng và các control cụ thể. [Review M10](review/m10_agent_review.md) · [Gói luyện chấm](review/README.md)

## 7. Phạm vi áp dụng và việc tiếp theo

Bản triển khai đọc được ba chuỗi, có cơ chế binding và log nguồn. Kiểm tích hợp M09 chứng minh các hợp đồng đã chọn chạy qua NestJS trên DB thử với planner mock, gồm 22 business HTTP trong checkpoint smoke và browser kiểm sáu lượt mỗi backend. Demo local mặc định **G dùng H**, có rollback bằng `--mode baseline`. UI mock giới hạn từ vựng fixture và một chuỗi đang hoạt động mỗi lượt. M09 có version riêng và nằm ngoài 30 hàng nghiên cứu. [Tích hợp M09](10_integration_and_demo.md) · [Handoff](12_handoff.md)

Hiệu ứng đã quan sát là G và S đều tránh được một phần lượt đọc của F ở các biến thể thay đổi. Hồ sơ hiện hỗ trợ demo G và kết luận rằng pilot chưa phân biệt được S với G. Kiểm tác dụng của S trong điều kiện model thật, nhiều nhánh liên giai đoạn, hội thoại tự do và nguồn thay thế vẫn cần đợt đo được cấp và thiết kế trước. Quota miễn phí và review người thật là hai blocker riêng. Điều kiện và prompt resume nằm trong bàn giao. Nếu có quyết định NO_GO trong một đợt sau, hoàn thiện baseline, demo và báo cáo theo phạm vi đợt đó. [Điều kiện tiếp tục](12_handoff.md)

