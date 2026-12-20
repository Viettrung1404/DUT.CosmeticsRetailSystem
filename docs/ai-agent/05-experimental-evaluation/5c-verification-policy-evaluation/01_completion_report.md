# GlowUp · Phase 5C · Block V

**Kết quả RQ4.** Trên benchmark synthetic đã seal, ở cap 14, H − E-adaptive là **−0,590 simulated adapter attempts/task** sau khi cho 94 family clusters trọng số bằng nhau. Paired stratified bootstrap CI 95% **[−1,027; −0,165]**. Theo chiều đã đăng ký, E-adaptive dùng nhiều attempts hơn H trong phép ước lượng này. Trung vị 0, SD paired 2,225, Cohen's d_z −0,265. Có 12 family ít attempts hơn với E-adaptive, 30 nhiều hơn, 52 hòa. Mức 0,5 attempts/task được giữ làm mốc tham chiếu. Kết luận của runner là **descriptive_only**. Kết quả không cấp căn cứ tuyên bố superiority, non-inferiority, equivalence hoặc joint confirmatory success. [Results](results.json) · [Biểu đồ](block-v-charts.svg)

## Ma trận và chất lượng

Mỗi ô bảng dưới ghi **simulated attempts/task · strict success/96 · verified coverage/64**. Các tỷ lệ trong bảng dùng task micro-averages. Giá trị ghép cặp ở phần RQ4 dùng equal family weighting. Chỉ cap 14 là primary. Cap 7/10 là sensitivity, cap 100 là diagnostic.

| Cap | H | E-adaptive | E-static | A | F |
| ---: | --- | --- | --- | --- | --- |
| 14 | 11,09 · 48/96 · 25/64 | 11,71 · 47/96 · 22/64 | 11,80 · 48/96 · 23/64 | 10,44 · 34/96 · 17/64 | 11,09 · 48/96 · 25/64 |
| 7 | 4,36 · 13/96 · 3/64 | 4,46 · 10/96 · 0/64 | 4,46 · 10/96 · 0/64 | 4,36 · 13/96 · 3/64 | 4,36 · 13/96 · 3/64 |
| 10 | 7,91 · 26/96 · 11/64 | 8,03 · 28/96 · 7/64 | 7,97 · 28/96 · 7/64 | 7,85 · 25/96 · 11/64 | 7,91 · 26/96 · 11/64 |
| 100 | 12,90 · 68/96 · 35/64 | 13,77 · 69/96 · 35/64 | 13,76 · 69/96 · 35/64 | 15,33 · 68/96 · 35/64 | 12,94 · 68/96 · 35/64 |

- Ở cap 14, E-adaptive − H về strict task success là −1,06 điểm phần trăm cấp family, CI 95% [−5,32; +3,19] pp. H đạt shopping success và valid verified coverage 25/64, E-adaptive đạt 22/64, chênh −4,69 pp. Coverage CI là N/A theo frozen bootstrap vì một stratum chỉ có một family feasible. Biên 3 pp cho quality là mốc tham chiếu, và phép đo này không xác nhận bảo toàn chất lượng. Chi phí trên mỗi strict success là 22,19 attempts với H và 23,91 với E-adaptive. A tiết kiệm attempts hơn E-adaptive và đạt ít strict successes hơn.
- Secondary E-static − E-adaptive ở cap 14 là **+0,096** attempts/task, CI 95% [−0,011; +0,266]. E-adaptive có ít hơn một strict success và một giỏ verified so với E-static. Ước lượng H − E-adaptive theo cap 7, 10 và 100 lần lượt là −0,096, −0,144 và −0,787. Basket-only ở cap 14 là −0,677 [−1,171; −0,183] trên 84 tasks thuộc 82 family clusters. Các phân tích theo strata có cỡ mẫu nhỏ. Shared có chênh lệch −1,333, retrieval +0,400. Các subgroup chỉ mang tính thăm dò. [So sánh paired, A/F và sáu strata](results.json)

## An toàn, tài nguyên và metric bổ sung

Không ghi nhận false-verified basket, privacy violations hoặc protocol noncompliance. Tất cả 20 arm/cap đạt 12/12 protocol controls, đại diện năm nhóm contract. Ở cap 14, H có 25 claiming families và E-adaptive có 22. Với 0 lỗi, cận trên một phía 95% lần lượt **11,29%** và **12,73%** theo phân tích đăng ký, với giả thiết families có claim độc lập. Các cận này vượt mốc tham chiếu 1%. Các ô không có claim báo N/A cho false-verified rate và cận rủi ro. Protocol control lặp cơ chế và nằm ngoài 94 eligible families. [Safety, hard checks và denominators](results.json)

