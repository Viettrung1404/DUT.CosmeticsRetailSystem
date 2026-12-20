# 10 · Gate B · Nghiệm thu sau ủy quyền

**Gate B CLOSED/PASS trên development ngày 02/12/2026.** Baseline đã khóa. Phase 5 Block L còn khóa theo release tích hợp. [Baseline freeze](results/gate-b-baseline-freeze-v1.json) · [Phase 5A handoff](../../05-experimental-evaluation/5a-readiness/gate-b-freeze-handoff.json)

## Final Research Audit và Freeze · 02/12/2026

Audit đối chiếu tiêu chí từ checklist Gate B gốc và protocol baseline, gồm readiness/permit, capability, backend, runtime offline, development và lượt adaptive. [Tiêu chí Gate B](09_gate_b_closeout.md) · [Kế hoạch baseline](../3c-llm-baselines/README.md) · [Protocol](../../02-literature-review/08_experimental_protocol.md)

| Điều kiện | Quyết định audit | Bằng chứng |
| --- | --- | --- |
| Credential, Free Plan, permit và phạm vi | Đạt cho các request đã đo | Receipt metadata và header xác nhận model/giới hạn. Ledger đối chiếu manifest, **33/33** lượt chẩn đoán, **142.015/150.000** token reserve chẩn đoán, **1.105.123/2.000.000** token reserve toàn nhiệm vụ, **170.456/200.000** token theo cửa sổ local 24 giờ cuối. TPD còn lại là số hạch toán local. |
| Capability | **5/5** | Tái sinh wire cho năm probe và chấm lại raw output từ ba block lịch sử. Hai slot dùng strict, lookup/stock/preview dùng contract đã khai báo. Qualification ghép theo wire hash và assertion, không có lượt pilot năm request mới. Lượt LE 09 trượt vẫn lưu riêng. |
| Backend và quyền | **35/35**, adapter **21/21**, handoff **21/21** | Đếm từng ca từ trace, đối chiếu 56 Nest requests, 27 adapter requests, 22 requests handoff và ba fault requests. Xác minh hai receipt 401 sau rotation/logout, số dòng nghiệp vụ trước/sau, cách ly DB, 45 migrations ở hai môi trường và bốn hash source của closeout. |
| Runtime và development | **100/100** | Tái tạo request động và đối chiếu exact wire hash của **87 request** ma trận gốc. Replay toàn bộ 100 ca qua scorer và oracle, đối chiếu dispatch, outcome và scorecard. Xác minh cùng 25 ca development, snapshot, quyền đọc và cap theo arm. |
| B2 adaptive | Đạt với witness cap 5 | U04 chuyển từ action sai đối số sang bốn `preview` hợp lệ. Replay xác nhận request live thứ tư mang 12 observation gồm bốn báo giá thành công. Raw final, giỏ `D2+R1`, giá 360.000 VND và oracle pass khớp. Continuation thêm đúng một HTTP request, và U04-LT vẫn trượt oracle. |

**Selector.** `slot_profile` nhận profile, utterance và danh mục SKU→role dựng từ product/variant hợp lệ. So khớp mã trọn token, không phân biệt hoa thường. Context JSON chỉ cung cấp trường `utterance`; retrieval, observation, expected labels, case ID và oracle không tham gia quyết định nhánh. Đường B2 chọn nhánh từ utterance ban đầu và giữ lựa chọn khi thêm observation. Trong runner, gold đi vào scoring sau khi đã có kết quả. Selector được chốt theo development, gồm chính hai câu budget dùng cho pilot. Cỡ mẫu và cách chọn này giới hạn khả năng khái quát. [Selector và mapper](../../../../ai-service/app/slot_wire.py) · [Baseline query](../../../../ai-service/research/llm_baselines.py) · [Runner và scorer](../../../../ai-service/research/phase3c.py)

**Cấu hình đóng băng.** Groq `openai/gpt-oss-20b`, revision nội bộ `slot-wire-v3-low-catalog-sku-router-actions`, temperature 0, 512 completion token, context 16.384, reasoning low cho slot/B1/B2, timeout 25 giây và retry 0. Lock lưu system prompt hoàn chỉnh và response schema của các contract đã thực thi, source closure, dependency lock, selector/mapper, JSON-action registry, lexical top-4, scope và post-verification, snapshot T0/T1 của fixture development, corpus SHA-256 và scorer. Trần logical tool là 14. Revision nội bộ định danh thực nghiệm; receipt provider ghi model ID và không cung cấp fingerprint deployment.

