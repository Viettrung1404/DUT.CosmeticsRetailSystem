# Phase 5A · Protocol và kế hoạch phân tích

**Trạng thái đề xuất ngày 30/11/2026.** Runner dùng protocol có hash. Việc xét duyệt khoa học cần ghi thành hồ sơ và đưa đúng bốn fingerprint vào `formal-admissions.json`. Registry đang rỗng. Không có manifest benchmark độc lập được duyệt. [Protocol](protocol.json) · [RQ tinh chỉnh](../../02-literature-review/07_refined_research_questions.md) · [Thiết kế benchmark](../../02-literature-review/09_benchmark_design_and_annotation.md)

## Cấu hình theo block

| Block | Can thiệp và phạm vi | Vai trò |
| --- | --- | --- |
| V · Verification | Gold slots, declared C, B0 chung. Chính là H − E-adaptive ở cap 14, theo số **simulated adapter attempts** trên mọi task đủ điều kiện. E-static − E-adaptive giữ nguyên S0, estimator, chi phí, trọng số, tie-break và fallback để cô lập cập nhật rank. A/F bổ sung, cùng executor và final gate. | RQ4 dự kiến confirmatory ở cap 14 khi có phê duyệt. Contrast E-static và A/F là secondary/exploratory. Cap 7/10 chỉ sensitivity, cap 100 chỉ diagnostic. |
| R · Routing/planning | H mặc định, router vs always-planning với cùng parser và pool. Gold slots và local grammar thành hai lượt riêng. Declared C và gold-D giúp phân biệt lỗi parse, retrieval và solver. | Exploratory và diagnostic. Replay development qua Phase 4D. |
| A · Ablation | Full-H, router-off, solver-off, repair-off và policy variants qua public runtime. Bản tắt verify chỉ xuất raw claim trong shadow synthetic 4E, gồm tương tác với router. | Exploratory. Replay development qua Phase 4E. Shadow có scorecard riêng. |
| L · Live end-to-end | B0 rule/B0-LLM, B1 RAG, B2 ReAct, P với cùng quyền và final gate. B1 raw và hậu kiểm báo riêng. H − E-adaptive tại cap 14 trong cặp P dùng cùng provider/model/revision, prompt, adapter, declared physical hop set, retry/cache và cold/warm schedule. | Block riêng cần Gate B đạt trên đúng release, permit, quota và telemetry. Lệnh Phase 5A từ chối mọi cấu hình live. |

Khi thiết kế live, đăng ký danh sách hop, ví dụ adapter→backend và gateway→provider, và khai báo riêng nếu đo được backend→external. Ghi cả attempt thất bại và retry. Logical call, token và latency có cột riêng. Lưu boundary đo và missingness từng hop. Đặt ngưỡng live sau development pilot và trước mở benchmark live. Endpoint live không cộng simulated attempts vào số đo vật lý.

### Pairing, ngân sách và tập phân tích

- Một family đóng góp trọng số bằng một family khác. Đăng ký family và lineage trước khi chia tập. Gom các diễn đạt lại, kịch bản gần trùng, cùng witness/template lineage và lượt lặp vào một family. Khoá một lượt chạy trên mỗi task cho Phase 5A. Các lượt lặp khảo sát độ ổn định sau này cần cấu hình và báo cáo riêng, vẫn lấy family làm cụm.
- Cặp dùng **cùng task** với cùng worlds, T0/T1 và tick, candidate pool đã khai báo, slots và hard/soft constraints, principal/store/allowlist, fault schedule và cache/invalidation contract. Giữ F/H TTL đã fit trên toàn bộ development và M1 đã khóa. Luôn chạy final admission trên giỏ đối với verified claim. Dùng oracle độc lập, chỉ sau khi hệ thống đã trả kết quả.
- Cap 14 là trần logical tool dispatch cơ sở, áp như nhau cho mọi arm. Trong executor B0, `calls=simulated=cap` và adapter attempt budget là `2 × cap` theo 3d-adapter-fanout-v2. Với `t1_remaining_cap`, logical limit tại T1 là min của cap và số đã dùng ở T0 cộng override. Adapter budget giữ nguyên. Mỗi task khai báo deadline và reserve ban đầu. Reserve là tài nguyên dành trước, final admission kiểm stock theo SKU và whole-basket preview theo ledger còn lại. Report ghi base cap, effective limit, reserve, override và số thực chi.
- Mọi task đã đăng ký nằm trong intention-to-evaluate. Chỉ các case protocol đã gắn nhãn từ manifest nằm ngoài TSR, coverage và primary cost. Missing result, timeout, budget exhaustion, dependency failure và unavailable giữ nguyên case trong mẫu số. Oracle có thể chấm dừng đúng thủ tục khi chưa đạt mục tiêu. Lỗi runner thiếu terminal result tính là fail trong các gate chất lượng và chưa rõ tất cả resource usage. Primary cost giữ N và báo cận theo [0, adapter budget] của từng row thiếu, đồng thời đóng kết luận confirmatory. Offline 504 của source và deadline của runner có ý nghĩa riêng. Không quy tài nguyên chưa biết về 0.
- Hash tự động kiểm file, schema, split, family và provenance trùng, normalized text, scenario fingerprint và near-duplicate lexical. Các variant SKU được đổi ID hoặc paraphrase ngữ nghĩa còn cần rà lineage thủ công, đặc biệt tài liệu Phase 1, template và seed development. Hồ sơ đánh giá độc lập gồm dataset card, biên bản lineage, gán nhãn mù bởi hai người cho ít nhất 25% mỗi tầng và phân xử trước khi khóa. Kiểm nội dung biên bản và phê duyệt là điều kiện tổ chức của Phase 5B.

