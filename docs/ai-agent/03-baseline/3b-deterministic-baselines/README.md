# Phase 3B · Deterministic Baselines

**Hoàn tất kỹ thuật trên development synthetic, đề xuất PASS để nghiệm thu.** Ở cap 14, F và H cùng công bố 8 giỏ hợp lệ, A công bố 6. H chưa cho thấy lợi thế so với F ở ba cap chính. [Bảng metric theo arm, cap và nhóm](results/metrics.csv)

## Solver và thiết kế đối chứng

- **B0.** Mỗi giỏ gồm STORE, SKU, số lượng và coupon. Solver duyệt C hữu hạn theo khóa giỏ, ưu tiên SKU được yêu cầu mềm và giỏ sơ bộ T0. Một hard predicate sai đủ để loại giỏ. Bài toán khả thi dừng ở giỏ đầu tiên qua gate. Khi có mục tiêu mềm, B0 xếp ứng viên theo số đơn vị phù hợp, độ lệch ngân sách mềm rồi giá nếu người dùng yêu cầu tối thiểu hóa. Thứ tự ban đầu xử lý điểm hòa. Giá là preview của toàn giỏ sau ưu đãi, VND nguyên; mặc định không dùng điểm. [Solver](../../../../ai-service/app/deterministic.py) · [Định nghĩa nghiệm của oracle](../../../../ai-service/research/oracle.py)
- **Biên runtime.** Driver cấp principal, STORE, intent, hard/soft slots, quyền tool, C và cờ đầy đủ. Cờ này được lập từ khai báo miền C và D của fixture; khi triển khai thật cần có cam kết phạm vi tương đương. Solver không nhận ID ca, event tương lai, snapshot, đáp án hay danh sách nghiệm. Oracle chấm kết quả và trace riêng. [Driver](../../../../ai-service/research/phase3b.py) · [Kiểm thử biên dữ liệu](../../../../ai-service/tests/test_deterministic.py)
- **Evidence.** Cache cục bộ một task, khóa theo tool, principal, STORE, SKU hoặc giỏ và coupon. Response gồm stage, code và payload. INCI cần đúng SKU, edition, thị trường VN và khoảng hiệu lực. Thành phần xuất hiện trên nhãn hợp lệ là bằng chứng vi phạm; xác nhận loại trừ cần nhãn full. Nhãn key-only thiếu X, nhãn xung đột, sai scope, hết hạn hoặc thiếu nguồn cho kết quả UNKNOWN. Khi resume, chỉ detail tĩnh của simulator được reuse xuyên stage nếu TTL cho phép. [Contract 3A](../../../../ai-service/app/models.py) · [Invalidation](../../../../ai-service/app/deterministic.py)
- **Gate và re-plan.** Sau khi kiểm các predicate tĩnh, simulator giữ quỹ cho một stock read mỗi SKU và một preview đúng giỏ ở T1. Final luôn tiêu ledger. Chỉ công bố nếu tất cả hard predicate đều SATISFIED. Sau gate thất bại, phục hồi reserve, sàng tồn ứng viên thay thế và cho phép tối đa một lần thử gate tiếp theo. Chứng chỉ cần loại hết miền hoặc chứng minh mâu thuẫn số đơn vị với số role. Thiếu bằng chứng và hết quỹ có trạng thái dừng riêng. [Solver](../../../../ai-service/app/deterministic.py) · [Simulator và ledger](../../../../ai-service/research/environment.py)
- **Gold và đối chứng tự lập giỏ.** Ma trận chính cấp gold slots và C khai báo của 3A. Nhánh gold pool cấp toàn bộ D, gồm cả giỏ vi phạm. Nhánh rules-catalog phân tích câu tiếng Việt bằng hai mẫu ngữ pháp, lấy SKU theo role hoặc mã từ catalog công khai, rồi tự tạo miền tổ hợp. Hai nhánh chạy cùng A/F/H. Parser xử lý được U04, U04-LT và U07 (3/25 ca, 2 family); ghi riêng các câu ngoài ngữ pháp. H đạt cả 3 ca được hỗ trợ ở cap 14. Chưa đủ dữ liệu để suy ra chất lượng NLU tổng quát. [Parser](../../../../ai-service/research/rule_catalog.py) · [Bảng đối chứng](results/controls.csv)

## Calibration và lịch kiểm

A đọc lại khi quyết định cần bằng chứng. F reuse theo TTL, kiểm theo thứ tự preview → detail → ingredients. H dùng cùng TTL và xếp các phép kiểm thăm dò theo q/c giảm dần, tiếp đến cost tăng dần, cuối cùng dùng thứ tự của F. Loại check thiếu quan sát nhận priority 0 và cost mặc định 1. Stock và preview final vẫn bắt buộc. [Thiết kế Phase 2](../../02-literature-review/06_proposed_method_candidates.md) · [Lịch thực thi](../../../../ai-service/app/deterministic.py)