**Main và sensitivity.** Main Phase 3C là **75 ca**, B0-LLM, B1, B2 cùng trần 2 lần gọi model; B0-LLM và B1 thực hiện một lần khi đi qua gateway. Sensitivity theo iteration là 25 ca **B2 cap 5**, vẫn dùng wall-clock deadline theo fixture. Phân tích tách thời gian chờ quota là sensitivity riêng, chỉ thay hai dòng B2 cap 5 vào bản tính dẫn xuất. Bản gốc giữ **5/23** sau gate, **19/24** hợp schema và **8/16** action hợp contract ở cap 5; bản sensitivity deadline lần lượt là **6/23**, **20/25**, **11/19**. Audit ghi tám terminal `budget_exhausted` có wall clock vượt deadline, gồm bốn B0-LLM, hai B1 và hai B2 cap 5. Continuation xử lý đúng hai ca B2 cap 5. Tool contract gốc B2 cap 2 là **3/11**. Slot exact gốc chỉ **3–5/25** theo arm. Gate B xác nhận năng lực kỹ thuật trên các ca development đã đo. Các số này chưa đủ để kết luận chất lượng tổng quát, tính hơn kém giữa các arm hoặc hiệu suất trên held-out.

**Phase 4 và Phase 5A.** Replay offline khớp 500 ca 3E, 400 ca 4B qua 4C, 500 ca 4C, 217 ca 4D, 200 ca 4E và 34 shadow. Cùng kết quả về quyết định, oracle, simulated cost và dispatch; bỏ timing và opaque run ID khi so. Kiểm 34 artifact refs của candidate Phase 5A và zip escrow v2. Checkout hiện có chín path drift so với lock v2, gồm công cụ audit mới, và digest runtime đã đổi. Candidate v2 vẫn dùng được qua escrow đã xác minh cho đúng chế độ offline. Nếu dùng checkout mới dưới Phase 5 cần lock kế nhiệm riêng. H/F, estimator M1, corpus/fit và các bằng chứng replay vẫn có hiệu lực trong phạm vi offline. [Handoff có hash](../../05-experimental-evaluation/5a-readiness/gate-b-freeze-handoff.json) · [Candidate v2 escrow](../../05-experimental-evaluation/5b-independent-benchmark/offline-candidate-v2.json)

**Ranh giới tích hợp.** Phase 4E public runtime xây request `public_slots` từ SKU, cap 256, và không truyền SKU→role catalog vào `call_slots`. Vì vậy wire và selector thực tế khác runner Phase 3C. Gate B 5/5 và trace B2 dùng simulator không chuyển thành chứng nhận live của AEACV hoặc permit cho release tích hợp. Block L vẫn cần đăng ký đúng release, model/prompt/tool scope chung, permit và telemetry theo hop. Không thay source AEACV trong audit. [Public runtime](../../../../ai-service/app/agent_runtime.py) · [Phase 5 execution matrix](../../04-proposed-method/phase_5_execution_matrix.md)

**Bước tiếp theo.** Hoàn tất chấm mù của Phase 5B, adjudication, rà lineage và khóa benchmark độc lập, sau đó ghi phê duyệt khoa học trước Phase 5C. Giữ primary RQ4 **H − E-adaptive**, cap 14, endpoint simulated adapter attempts và mọi threshold/mẫu số đã ghi. E-static − E-adaptive giữ làm contrast cơ chế, A/F bổ sung. Registry formal hiện rỗng. Không dùng Gate B để mở Block L hay formal. [Phase 5B readiness](../../05-experimental-evaluation/5b-independent-benchmark/02_completion_report.md) · [Kế hoạch phân tích](../../05-experimental-evaluation/5a-readiness/01_protocol_and_analysis_plan.md)

Audit chạy offline, **0 request LLM/backend**, 0 chi phí mới, held-out không được mở. Kiểm tra hồi quy **269/269** đạt và Ruff trên công cụ audit đạt. Freeze cũng được tái kiểm khi socket bị chặn. Chạy `uv run --offline --locked python -m research.gate_b_freeze` từ `ai-service` để tái kiểm. Freeze SHA-256 **`f88c9eaad85c47642ee36fb23c58bb4030e8b3bbcd73e865b038825bbe3ba4ed`**. Các mục dưới đây lưu quá trình trước khi đóng băng.

## Một lượt LE bổ sung và qualification theo wire

Lượt mới được duyệt dùng revision `slot-wire-v3-low-catalog-named-sku-actions`, đúng một request LE. Kết quả HTTP 200 và finish `stop`, 1.300 token, latency 951 ms. Model đã trả đúng `hard.units=2` và `soft.minimize_price=null`. `hard.required=[]` vẫn sai vì thiếu `R2`. Revision này đạt **4/5** khi tái sử dụng bốn kết quả trùng wire. Đã dùng hết **33/33** lượt chẩn đoán, reserve **142.015/150.000 token**. [Lượt LE](results/gate-b-autonomous-09-named-sku.json) · [Manifest chỉ có LE](results/gate-b-autonomous-09-named-sku.manifest.json) · [Ledger](results/gate-b-autonomous-ledger.json)