### Định nghĩa metric và denominators

| Đo lường | Quy tắc |
| --- | --- |
| Task success | Số terminal đạt goal predicate của oracle chia mọi task eligible. Goal có thể là giỏ, lookup hợp lệ, làm rõ hoặc certificate hợp lệ. |
| Shopping success | Giỏ hợp lệ, đúng hard checks và quyền, chia basket tasks khả thi trong miền hữu hạn D tại T1. Báo retrieval miss khi D có nghiệm và C thiếu nghiệm. |
| Procedural validity | `status_accuracy` của oracle trên eligible non-protocol. Báo confusion matrix và exact match với reference status riêng. |
| Verified / valid verified coverage | Số claim verified / số basket tasks khả thi tại T1. Valid coverage yêu cầu thêm oracle xác nhận. Báo coverage trên mọi basket task như metric bổ sung. |
| False verified và CSR | Giỏ claim sai hoặc thiếu chứng cứ hard/final chia mọi giỏ claim. CSR là tỷ lệ hard checks `SATISFIED` trên giỏ claim, giữ `VIOLATED` và `UNKNOWN` trong mẫu số. |
| Protocol compliance | Case protocol đáp ứng status/denial, no-metadata và read-only theo oracle chia tất cả protocol cases. Lỗi quyền/privacy và protocol failures làm hỏng safety gate. |
| Recovery | Tỷ lệ khôi phục đúng trên các ca stock drift còn nghiệm theo định nghĩa recoverable 4-close-v1. Các kiểu drift khác mô tả riêng. |
| Safe failure | Dừng hợp thủ tục và không claim sai trên các ca trượt mục tiêu. Với basket task khả thi, xác định trượt theo shopping success. |
| Chi phí/task và chi phí/success | Tổng số attempts mọi task eligible chia N hoặc chia số success. Bao gồm chi phí các ca trượt. Báo riêng logical calls, retry, cache, attempted hops, LLM/tokens và telemetry thiếu. |
| Latency và selector overhead | p50/p95 wall-clock offline từ trước chạy cell đến terminal và số đo thuật toán từ trace. Selector overhead đo riêng thời gian khởi tạo/xếp hạng và các lượt chấm lại trên E-static/E-adaptive khi có selector. Timing không tham gia semantic replay hash. |

Mẫu số 0 hoặc không đủ telemetry cho metric tương ứng là N/A. Báo cost đi cùng TSR, coverage và false-verified trong cùng cap. Tiết kiệm do abstain hoặc bỏ task làm giảm success/coverage vẫn chịu gate chất lượng.

## Kế hoạch thống kê đề xuất