Driver chạy probe được cấp quyền ở cả T0 và T1. Với mỗi loại check, q bằng số lần loại ứng viên ở T1 chia số probe thực hiện; c bằng tổng request của phép kiểm chia cùng mẫu số, gồm cả detail phụ thuộc để phân xử edition. Mỗi fold bỏ toàn bộ family của ca được đo. Probe calibration có quỹ riêng, chi phí trong bảng experiment chỉ tính execution. TTL chọn trong {0,1} tick: cho phép 1 khi có ít nhất hai cặp response thành công so sánh được và chưa quan sát thay đổi. Invalidation khi resume và hạn nguồn có ưu tiên cao hơn TTL. Cùng SKU có thể xuất hiện ở nhiều probe. Đây là ước lượng trên hai thời điểm synthetic, chưa thể quy đổi sang phút ngoài thực tế. [Fit và số đếm từng fold](results/config.json)

| Check | Số lần loại / số probe (toàn dev) | c, request/probe | TTL (tick) |
|---|---:|---:|---:|
| Preview | 18/44 | 1,00 | 0 |
| Detail | 0/44 | 1,95 | 1 |
| Ingredients | 2/4 | 3,00 | 1 |
| Stock | 6/47 | 1,96 | 0 |
| Directory | 0/47 | 1,00 | 1 |

Bảng mô tả fit toàn dev dùng cho scaling. Bốn probe ingredients đến từ cùng một family. Khi bỏ family đó, H phải dùng quy tắc khi thiếu mẫu cho ingredients. [Calibration](results/config.json)

## Development experiments

25 ca gồm 24 seed và biến thể biên U04-LT. TSR có mẫu số 23 nhiệm vụ; hai ca protocol chấm riêng. Coverage dùng mẫu số 13 ca giỏ có nghiệm trong D, kể cả khi C bỏ lỡ nghiệm. Chi phí cộng cả 25 ca. **Mỗi bộ ba trong bảng theo thứ tự A / F / H.** Cap 100 là phép chẩn đoán có thêm quỹ chung; giới hạn còn lại của từng fixture tại T1 vẫn có hiệu lực. [Metrics và mẫu số](results/metrics.csv)

| Cap | Ca thành công trên 23 | Giỏ công bố và hợp lệ | Tổng request mô phỏng |
|---:|---|---|---|
| 7 | 10 / 10 / 10 | 1 / 1 / 1 | 70 / 70 / 70 |
| 10 | 15 / 16 / 16 | 4 / 5 / 5 | 109 / 112 / 112 |
| 14 | 17 / 19 / 19 | 6 / 8 / 8 | 133 / 139 / 139 |
| 100 | 21 / 21 / 21 | 10 / 10 / 10 | 162 / 149 / 148 |

Ở cap 10 và 14, chi phí thấp hơn của A đi cùng coverage thấp hơn. Ở cap 100, cả ba arm trả đúng trạng thái 23/23 và đạt protocol compliance 2/2. Hai ca dừng đúng vì hết quỹ hoặc dependency lỗi nên TSR là 21/23. Oracle 3A đối chiếu trạng thái tham chiếu của seed; khi hạ cap, một lần dừng an toàn vẫn có thể trượt status accuracy. Trên ba cap chính có 39 lượt công bố, 0 false-verified. Các arm chạy ghép cặp trên cùng seed nên đây không phải 39 quan sát độc lập. [Metrics](results/metrics.csv) · [Raw và traces](results/runs.jsonl.gz)

| Hiện tượng | Kết quả đối chiếu |
|---|---|
| Nhiều nghiệm, biên ngân sách | Ép từng ứng viên U04 qua cùng solver rồi chấm lại với miền gốc: oracle chấp nhận hai giỏ. U04-LT loại phương án bằng đúng ngưỡng. |
| Pruning và phạm vi | U15 dừng trước request đầu tiên. Ở cap 100, U16 loại cả bốn giỏ bằng quote trước stock/detail. H ở U17 chứng minh hết nghiệm trong C; mở sang gold pool D ở cap 14 thì tìm được giỏ. |
| Stale và missing | U19 thấy quote 390.000 tại T0 và 410.000 tại T1, loại giỏ. Probe expired giữ nguyên snapshot nhưng Full INCI hết hiệu lực khi sang T1. Probe missing bỏ tồn của SKU tại STORE. Cả ba policy giữ UNKNOWN và không cấp chứng chỉ vô nghiệm. |
| Drift và re-plan | Khi cap chung là 100, U18 đổi giỏ một lần và thành công. U20 chỉ còn hai lượt tại T1. H recovery 0/2 ở các cap chính và 1/2 khi nới cap chung lên 100. |
| Shared evidence | Với hai role và K=4, 16 giỏ dùng chung 8 SKU. A đọc detail 32 lần, F/H mỗi arm 8 lần. Cả ba thực hiện stock và preview cuối. |
| Không có cơ hội thích ứng | Nhóm gắn cờ trước bởi 3A có 14/25 ca. Các arm bằng nhau trong nhóm này về tổng request và số ca thành công ở cả ba cap chính. |

