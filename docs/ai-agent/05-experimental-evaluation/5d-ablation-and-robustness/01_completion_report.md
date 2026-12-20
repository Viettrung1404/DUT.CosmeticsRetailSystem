# Phase 5D · Ablation, mechanism và robustness

**Kết luận.** Giữ **H** làm mặc định vận hành. Trên formal Block V ở cap 14, H − E-adaptive là **−0,5904 simulated attempts/task** (paired CI 95% **[−1,0266; −0,1648]**), với 12 families thuận chiều tiết kiệm của E-adaptive, 30 bất lợi, 52 hòa. Ở mức task, chi phí là 1.065/96 so với 1.124/96 (+5,54% cho E-adaptive). Strict success là 48/96 so với 47/96 và verified coverage là 25/64 so với 22/64. Giữ primary estimand equal-family weighting và kết luận `descriptive_only`. E-static − E-adaptive là +0,0957 [−0,0106; +0,2660], 3 thuận, 1 bất lợi, 90 hòa. Các kết quả này giúp nhận diện điểm yếu của learned scheduling trong cấu hình đã khóa. Chúng không xác lập superiority, non-inferiority hay equivalence. [Formal results](../5c-verification-policy-evaluation/results.json)

Phase 5D tái phân tích **217 archive rows 4D**, **200 rows của các final-gated arms 4E**, **34 shadow rows** và **2.160 formal rows Phase 5C**. Các final-gated arms ghi cả thành công lẫn thất bại. Archive 4D/4E dùng leave-one-development-family-out fit. Formal Phase 5C dùng frozen all-development fit. Các bảng không gộp hai chế độ fit, corpus hoặc scorer artifacts. Block R/A chỉ có development evidence. Frozen `select_blocks` khóa formal evaluation cho verification. Không có experiment hoặc policy dispatch mới. [Audit nguồn](evidence-manifest.json) · [Biểu đồ](phase5d-charts.svg)

## Block R · Routing và phạm vi retrieval

Mỗi dòng cap 14 dùng declared C và 25 task rows. Calls và attempts trong bảng bao gồm controls. Coverage dùng 13 task có nghiệm trong D. [Bảng routing đầy đủ](ablations.json)

| Parser | Branch | Route đúng | Planning admissions | Combinations examined | Logical | Simulated attempts | Strict success | Verified coverage |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Gold replay | Router | 25/25 | 17 | 38 | 139 | 207 | 19/23 | 8/13 |
| Gold replay | Always planning | 25/25 | 24 | 38 | 139 | 207 | 19/23 | 8/13 |
| Local rule | Router | 8/25 | 3 | 8 | 30 | 46 | 5/23 | 3/13 |
| Local rule | Always planning | 8/25 | 24 | 8 | 30 | 46 | 5/23 | 3/13 |

Gold replay đưa intent đã biết vào router. Local-rule phản ánh giới hạn của parser hiện dùng trên development. Ở cap 100, cặp gold vẫn 17/24 admissions, 148 logical và 223 simulated attempts mỗi branch, 21/23 success, 10/13 coverage. Cặp local giữ 3/24 admissions và cùng chất lượng, cost như cap 14. Router bỏ planning admission không cần thiết trong các ca này; executor quan sát được không giảm tools/attempts giữa hai branch. RQ3 đặt mục tiêu giảm LLM calls với cùng model và biên chất lượng. Các lượt này có 0 LLM calls, do đó chưa đo được hiệu ứng live hoặc non-inferiority.

U17 có nghiệm trong D nhưng thiếu trong C. Gold replay cap 100 với declared C trả `no_match_within_candidates`; gold-D diagnostic cho phép `verified`, đổi cả bộ ứng viên và kỳ vọng oracle cho ca đó. Không có ca được archive gắn `solver_miss_at_adequate_budget_and_evidence`; các misses trong C còn phụ thuộc budget, source/quyền hoặc parser. Gold-D diagnostic chỉ chạy 17 basket cases, K=4 của planning fixture, nên không so trực tiếp strict success 15/17 của nó với 21/23 của cả declared-C block. [Diagnostics và witness](ablations.json)