Cấu hình `slot-wire-v3-low-catalog-sku-router-actions` chọn nhánh catalog đã được kiểm khi câu người dùng có mã SKU nằm trong catalog. Câu không nhắc SKU giữ nhánh role/store. Selector chỉ đọc câu người dùng và SKU có trong catalog. Lượt có dữ liệu retrieval hoặc observation dùng cùng lựa chọn ban đầu. Model GPT-OSS 20B, nhiệt độ 0, reasoning `low`, trần 512 token và assertion gốc được giữ. B2 vẫn có schema bao action của Phase 3C và kiểm tool ở simulator. Trong dry run, toàn bộ 20 first turns B2 đủ điều kiện nằm dưới trần 8.000 token reserve, cao nhất 7.856.

| Probe | Nguồn live trùng wire hash | Kết quả chấm lại |
| --- | --- | --- |
| LT | `08-role-store` | PASS |
| LE | `05-catalog` | PASS |
| Lookup, stock, preview | `06-action-hint` | PASS cả ba |

Guard xác thực các manifest trong ledger, đối chiếu wire hash và assertion rồi mới mở development. Raw output của cả năm probe cũng được chấm lại trên schema của nhánh được chọn. Đây là qualification ghép từ các request live sẵn có trên development. [LT](results/gate-b-autonomous-08-role-store.json) · [LE](results/gate-b-autonomous-05-catalog.json) · [Ba control](results/gate-b-autonomous-06-action-hint.json)

### Checkpoint của ma trận định tuyến theo SKU

Lượt development đã tái xác minh LE trong B0-LLM/U07 bằng request mới. Raw response HTTP 200 có cửa hàng A, hai đơn vị, SKU bắt buộc R2, trần `LE 300000` và `minimize_price=null`. Kiểm thử AI service qua **269/269** và Ruff scoped đạt. Runner ghi checkpoint sau từng request và từng ca. Lệnh dưới đây là lệnh đã dùng. Nếu gọi lại với checkpoint hoàn chỉnh, runner thoát mà không gửi thêm request.

```powershell
Set-Location 'D:/VS_Code/DUT/PBL6/ai-service'
uv run --offline --locked --env-file .env python -m research.gate_b_development gate-b-autonomous-09-named-sku.json --revision slot-wire-v3-low-catalog-sku-router-actions --output gate-b-autonomous-development-sku-router.json
```

[Ma trận và wire provenance](results/gate-b-autonomous-development-sku-router.json)

### Kết quả development live và B2

Ma trận từ 13:20 đến 13:40 giờ Việt Nam dùng 25 ca development cho mỗi arm/cap và ghi **87 HTTP attempts**, gồm 85 HTTP 200, hai HTTP 400 và 0 HTTP 429. Tổng usage provider báo 145.439 token. Ở hai lỗi thiếu usage, ledger hạch toán reserve 11.641 token. Bảng giữ nguyên kết quả gốc có tính cả tác động của thời gian đợi giữa các request lên deadline của ca.

| Arm và cap | Intent | Slot exact | Slot F1 | Budget op | Schema trên HTTP 200 | Action hợp contract | Sau gate | HTTP attempts | p50 / p95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B0-LLM / 2 | 14/25 | 5/25 | 0,709 | 13/15 | 18/18 | — | 9/23 | 20 | 875 / 1.225 |
| B1 RAG / 2 | 15/25 | 3/25 | 0,582 | 9/15 | 16/20 | — | 4/23 | 20 | 940 / 1.398 |
| B2 ReAct / 2 | 7/25 | 3/25 | 0,500 | 6/15 | 16/23 | 3/11 | 5/23 | 23 | 1.027 / 1.674 |
| B2 ReAct / 5 | 9/25 | 4/25 | 0,621 | 9/15 | 19/24 | 8/16 | 5/23 | 24 | 942 / 1.380 |

U17 gửi đúng đối số của hai action `preview` ở cả hai cap. Kết quả simulator được gửi lại trong request live tiếp theo. Final bị từ chối ở cap 2 do `final.basket_key=null` và ở cap 5 do `final.slots.target=""`. Hai trường hợp này giữ nguyên điểm fail trong ma trận gốc.

Hai ca cap 5 U04 và U04-LT chạm deadline 20 giây sau lần lượt 50,084 giây và 33,241 giây wall clock. Re-entry xác thực wire hash của toàn bộ lượt đã gửi, replay response cũ, tính lại deadline theo thời gian xử lý gồm latency provider và tách riêng thời gian chờ quota local. Cách đo này chỉ áp dụng cho lượt xác minh continuation, được ghi trong artifact riêng. Các request trước đó được dùng lại, giữ cùng dữ liệu, token cap, tool scope và giới hạn 5 lượt.

- **U04 cap 5:** Sau tám `detail` bị chặn do đối số sai, model chuyển sang bốn `preview` đúng contract. Simulator trả HTTP 200 cho cả bốn. Request Groq thứ tư mang 12 observation, trong đó có bốn báo giá thành công. Model chọn `D2+R1` đúng trần 360.000 VND. Parser nhận final và oracle xác nhận `verified`. Lượt thứ tư là request mới duy nhất trong continuation, dùng 2.091 token.
- **U04-LT cap 5:** Bốn action `detail` thành công và final được parse từ response live đã lưu. Model nêu 360.000 VND cho `D1+R1`; fixture báo 390.000 VND cho giỏ này. Kết quả `no_match_within_candidates` trượt oracle vì có giỏ khác phù hợp. Ca này không cần thêm request.