[Kiểm thử hành vi](../../../../ai-service/tests/test_deterministic.py) · [Traces](results/runs.jsonl.gz) · [Gold-pool control](results/controls.csv)

## Scalability

Fixture tạo K SKU cho mỗi role trong hai role, sinh K² giỏ bằng tích Descartes với quote riêng từng giỏ. Mục tiêu tìm giá thấp nhất buộc B0 xét hết miền. Cột tổ hợp đếm giỏ bắt đầu xét ở T1, mỗi request do ledger tính riêng. Chạy một lần mỗi cỡ và arm, cap 10K²+20. Thời gian ns là số đo quanh solver trên máy chạy, trừ thời gian transport call mô phỏng. [Fixture](../../../../ai-service/research/phase3b.py) · [Scaling CSV](results/scaling.csv)

| K mỗi role | Tổ hợp đã duyệt mỗi arm | Request A | Request F | Request H |
|---:|---:|---:|---:|---:|
| 1 | 1 | 7 | 7 | 7 |
| 2 | 4 | 17 | 13 | 13 |
| 4 | 16 | 53 | 29 | 29 |
| 8 | 64 | 197 | 85 | 85 |
| 16 | 256 | 773 | 293 | 293 |

Cả 15 lượt chọn đúng nghiệm giá thấp nhất. Reuse tiết kiệm lượt đọc SKU chung; lookup quote theo giỏ vẫn tăng theo K². Mỗi stage có snapshot bất biến và mỗi call có một simulated hop. Số liệu chưa đo latency backend hay tính nguyên tử của API thật.

## Tái lập và artifacts

Chạy từ thư mục ai-service trong môi trường Phase 3A đã có lock và các dependency cục bộ.

~~~powershell
uv run --offline --locked python -m research.phase3b
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked pytest -q --junitxml=../docs/ai-agent/03-baseline/3b-deterministic-baselines/results/tests.xml
~~~

- [Config và calibration](results/config.json) lưu hash SHA-256 source/lock theo hàm version 3A, hash manifest, cấu hình và fit từng fold. Từng dòng raw có block hash và config hash theo mode, policy, cap và fit.
- [501 lượt chạy JSONL gzip](results/runs.jsonl.gz) gồm 300 lượt ma trận chính kể cả cap chẩn đoán, 153 lượt gold pool, 27 lượt rules-catalog, 15 lượt scaling và 6 probe stale/missing. Có kết quả, observation từng stage, cache reuse, số giỏ xét, quyết định gate, re-plan và score hậu kiểm. Thời gian ns thay đổi khi replay.
- [JUnit XML](results/tests.xml) ghi 77 test qua. Ruff check và format check đều qua. Ledger của các lượt chạy ghi nhận 0 physical HTTP, 0 lượt LLM, 0 token và 0 đồng phí dịch vụ phát sinh.

## Acceptance checklist

- [x] B0 hữu hạn, feasibility, nhiều nghiệm, oracle hậu kiểm độc lập.
- [x] A/F/H dùng chung solver, candidate domain, evidence, invalidation, final gate, repair và ledger.
- [x] q/c, tie-break và TTL có số đếm theo fold development.
- [x] Đủ cap 7/10/14 và các ca pruning, stale, missing, drift, shared evidence, không có cơ hội thích ứng.
- [x] Có gold slots/gold pool và đối chứng rules-catalog, ghi rõ độ phủ ngữ pháp.
- [x] Scaling tách tổ hợp khỏi request; đã lưu raw, traces, hashes, bảng metric và test report.
- [x] Phạm vi 3B development offline. Không chạy held-out, gọi API hay thay đổi nghiệp vụ backend. E/E-static, proposed Agent, gateway và cloud nằm ngoài lần thực hiện này.

**Trạng thái phase: Phase 3B hoàn tất kỹ thuật trên development, chờ nghiệm thu.**