## Block A · Đóng góp thành phần

Tám arm config chỉ đổi field đăng ký so với full-H. Cùng development fixture, snapshots, privileges, per-task overrides, chung ledger/scorer trong archive. Các basket claims ở verified arms đều có final admission. Cost bao gồm controls. [Paired development rows](ablations.json)

| Arm | Logical | Simulated attempts | Strict success | Verified coverage |
| --- | ---: | ---: | ---: | ---: |
| full-H | 139 | 207 | 19/23 | 8/13 |
| always-planning | 139 | 207 | 19/23 | 8/13 |
| solver-off | 118 | 168 | 10/23 | 5/13 |
| repair-off | 139 | 207 | 19/23 | 8/13 |
| policy-A | 133 | 189 | 17/23 | 6/13 |
| policy-F | 139 | 207 | 19/23 | 8/13 |
| policy-E-static | 145 | 217 | 18/23 | 7/13 |
| policy-E-adaptive | 144 | 216 | 18/23 | 7/13 |

`solver-off` vẫn có bước prepare plan. Nó giới hạn solver vào ứng viên đầu của plan, bỏ cờ exhaustive và chặn certificate sinh trong ablation partial scope. Giảm cost cùng với mất 9 successes và 3 verified outcomes minh họa trade-off của phép giới hạn cụ thể đó. Phép này không so mọi loại solver.

U18/U20 là hai development cases có recovery opportunity theo oracle. full-H và repair-off đều hồi phục 0/2 tại cap 14, không có repair action. U18 khác terminal, `budget_exhausted` với full-H và `insufficient_evidence` khi tắt repair, nhưng đều thất bại, dùng 23 attempts và một final admission. U20 có override chặt và không tới final admission. Trong **archive 4D cap 100**, U18 đạt verified với một repair và U20 vẫn hết quỹ. Đây là minh họa với budget và harness khác, không phải phép so repair-off ở cap 100. Shadow giữ riêng, mỗi branch raw-only có 10 candidates/17 cases, 8 raw goals và 140 simulated attempts. Các output này chưa qua mandatory final gate và không đi vào verified coverage.

## Post-hoc mechanism · Phase 5C cap 14

| Tool | H dispatches | E-adaptive dispatches | E-adaptive − H attempts |
| --- | ---: | ---: | ---: |
| preview | 225 | 259 | +68 |
| detail | 185 | 174 | −11 |
| directory | 158 | 158 | 0 |
| stock | 102 | 103 | +2 |
| ingredients | 68 | 68 | 0 |
| **Tổng attempts** | **1.065** | **1.124** | **+59** |

Preview/stock tính 2 attempts mỗi dispatch. E-static cũng có 259 preview. T0 cả ba có 10 preview. T1 ngoài final admission là 168/205/204 và T1 gắn final admission là 47/44/45 theo thứ tự H/adaptive/static. Vì vậy +34 preview dispatches của adaptive so với H tách thành +37 outside-final và −3 final-bound. Mọi final-bound preview ở cả ba arm đều có matching non-final read trước đó trong cùng stage theo key, code và payload. Đây là read bắt buộc ở final gate. Không quan sát exact duplicate preview theo cùng stage, scope, code, payload và loại admission bên trong một task/arm ở cap 14. Đếm thêm preview đo cơ cấu chi phí. Một preview có thể loại ứng viên hoặc chứng minh budget, nên các con số không tự phân loại lãng phí. [Phân bố theo task/family/stratum/cap/terminal](dispatch-distribution.csv) · [Breakdown và repeats](formal-reanalysis.json)