Ở cap 14, H có 36 terminal budget exhaustion, E-adaptive 37. Safe failure lần lượt 48/56 và 49/57 theo định nghĩa frozen. p50 wall-clock của H khoảng 1,75 ms và E-adaptive 20,01 ms trong lượt đo local có regression đang chạy ở phần đầu. Các số timing dùng để mô tả instrumentation cùng host. Tổng physical attempts, LLM attempts, input/output tokens đều bằng 0. Logical calls, reserve, simulated attempts và latency được lưu riêng. [Raw traces](raw.jsonl.gz)

Trong ca `b5-rs10-stock-fault-fallback-r1`, cả năm arms gặp mẫu kết quả conditional preference success 1/1 tại cap 14 và 100, 0/1 tại cap 7 và 10. Ở cap 14, fallback được tính shopping success khi có final evidence hợp lệ. Strict task success và shopping-verified world-optimality của fallback vẫn bằng 0. Metric exploratory chỉ có một intent task và không tham gia primary analysis hay quality gates. [Supplemental](supplemental-results.json)

## Bằng chứng cơ chế ở cap 14

- `st15-equal-unavailable-variant` có chênh lệch chi phí +6. H dùng 23 attempts và E-static 24, đều verified. E-adaptive dừng hết budget sau 17 attempts. Nó xếp ưu tiên nhiều preview, rồi probe thêm detail/stock. Trace ghi thay đổi điểm M1 sau khi đọc evidence. Chi phí thấp ở ca này đi kèm mất strict success.
- `dr10-common-flip` là ca đảo chiều strict success. E-static và E-adaptive dùng 16 attempts và đưa ra certificate `proven_infeasible_in_domain`. H dùng 17 và hết budget. Hai biến thể M1 cùng đạt kết quả; trace này không cô lập lợi ích riêng của reranking.
- `sh07-share-coupon` có chênh lệch chi phí −7. H đạt verified với 12 attempts. E-static và E-adaptive đều đạt verified với 19 attempts. Trace của hai biến thể M1 ghi bốn preview trước khi mở rộng detail. Đọc shared coupon qua nhiều giỏ tiêu thêm quỹ trong ca này. `dr01-zero-at-pickup` hòa ở 17 attempts và cả ba hết budget, dù thứ tự detail/stock khác nhau. [Representative traces](representative-traces.json)
- Đếm trace ở cap 14 cho thấy E-adaptive có 388 selector decisions, 58 entries có invalidated keys. E-static cũng có 388 selector decisions, với schema trace S0 gọn hơn. So sánh trực tiếp trường invalidation giữa hai schemas không đủ căn cứ để suy ra tần suất invalidation runtime. Trong 5 clarification tasks, mỗi arm đạt 5/5 về terminal `needs_input` và 0/5 exact missing-slot goal. Các ca này vẫn nằm trong primary denominator. Failure analysis dựa trên trace và oracle, gồm retrieval boundary, resource exhaustion, thiếu chứng cứ, nguồn gián đoạn và final verification. Block V dùng gold slots và C, vì vậy các pattern ranking/remaining reserve là giả thuyết cơ chế trong Block V. [Failure diagnostics và counts](results.json)

## Tính toàn vẹn và tái lập

**2.160/2.160 cells**, 540/cap, gồm 1.920 eligible và 240 protocol. Không có missing, duplicate, unexpected, mismatched hoặc execution-error rows. Tất cả payloads khớp SQLite checkpoint. Resume tái sử dụng 2.160 cells, giữ raw SHA-256 `c93abd6e655d17b49771bb3dbeb588ee9d5dae4ee5d93070eeddd7a7826bba93`. Giữ đầy đủ failure terminal trong mẫu số. [Matrix audit](matrix-completeness.json) · [Runner manifest](runner-manifest.json)

Approval ghi authorization do project owner cung cấp sau scientific review được hỗ trợ bởi AI. Xác minh 11 exact bindings, 31 mục được đánh hash trong review ZIP và các tham chiếu thêm từ repo, gồm protocol tiền nhiệm. Isolated escrow xác minh 71 locked source paths, 34 artifact references, Python 3.14.2 và dependency lock. Một admission `claim=estimation` được đặt tại isolated registry. Repository registry vẫn rỗng. Không thay policy, calibration, benchmark hoặc frozen runner. [Approval](approval-receipt.json) · [Expected matrix](expected-matrix.json)

Lượt đầu frozen runner đã xuất đủ raw, sau đó launcher báo lỗi vì audit hook ghi một `socket.__new__`. Lượt resume log call stack xác định đó là probe IPv6 nội bộ của `urllib3` lúc import. Hook từ chối probe trước khi tạo socket. Không ghi nhận sự kiện connect, DNS, HTTP hay external dispatch. Lượt resume chỉ đọc lại các cells đã commit. 225 regression tests offline trên escrow đạt. Hai module Gate B nằm ngoài snapshot suite do phụ thuộc diagnostic module ngoài inventory. Phase 5D, 5E, Gate B và live chưa chạy trong lượt này. [Attempt history](execution-attempts.jsonl) · [JUnit](regression-tests.xml) · [Tái lập](02_reproducibility.md)