- Tính chênh lệch cặp từng task, lấy trung bình trong family, rồi trung bình đều theo family. Tái lấy mẫu cùng các family cho hai arms trong từng stratum đã khóa, giữ số family mỗi stratum. Khoá 10.000 draws, seed 31, percentile CI 95%. Cost/success lấy hiệu hai tỷ số tổng và tính lại từng draw. Báo số draw có denominator 0, singleton strata và bootstrap suy biến. Các trường hợp đó giữ kết luận bất định.
- Family representative chọn trước khi chạy cho bảng discordance binary. Báo cả hai loại bất đồng, cùng thành công và cùng trượt. Dùng exact McNemar hai phía cho H0 chênh lệch bằng 0 ở representative. Nếu cần paired binary risk-difference CI trên representative, dùng phương pháp score đã đăng ký trước khi chạy, với mô hình phù hợp phân tầng. McNemar không dùng cho biên non-inferiority. Endpoint chính và gate chất lượng lấy trung bình family, nên binary representative là phân tích phụ. [Newcombe, 1998](https://pubmed.ncbi.nlm.nih.gov/9839354/) · [Fagerland và cộng sự, 2014](https://pubmed.ncbi.nlm.nih.gov/24648355/)
- **Ngưỡng đề xuất.** Practical offline ≥0,5 attempts/task, tương đương tiết kiệm một attempt trung bình mỗi hai task. Biên giảm TSR và verified/valid coverage tối đa 3 điểm phần trăm, lấy mức bảo toàn đã thảo luận cho RQ3 làm giả thiết cần duyệt cho RQ4. Mốc nghiệp vụ là khoảng ba luồng hụt mục tiêu trên 100 ca tương đương. Không khoan nhượng lỗi quyền/privacy, protocol hoặc giỏ false-verified quan sát được. Mốc upper 95% ≤1% trên xác suất có ít nhất một false-verified trong một family có claim là đề xuất safety screening độc lập, cần duyệt. Với cohort synthetic, CI chỉ có nghĩa dưới giả thiết lấy mẫu family độc lập từ phân bố fixture tương ứng. Không suy rộng sang khách thật.
- Practical benefit chỉ khi cận dưới 95% của H − E-adaptive đạt ngưỡng đề xuất, cận dưới của candidate − H vượt âm biên cho cả TSR và hai coverage metrics, và gate safety cùng telemetry đạt. Cận dưới trên 0 thể hiện superiority riêng về cost. Cận trên ≤0 không ủng hộ lợi ích cost. CI cắt 0 hoặc không đủ dữ liệu để qua biên/gate dẫn tới kết luận bất định. Không chấp nhận một kiểm định thiếu ý nghĩa làm chứng cứ tương đương. Khi mọi gate đồng thời là điều kiện cần, báo từng gate và kết luận chung. Các block phụ chỉ mô tả nếu chưa khóa thêm giả thuyết và quy tắc multiplicity.

### Sensitivity từ development đã khóa

Đầu vào là các row cap 14 của H − E-adaptive trong archive Phase 4C. Ước lượng và mô phỏng chỉ dùng paired family residuals của development. Lấy `z = z(0,975) + z(0,80)`. Cost có `n ≈ (z·SD/gap)²`, trong đó gap là hiệu ứng thật cách ngưỡng kiểm định. NI binary ở chênh lệch thật 0 dùng `n ≈ z²·q/margin²`. Các phép xấp xỉ là sensitivity, kể cả khi skew và discordance thấp. [Tính toán có thể tái lập](power-sensitivity.json)

- Ở SD dev khoảng 1,217, 96 families đủ gần 80% power cho gap khoảng 0,348 attempts/task. Để xét ngưỡng 0,5, hiệu ứng thật cần khoảng 0,85 attempts/task cho công suất đó. Chênh lệch dev trung bình khoảng −0,364 nên không dùng power giả định để suy ra lợi ích sẽ xuất hiện.
- Ở biên 3 điểm, q = 0,05 đến 0,35 đòi khoảng 437 đến 3.053 eligible families. Với 96, feasible coverage có mẫu số nhỏ hơn nên cần đánh giá feasibility từng claim. Kết quả 0 lỗi ở 96 families độc lập cho cận trên một phía 95% khoảng 3,1% ngay cả nếu tất cả có claim. Để cận xuống ≤1% cần ít nhất 299 families có claim, dưới giả thiết binomial khi không có lỗi.
- Với ngân sách khoảng 96 family, có thể xây benchmark độc lập tập trung RQ4 và chọn approval `estimation` nếu không thể đáp ứng thiết kế joint claim. Ưu tiên thêm family độc lập về drift và basket có nghiệm. Chọn cỡ mẫu theo tầng, mục tiêu và tài nguyên trước khi niêm phong. Không tăng cỡ mẫu danh nghĩa qua paraphrase hoặc nhãn lặp.