M1 dự đoán một sự kiện meaningful như loại ứng viên, chứng cứ đủ để sẵn sàng, thay đổi thứ tự hay phát hiện vi phạm. Nó không nhắm trực tiếp tới strict goal completion. Điểm chuẩn hóa là P nhân impact weight có chặn, chia estimated action attempts; action registry xét scope, dependencies và reserve trước khi chọn. Trong 388 selector decisions cap 14, E-adaptive ghi 22 shared-order changes, 46 entries có thay đổi điểm và 58 entries có invalidated keys. E-static có 388 decisions và trace S0 ít trường hơn. 205/204 selected previews ở adaptive/static cùng xác nhận nhiều lựa chọn preview đã có trong S0. Chênh lệch runtime invalidation giữa hai policy không suy ra từ schema trace. [Mechanism counts](mechanism-counts.json)

| Ca | H / E-static / E-adaptive | Điều trace cho thấy |
| --- | --- | --- |
| `st15-equal-unavailable-variant` | 23 verified / 24 verified / 17 budget exhausted | Initial preview có P=0,6042 và priority=0,3021 với weight 1, cost 2. Adaptive rerank ở các bước preview tiếp theo. Final trace vẫn giữ reserve 3 logical khi dừng sau một admission. Rẻ hơn nhưng mất strict success. |
| `dr10-common-flip` | 17 budget exhausted / 16 certificate / 16 certificate | Hai biến thể M1 hoàn thành chứng minh `proven_infeasible_in_domain` với ít hơn một attempt. Đây là cost win đi cùng cải thiện strict success so H, chia sẻ với E-static. |
| `sh07-share-coupon` | 12 verified / 19 verified / 19 verified | Hai arm M1 đọc bốn preview trước các lần mở rộng detail, còn H đọc ít hơn và cuối cùng cùng đạt goal. Adaptive có rerank ở detail nhưng không giảm tổng attempts ở ca này. |
| `dr01-zero-at-pickup` | 17 budget exhausted ở cả ba | Adaptive ghi quote T0 invalidated, thứ tự detail/stock khác nhau. Các arm đều đã có một final admission và kết thúc với reserve 3 trong ledger. Đổi thứ tự chưa đủ để hoàn tất goal dưới budget đã giữ. |

Ảnh hưởng của shared evidence được thể hiện trong số giỏ bị tác động và weight, nhưng cùng sharing có thể đưa tới thứ tự khác tùy scope và dependencies. Các quan sát trên hỗ trợ giả thuyết về *completion-aware utility*, *value of computation*, *reserve-aware priorities* và *cost-to-go*, chưa cô lập được tác động riêng của từng thay đổi. Không thực hiện bất kỳ tuning hoặc can thiệp hậu nghiệm nào. Mọi đánh giá confirmatory cải tiến sau này cần candidate lock và benchmark độc lập mới. [Trace cùng evidence và budget trước/sau](representative-traces.json)

## H/F và khả năng phân biệt của benchmark

Strict success giống từng task tại cả bốn cap. So exact cost, result và score trên 96 eligible tasks, số khác nhau là **0, 0, 2, 3** tại cap 7, 10, 14, 100. Dispatch sequence khác trên 0, 0, 9, 9 tasks tương ứng. F dùng order cố định preview → detail → ingredients. Frozen H dùng rejects/cost, tạo order preview (18/88) → ingredients (2/12) → detail (0/86). Cùng fit TTL, cap, evidence invalidation và final refresh. Runtime chỉ cho TTL qua stage với detail; đọc ingredients còn phụ thuộc đúng edition. Vì vậy reorder chỉ có tác dụng khi dựa trên ingredient evidence còn đủ, candidate branch tới điểm đó và budget đủ để khác biệt biểu hiện. Thực tế ca `rt03` F có thêm một detail, `sh02` khác vị trí detail/preview, `rt10` chỉ biểu hiện chênh cost ở cap 100. Tương tự quan sát về outcome cho thấy benchmark phân biệt yếu H/F trong điều kiện này, dù action order khác trên một số rows. [Danh sách task và dispatch sequence H/F](hf-similarity.json)

## Robustness và overhead