Nếu thay hai dòng bị ảnh hưởng bởi chờ quota trong phân tích sensitivity riêng, B2 cap 5 thành công sau gate **6/23**, hợp schema **20/25 HTTP 200** và hợp tool contract **11/19**. Ma trận gốc và tiêu chí chấm giữ nguyên. Cap 5 là cấu hình đã chứng minh vòng adaptive trong development. Tỷ lệ slot exact và tool contract trên toàn ma trận vẫn thấp. [Continuation](results/gate-b-autonomous-development-sku-router-continuation.json) · [Scorecard gốc](results/gate-b-autonomous-development-sku-router.json)

Tổng phiên development này có **88 request**, gồm một continuation, usage 147.530 token theo provider. Ledger cộng dồn **177 request**, reserve **1.105.123/2.000.000 token**, usage đã biết **275.743 token**. Sổ local tính **170.456 token trong 24 giờ**. Header cuối ghi **911 request/ngày** và **5.768 token/phút** còn lại. Giữ bằng chứng backend contract 35/35, Python handoff 21/21 và Phase 3F adapter 21/21. Vòng tool dùng simulator synthetic. Billing không đổi và held-out chưa mở. [Groq Rate Limits](https://console.groq.com/docs/rate-limits)

Lệnh đã dùng để tiếp tục hai ca B2 bị ảnh hưởng bởi chờ quota, chạy từ thư mục `ai-service`.

```powershell
uv run --offline --locked --env-file .env python -m research.gate_b_development gate-b-autonomous-09-named-sku.json --revision slot-wire-v3-low-catalog-sku-router-actions --continue-from gate-b-autonomous-development-sku-router.json --output gate-b-autonomous-development-sku-router-continuation.json
```

## Hai lượt bổ sung ngày 02/12/2026

Revision `slot-wire-v3-low-catalog-role-store-actions` giới hạn `hard.roles[].role` bằng tên role lấy từ catalog ở pilot, parser runtime, B1 và B2. Prompt tiếng Việt yêu cầu chép nguyên mã cửa hàng được nêu trước khi trích các trường khác. Mapper và assertion giữ nguyên, và không điền store từ session hay gold. Ba control lookup, stock và preview được tái sử dụng vì cùng model, wire hash và assertion. Hai request slot mới dùng cap 512, reasoning `low`, strict schema và retry 0.

| Probe live | Kết quả | Quan sát |
| --- | --- | --- |
| LT | PASS | `store=A`, `rửa:1, dưỡng:1`, `hard.units=null`, budget `LT 360000` |
| LE | FAIL | `store=A`, `rửa:2`, budget `LE 300000` đúng. `hard.units=null` thay vì 2, `hard.required=[]` thay vì `["R2"]`, và `soft.minimize_price=true` dù câu chỉ nêu trần giá |

Cả hai request HTTP 200, finish `stop`, schema và mapper hợp lệ. Provider báo 2.422 token. Header cuối ghi 994 request/ngày và 6.814 token/phút còn lại. Tổng reserve chẩn đoán **137.136/150.000 token** trên **32/32 lượt**. Tổng reserve nhiệm vụ **515.447/2.000.000 token** trên 88 HTTP attempts. Trần lượt chẩn đoán đã dùng hết. Không bật billing và held-out vẫn đóng. [Hai slot live](results/gate-b-autonomous-08-role-store.json) · [Manifest](results/gate-b-autonomous-08-role-store.manifest.json) · [Ledger](results/gate-b-autonomous-ledger.json)

B2 dùng schema đã kiểm offline. Trần reserve lớn nhất ở 20 first turns đủ điều kiện là **7.684 token**. Replay xác minh request sau observation giữ đủ dữ liệu, chấp nhận `preview` và xử lý quyết định cuối. Toàn bộ **263 test** qua và Ruff scoped đạt. Development live và B2 adaptive live trên revision mới chưa dispatch vì qualification chưa đạt 5/5. Các bằng chứng backend và ma trận cũ vẫn được lưu.

## Tiếp tục ngày 02/12/2026

Đã đối chiếu ledger còn hiệu lực, manifest lịch sử, năm wire hash và reserve **17.468 token** của block đã chuẩn bị. Sổ local ghi **0 token trong 24 giờ** ngay trước khi tiếp tục. Header Groq sau request đầu xác nhận trần **8.000 token/phút**, **1.000 request/ngày** với **999 request còn lại**. Số dư token/ngày chỉ được hạch toán qua ledger local. [Groq Rate Limits](https://console.groq.com/docs/rate-limits)

Block kế tiếp `slot-wire-v3-low-catalog-descriptions-actions` đạt **3/5**. Cả năm request HTTP 200, cùng finish `stop` và qua schema. Lookup, stock và preview khớp assertion. Hai slot điền số tiền vào `hard.units`. Ca LT trả 360.000 ở trường này và ca LE trả 300.000 thay vì 2, đồng thời bỏ SKU R2 khỏi `hard.required`. Budget operator và amount đều đúng. Tổng 5.086 token provider báo. [Pilot live 3/5 và lỗi từng field](results/gate-b-autonomous-06-action-hint.json)

Đã tách chỉ dẫn số sản phẩm khỏi tiền VND, giữ rule SKU bắt buộc và trường mô tả hợp lệ. Với B2, replay qua đường Phase 3C cho thấy sau bốn observation `detail` thì reserve tăng lên 8.515. Bỏ metadata mô tả của JSON Schema ở lượt có observation giúp payload case U04 còn 7.570 token reserve, giữ nguyên validation và cả bốn observation. Wire lượt đầu của cấu hình action-hint khớp byte với bằng chứng trước đó. Test kiểm schema, wire hash, observation và trần reserve.

### Hai slot cuối trong ngân sách

Revision `slot-wire-v3-low-catalog-budget-slots-actions` chạy hai wire slot mới. Lookup, stock và preview đã có bằng chứng live trên đúng ba wire hash, model và assertion của revision này, nên không gọi lại. Hai request HTTP 200, finish `stop`, qua schema và mapper. Lỗi còn lại là semantic.

| Probe | Đã khớp sau sửa | Sai lệch còn lại |
| --- | --- | --- |
| LT | `hard.units=null`, cửa hàng A, budget `LT 360000` | `hard.roles` trả `R1:1, D1:1` thay cho `rửa:1, dưỡng:1` |
| LE | `hard.units=2`, `hard.required=["R2"]`, `rửa:2`, budget `LE 300000` | `store=null` dù câu yêu cầu “ở A” |

Kết quả qualification là **3/5** nếu tính ba control trùng byte. Bộ kiểm giữ nguyên assertion và chặn development trước lần gọi đầu tiên. Hai request tốn 2.477 token provider báo. Bằng chứng đủ để xác định trường sai nhưng chưa tách được ảnh hưởng của từng chỉ dẫn trong prompt. Không lấy SKU, role hoặc store từ nhãn để bổ sung vào output. [Hai slot live](results/gate-b-autonomous-07-budget-slots.json) · [Manifest hai request](results/gate-b-autonomous-07-budget-slots.manifest.json) · [Ba control live](results/gate-b-autonomous-06-action-hint.json)

### B2 và hồi quy

Replay offline ở cap 5 qua chính Phase 3C tái sử dụng action `detail` thu được từ một lượt live và action `preview` từ pilot. Simulator chấp nhận bốn `detail` và một `preview`. Replay xác nhận observation của cả năm action có trong request kế tiếp và parser nhận quyết định cuối với operator LE. Hai lượt có observation đều nằm trong trần reserve 8.000. Đây là bằng chứng tích hợp offline, gồm quyết định cuối được cung cấp làm fixture. Vẫn cần chứng minh model thật tự đi đến quyết định sau observation. [Replay và kiểm tra manifest](../../../../ai-service/tests/test_gate_b_development.py)

Kiểm thử AI service **256/256** và Ruff scoped đều qua. Giữ kết quả backend 35/35, Python handoff 21/21, Phase 3F adapter 21/21 và ma trận 100 ca của revision cũ. Cấu hình cũ qua pilot nhưng chưa chứng minh vòng adaptive B2. Held-out vẫn đóng và không bật billing.

### Giới hạn thực thi

Ngày 02/12 có **7 HTTP attempts**, tất cả HTTP 200, tổng **7.563 token** provider báo. Header cuối ghi **993 request/ngày** và **6.695 token/phút** còn lại tại thời điểm đo. Blocker hiện tại là **trần 30 lượt chẩn đoán của standing authorization**. Ledger ghi tổng chẩn đoán **30/30 attempts**, reserve **127.608/150.000 token**, usage đã biết **32.360 token**. Toàn nhiệm vụ đạt **86 HTTP attempts**, reserve **505.919/2.000.000 token**, usage đã biết **124.491 token**. [Standing authorization và lịch sử block](results/gate-b-autonomous-ledger.json)

Để tiếp tục live trên revision kế tiếp cần tăng trần chẩn đoán ít nhất hai request. Chỉ hai slot sai cần wire mới nếu model, schema, input và assertion của ba control giữ nguyên. Lượt tiếp theo cần kiểm riêng phân biệt tên role với mã SKU và bắt buộc ghi store khi được nêu. Sau qualification 5/5 mới chạy development live và đo khả năng B2 dùng preview rồi đi tiếp sau observation. Lệnh ngày 30/11 dưới đây đã được thực hiện ngày 02/12 và chỉ còn giá trị tái lập lịch sử.

## Điều tra capability

| Lượt | Biến thay đổi | Kết quả quan sát |
| --- | --- | --- |
| Chẩn đoán v3, LT/LE | Hai wire hash cũ. Ghi error body đã lọc và rate headers | Cả hai HTTP 400 `json_validate_failed`; `failed_generation` là chuỗi rỗng, usage thiếu |
| Reasoning low, LT/LE | Chỉ thêm `reasoning_effort=low`, cap giữ 512 | Cả hai HTTP 200, finish `stop` và hợp schema; mapper từ chối collection `null` |
| Grounded prompt, toàn block | Hướng dẫn tường minh STORE, SKU, units và cách thể hiện collection | 4/5. LE đúng STORE/SKU/units/budget nhưng roles vẫn `null` |
| Collection bắt buộc, toàn block | Roles và required luôn là JSON array; giữ prompt và reasoning | 4/5. Mapper LE qua, role từ catalog còn thiếu trong output |
| Catalog join, toàn block | Prompt yêu cầu đối chiếu SKU và quantity với catalog, ghi role ngay cả khi câu nói chỉ nêu SKU | **5/5**, gồm LT, LE, lookup, stock, preview |

Hai lỗi 400 ban đầu xảy ra ở provider. Đối chứng đổi riêng reasoning effort cho thấy cấu hình ảnh hưởng khả năng nhận completion hợp schema ở cap 512. Provider không cung cấp nội dung sinh thất bại hoặc usage cho hai lỗi, nên chưa chứng minh truncation. Những lỗi sau khi nhận HTTP 200 là khác biệt schema/mapper hoặc semantic có thể xác minh trực tiếp. Không đổi nhãn development hay bổ sung role bằng mapper. [Chẩn đoán v3](results/gate-b-autonomous-01-diagnostic.json) · [Reasoning low](results/gate-b-autonomous-02-low.json) · [Grounded](results/gate-b-autonomous-03-grounded.json) · [Collection](results/gate-b-autonomous-04-resolved.json) · [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Groq Reasoning](https://console.groq.com/docs/reasoning)

## Phạm vi xác minh và quota

Source auth và migration giữ bằng chứng backend trước đó. [Backend 35/35, adapter 21/21 và handoff 21/21](09_gate_b_closeout.md#backend-và-development)

Standing authorization giới hạn diagnostic/remediation ở 30 attempts và 150.000 token reserve. Tổng reserve gồm development tối đa 2.000.000. Công cụ sinh permit ngắn hạn theo đúng hash và model cho mỗi block, ghi reserve vào ledger trước khi gửi, và phát hiện phiên khác dùng cùng ledger. Header provider quan sát được xác nhận 8.000 TPM và hạn mức 1.000 request theo ngày. Usage thiếu được hạch toán theo reserve trong bảo vệ quota local. Retry bằng 0. [Ledger](results/gate-b-autonomous-ledger.json) · [Groq Rate Limits](https://console.groq.com/docs/rate-limits)

Runtime dùng cùng selector và mapper ở app và Phase 3C khi bật opt-in. Các nhánh config của từng thí nghiệm được ghi trong manifest. Ba control giữ bytes v2. Live B1/B2 tiếp tục dùng envelope best effort của protocol, với slot sub-schema và mapper dùng chung. Held-out chưa mở.

Cấu hình được đóng băng để chạy development là GPT-OSS 20B, revision `slot-wire-v3-low-catalog-roles`, nhiệt độ 0, cap 512, reasoning `low` cho slot, strict cho SlotWire và retry 0. Pilot cuối đạt **5/5**, tổng **5.408 token provider báo** trên cả 5 response. Đây là tổng lượt pilot, không thay cho kết quả B0-LLM/B1/B2. [Pilot đã chọn](results/gate-b-autonomous-05-catalog.json) · [Exact-wire manifest](results/gate-b-autonomous-05-catalog.manifest.json)

| Probe live | Semantics đã đối chiếu | Input / output token | Latency gateway |
| --- | --- | ---: | ---: |
| LT | `basket`, cửa hàng `A`, `< 360.000 VND`, một `rửa`, một `dưỡng`, không khai báo tổng units hay SKU bắt buộc | 1.195 / 318 | 1.069 ms |
| LE | `basket`, cửa hàng `A`, `≤ 300.000 VND`, `R2` bắt buộc, hai units và role `rửa × 2` theo catalog | 1.199 / 203 | 1.080 ms |
| Lookup | Intent `tracking` | 832 / 266 | 665 ms |
| Stock | Action JSON `stock`, target `R2` | 411 / 276 | 836 ms |
| Preview | Action JSON `preview`, basket key `D2+R1` | 416 / 292 | 943 ms |

Cả năm response có HTTP 200, finish `stop`, hợp schema trước và sau chuẩn hóa và khớp assertions. Mapper chạy trên hai probe slot. Cả hai kiểm cả các ô vắng mặt, gồm ingredient tránh, coupon, thương hiệu, SKU ưu tiên và minimize price. Hai action là JSON được ứng dụng xác thực, với contract v2. [Các assertion và raw response](results/gate-b-autonomous-05-catalog.json)

Năm block capability trên dùng **19 attempts** và reserve **75.410 token**. Provider báo **18.062 token** trên 17 response. Hai lỗi 400 thiếu usage, được hạch toán thêm 9.398 token theo reserve cho giới hạn local. [Ledger](results/gate-b-autonomous-ledger.json)

## Development live · cấu hình đã đóng băng

Phase 3C dùng cùng 25 utterance, snapshot, quyền đọc, top-4 và 14 logical tool calls. Main gồm B0-LLM, B1 RAG và B2 ReAct với cap 2, sensitivity dùng B2 cap 5. Oracle và metric dùng scorer Phase 3C, giữ ranh giới giữa đề xuất thô và hậu kiểm. Chạy đủ **100/100 điểm chấm** từ 19:49 đến 20:03 ngày 30/11/2026 (UTC+7). [Scorecard, rows, raw responses và wire hashes](results/gate-b-autonomous-development.json)

| Arm và cap | Intent | Slot exact | Slot F1 | Budget op | Schema trên HTTP 200 | Raw basket goal | Sau gate | HTTP attempts | Token báo cáo | p50 / p95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B0-LLM / 2 | 13/25 | 2/25 | 0,636 | 11/15 | 16/16 | — | 5/23 | 20 | 24.244 | 986 / 1.189 |
| B1 RAG / 2 | 14/25 | 1/25 | 0,610 | 12/15 | 16/20 | 2/3 | 3/23 | 20 | 36.921 | 967 / 1.183 |
| B2 ReAct / 2 | 4/25 | 1/25 | 0,333 | 3/15 | 4/8 | — | 2/23 | 8 | 15.600 | 981 / 1.392 |
| B2 ReAct / 5 | 4/25 | 1/25 | 0,333 | 3/15 | 4/8 | — | 2/23 | 8 | 15.366 | 1.014 / 1.195 |

Ma trận ghi **56 attempts**, 52 HTTP 200 và bốn HTTP 400. Provider báo **92.131 token** trên 52 attempts. Số token trong bảng gồm 1.979 từ raw receipt của B1 U19. Scorecard Phase 3C ghi 34.942 token cho B1 vì gateway không đính usage vào event khi loại output chưa hoàn tất. Bốn attempts thiếu usage được hạch toán theo reserve **23.254 token**. Ma trận có 0 HTTP 429 và 0 egress có dữ liệu bị privacy guard chặn. Đo latency từng HTTP attempt, không tính thời gian đợi giữa các request.

- **B0-LLM.** Groq trả `json_validate_failed` cho U04, U06, U19 và U04-LT. Cả bốn `failed_generation` là JSON parse được và cùng vi phạm `soft.description` (`string_too_short`). Đây là lỗi schema có field cụ thể trong development. Hai lỗi đầu tiên ở diagnostic lịch sử có `failed_generation` rỗng nên vẫn thiếu bằng chứng ở mức field.
- **B1 RAG.** Bốn trong 20 HTTP 200 không qua parser. U07 có `slots.soft.description=""`, cùng lỗi contract mô tả dù Groq nhận best effort. U19 có finish `length` và 512 completion token. Đây là ca xác nhận chạm cap. Raw và mã lỗi của các ca còn lại nằm trong artifact.
- **B2 ReAct.** Mỗi cap có 12 ca dừng trước egress vì reserve theo byte vượt 8.000, bốn HTTP 200 sai cấu trúc, và 0 action đề xuất. Các lỗi đã đối chiếu gồm `final.slots.answer` cùng metadata đặt sai tầng, thiếu `final.slots.budget.description` và `final.slots.soft.description` rỗng. Sensitivity cap 5 cho cùng tỷ lệ outcome với cap 2 trong lần thử này. Chưa có bằng chứng để chọn cap hoặc kết luận B2 không cần lượt adaptive.

## Sửa theo kết quả development

Bản `slot-wire-v3-low-catalog-descriptions` dùng prompt ngắn hơn và JSON gọn. Prompt yêu cầu description không rỗng, dùng từ `none` cho mô tả khi không có preference và giữ các giá trị preference ở `null`. Mapper giữ ràng buộc tổng units mâu thuẫn với tổng role khi người dùng thực sự nêu cả hai, để bộ giải kiểm tra tính khả thi. Duplicate role và duplicate JSON member vẫn bị từ chối. Cả 20 first turns B2 đủ điều kiện gửi qua privacy guard đều nằm dưới 8.000 token reserve khi kiểm offline.

- **B0-LLM LT/LE tại Phase 3C.** Hai ca U04-LT và U04 chuyển từ HTTP 400 sang HTTP 200, finish `stop` và khớp toàn bộ các slot mà scorer Phase 3C chấm. Tổng 2.622 token. Latency lần lượt 927 ms và 759 ms. [Đối chứng live LT/LE](results/gate-b-autonomous-development-description-slots-check.json)
- **B2 first turn tại Phase 3C.** U04 trả HTTP 200 và qua schema action trong 883 ms, dùng 2.013 token. Model đề xuất bốn `preview`, nhưng đưa basket key vào `target`. Cả bốn bị validator của simulator từ chối với `invalid_arguments`. Lượt chẩn đoán chỉ cấp một HTTP attempt. [B2 raw response và action trace](results/gate-b-autonomous-development-description-check.json)
- **Bản chờ nghiệm thu.** `slot-wire-v3-low-catalog-descriptions-actions` bổ sung chỉ dẫn B2 để `preview` dùng `basket_key` và `target=""`, giữ GPT-OSS 20B, 512 output, retrieval và quyền tool. Cùng U04, lượt chẩn đoán HTTP 200, finish `stop`, 2.100 token, 868 ms. Model chuyển sang bốn action `detail` đúng contract và cả bốn simulator call trả 200. Lượt này xác nhận B2 có thể phát và thực thi read action trong phạm vi, còn `preview` qua envelope B2 và quyết định sau observation cần kiểm live. Ba pilot control giữ wire hash v2. [B2 action trace](results/gate-b-autonomous-development-action-hint-check.json) · [Plan với wire bodies và hashes](results/gate-b-autonomous-06-action-hint.plan.json)

## Kiểm thử hồi quy

`uv run --offline --locked pytest -q` đạt **239/239**, exit 0. Ruff trên các module và test thay đổi đạt exit 0. Test kiểm cả mapper canonical, role trùng, null/empty, duplicate JSON members trước khi parse, giữ wire hash của action control, runtime opt-in và khả năng replay checkpoint development qua cùng wire hash. Phase 3C mock chạy riêng 200 ca, mọi metric ngoài latency khớp dry run ngay trước thay đổi. NestJS/DB 35/35, Python handoff 21/21 và Phase 3F adapter 21/21 dùng bằng chứng đã có. [Kiểm thử slot và runtime](../../../../ai-service/tests/test_slot_wire.py) · [Kiểm thử checkpoint](../../../../ai-service/tests/test_gate_b_development.py) · [Bằng chứng backend](09_gate_b_closeout.md#backend-và-development)

## Quota và lệnh tiếp tục đã ghi ngày 30/11/2026

Tổng diagnostic/remediation **23/30 attempts**, reserve **100.542/150.000 token**, provider báo **24.797 token**. Cả nhiệm vụ dùng **79 attempts**, reserve **478.853/2.000.000 token** và **116.928 token** do provider báo. Credential hiện có thực thi được trên Free Plan đã được chủ tài khoản xác nhận. Header cuối ghi **925 request ngày còn lại** và **5.784 token phút còn lại** tại thời điểm đo. Billing không được bật và held-out chưa mở.

Groq trả số dư request/ngày và token/phút trong header. Guard đối chiếu trần 200.000 token/ngày từ Limits và hạch toán 192.523 token trong 24 giờ, kể cả các lượt trước vòng ủy quyền và reserve thay cho usage thiếu. Còn **7.477 token** theo sổ local, trong khi block 5 mới cần reserve **17.468 token**. Lệnh chạy thật dừng ở `Conservative daily token envelope exhausted` trước khi gửi request. Số dư ngày từ Console chưa được đo trực tiếp. [Groq Rate Limits và ý nghĩa từng header](https://console.groq.com/docs/rate-limits)

Theo timestamp trong ledger, quỹ local đủ cho block 5 sớm nhất khoảng **17:35 ngày 01/12/2026 (UTC+7)** nếu không có usage mới. Cửa sổ ủy quyền nội bộ được gia hạn một lần để qua các ngày quota, đến **19:36 ngày 03/12/2026 (UTC+7)**. Trần attempt, reserve và điều kiện Free Plan tiếp tục áp dụng. Chạy block 5 rồi chạy development trên cùng revision vào cửa sổ đủ quota. Nếu development dừng giữa chừng, chạy lại đúng lệnh thứ hai, giữ nguyên checkpoint.

```powershell
Set-Location 'D:/VS_Code/DUT/PBL6/ai-service'
uv run --offline --locked --env-file .env python -m research.gate_b_autonomous strict-slots-catalog-descriptions-actions gate-b-autonomous-06-action-hint.json
if ($LASTEXITCODE -eq 0) {
    uv run --offline --locked --env-file .env python -m research.gate_b_development gate-b-autonomous-06-action-hint.json --output gate-b-autonomous-development-action-hint.json
}
```

Development runner tự yêu cầu pilot **5/5** trước khi dispatch. Điều kiện còn lại của Gate B là xác minh action arguments và hành vi adaptive trên cấu hình mới, rồi đọc scorecard development mới để quyết định cấu hình. [Ledger và cửa sổ ủy quyền](results/gate-b-autonomous-ledger.json)