Các fixed slice lấy từ fixture facts và tags đã có, các nhóm chồng lấn và không dùng `adaptive_opportunity=False`. Tính family mean sau khi chọn task của slice rồi cho mỗi cluster trọng số bằng nhau. Chẳng hạn expiry có 2 tasks nhưng 1 family; theo cap 14 cả hai arm H/adaptive strict 0. Trong price drift H 7/7 và adaptive 6/7 strict; stock drift 4/9 và 5/9, cùng 2 verified trong nhóm. Shared-evidence tags 5/14 và 4/14 strict; limited T1 override 1/12 mỗi arm; D-feasible/C-empty 9/11 strict mỗi arm nhưng 0 verified coverage. Thiếu thông tin, conflict, coupon expiry, fixture 429/504 và 5 clarification tasks có denominators riêng. Observed-source-failure và final-admission/no-claim là slices condition theo kết quả, không dùng để suy ra causal effects. Các ca final admission đã được tạo nhưng không có verified output không đồng nghĩa false verification. [Robustness ở mỗi cap và sáu strata](robustness.json)

H − E-adaptive theo cap 7/10/100 là −0,096/−0,144/−0,787. Ở cap 14, strict clarification là 0/5 và đúng terminal 5/5 cho mọi arm. Tất cả arms đạt 12/12 controls ở mỗi cap về contract; 12 controls bao phủ năm nhóm và không cung cấp 12 sự kiện an toàn độc lập. Không có false claim, nhưng 0/25 H và 0/22 adaptive claiming families tại cap 14 cho cận trên một phía 95% 11,29% và 12,73%. Cap 7 không có adaptive/static basket claims nên false-verified bound không xác định. Các số ít ca này không chứng minh an toàn trên production. [Mẫu số và failure modes](formal-reanalysis.json)

Ở cap 14, H/E-static/E-adaptive có p50 wall lần lượt 1,75/17,21/20,01 ms, p50 algorithm timer 0,50/15,47/18,44 ms trên 108 rows mỗi arm. Instrumented selector p50 static/adaptive là 1,11/3,72 ms (84 rows mỗi arm). Selector timer là phần instrumentation của algorithm path; khác biệt wall gồm framework, trace và workload cùng host, regression có chạy đồng thời ở phần đầu Phase 5C. Các timer không đo cùng phạm vi và không dùng để dự đoán end-to-end latency. Logical, modeled attempts và physical attempts được lưu riêng. Physical attempts và LLM attempts đều 0. [Overhead p50/p95 và n](formal-reanalysis.json)

## Quyết định và tính toàn vẹn

Giữ three-valued evidence, mandatory final gate, solver và resource accounting của candidate đã khóa. Learned scheduling bất lợi không tự phủ định kiến trúc. Archive cho bằng chứng về planner admission và lời giải có scope dưới cấu hình cụ thể; chưa đủ kết luận ưu thế cho từng thành phần trong integrated live. Giữ H operational, giữ E-adaptive làm ứng viên nghiên cứu khóa. Không mở Gate B hoặc Phase 5E.

Kiểm lại 69 member hashes trong Phase 5C review ZIP, 71 source paths, 34 artifact refs trong escrow, lock dependency, Python 3.14.2 và JUnit 225 tests. Raw uncompressed giữ nguyên `c93abd6e655d17b49771bb3dbeb588ee9d5dae4ee5d93070eeddd7a7826bba93`, run ID `905d5eca66103bbc0366ade31a2eb73f613a3b23e8c0b7e0081f7455eaca211f`. Phase 5C resume đọc lại 2.160 checkpoint rows đã commit. Phase 5D không tạo fresh replay. Isolated read-only check chặn một socket creation khi import; không có policy dispatch hay network egress. `new_held_out_policy_runs=0`, `live_requests=0`, `external_service_cost=0`. [Evidence manifest](evidence-manifest.json) · [Isolated integrity check](isolated-integrity-check.json) · [Tái lập](02_reproducibility.md)
