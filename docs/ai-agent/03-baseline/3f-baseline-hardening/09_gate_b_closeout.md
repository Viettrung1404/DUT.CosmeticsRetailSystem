# 09 · Nghiệm thu Gate B

Ngày 30/11/2026. **Gate B BLOCKED.** Đã chạy đúng block v3 được duyệt một lần. Cả hai probe ngân sách bị provider từ chối ở bước kiểm JSON. Backend hiện qua đủ contract suite, gồm thu hồi phiên sau logout và refresh rotation.

| Điều kiện | Trạng thái | Bằng chứng |
| --- | --- | --- |
| Slot capability GPT-OSS 20B | **FAIL** | 3/5 toàn block. Hai probe slot chưa có output hợp lệ để chấm |
| Lookup và JSON action controls | **PASS** | 3/3, wire bytes giữ đúng v2 |
| Backend contract | **PASS** | NestJS/DB 35/35, Phase 3F 21/21, handoff Python 21/21 |
| Runtime và integration offline | **PASS** | Router, gateway, AgentRuntime và cả ba arm opt-in dùng mapper v3 qua replay. Phase 3C matrix mock chạy đủ 200 rows |
| B0-LLM/B1/B2 development live | **NOT RUN** | Cần model qua pilot và permit riêng cho development |
| End-to-end Gate B | **BLOCKED** | Còn slot capability và development live. Held-out chưa mở |

## Lượt GPT-OSS 20B v3

Preflight chạy **41 tests** và đối chiếu cấu hình, toàn bộ request/wire/prompt/schema/config hash, cùng bytes ba control. Permit ngắn hạn gắn với manifest SHA-256 `1346f133f0f5433c09c4ae8016cd8a01acb666febccd829f6b320b5c44358469`. Chỉ hai slot dùng `strict: true`. Lượt chạy thực dùng `slot-wire-v3`, cap 512, 8.000 TPM, tổng reserve **17.202 token**, retry 0. Runner chạy theo các cửa sổ cách nhau 61 giây sau khi cửa sổ trước hoàn tất. Cửa sổ LT reserve 4.692, LE reserve 4.706 và ba control reserve 7.804. [Permit plan](results/gate-b-slot-v3-permit-plan.json) · [Wire bodies](results/gate-b-slot-v3-wire-bodies.json)

| Probe | HTTP, finish reason | Raw schema / mapper / semantic | Provider input/output |
| --- | --- | --- | --- |
| LT | 400, không cung cấp finish reason | `json_validate_failed`, chưa có output để chấm | Unknown |
| LE | 400, không cung cấp finish reason | `json_validate_failed`, chưa có output để chấm | Unknown |
| Lookup | 200, stop | Hợp schema, mapper slot không áp dụng, khớp intent | 832 / 266 |
| Stock | 200, stop | Hợp schema, mapper slot không áp dụng, khớp tool và args | 411 / 283 |
| Preview | 200, stop | Hợp schema, mapper slot không áp dụng, khớp tool và args | 416 / 292 |

**5 attempts thật, 0 retry.** Usage được báo trên 3/5 phản hồi là **1.659 input / 841 output token**. Hai ca lỗi có usage unknown. Latency client p50 **1.007,23 ms**, p95 **1.292,08 ms**. Trace giữ timestamp provider trả cho ba completion và thời điểm kết thúc block. Hai lỗi thiếu timestamp provider, và phiên bản runner tại thời điểm dispatch chưa lưu thời điểm gửi riêng từng probe. HTTP 400 lặp lại ở cả LT lẫn LE với strict schema đã được Ajv kiểm offline. Kết quả chứng minh provider không trả JSON để mapper chấm. Chưa có bằng chứng xác định field gây lỗi, model hiểu sai LE hoặc output chạm cap 512. [Live trace](results/gate-b-slot-v3-live.json) · [Replay offline](results/gate-b-slot-v3-closeout-replay.json)

Runner được bổ sung sau lượt này để lưu thời điểm trước từng probe và field paths/type từ `failed_generation` nếu provider trả candidate JSON. Bộ thu thập tách artifact chẩn đoán khỏi kết quả chấm, không lưu nội dung candidate từ trường lỗi. Không đổi DTO, mapper, prompt, schema, model hoặc wire của block đã chạy. Lượt live trên áp dụng cho cùng wire v3 và evaluator v3. [Runner](../../../../ai-service/research/gate_b_probes.py)

## Backend và development

Nạp lại source hiện tại trên instance cô lập và giữ nguyên schema/fixture. Bản sửa auth hiện có dùng DB để kiểm tra tính hiệu lực phiên thay cho cache local, và rotation thu hồi phiên cũ trong transaction trước khi tạo phiên mới. Mình bổ sung assertion HTTP 401 đối với access token cũ ngay sau rotation vào contract suite. Cả kiểm tra này và assertion sau logout đều qua. Đối chiếu hash xác nhận source auth vẫn khớp evidence đa instance đã lưu, còn harness `validate.cjs` khác do assertion mới. [Hash và xác minh 401](results/gate-b-closeout-backend/verification.json) · [Trace auth đa instance](results/gate-b-backend/auth-revocation.json)

| Suite | Kết quả và attempts |
| --- | --- |
| NestJS/DB | **35/35**, 56 HTTP requests, exit 0. Bao gồm detail active/inactive và auth lifecycle |
| Handoff Python | **21/21**, 22 requests đến NestJS và 3 requests đến fault server, exit 0 |
| Phase 3F live adapter | **21/21**, 27 requests đến NestJS, exit 0 |

Product detail giữ trạng thái PASS. Evidence hiện tại kiểm lại endpoint và evidence migration cũ xác minh 45 migrations trên DB hiện hữu lẫn DB sạch. [NestJS summary](results/gate-b-closeout-backend/nest-summary.json) · [Handoff](results/gate-b-closeout-backend/handoff.json) · [Phase 3F](results/gate-b-closeout-backend/phase3f.json) · [Migration](results/gate-b-backend/migration.json)

Development live vẫn đứng sau capability gate. Dry run theo protocol hiện có bắt được 84 first-turn bodies, 16 trường hợp dừng trước LLM và 4 body bị loại ở bước privacy/quota. Tập 80 first turns đủ điều kiện sơ bộ, chia **60 main** với reserve **352.818 token** và **20 sensitivity** với reserve **140.123 token**. B2 còn tối đa 20 lượt adaptive ở main và 80 ở sensitivity, với wire hash và reserve chính xác phụ thuộc observation. Đây là dự toán ledger với dữ liệu development, chưa có permit và chưa đủ quota một ngày Free Plan theo reserve. Chưa dùng kế hoạch này để chọn model, bỏ ca khỏi scorecard hoặc chấm tuning. [Manifest development offline](results/gate-b-closeout-development-plan.json)

## Lệnh đã chạy

- Từ ai-service, `uv run --offline --locked pytest -q tests/test_slot_wire.py tests/test_gate_b_probes.py tests/test_llm_baselines.py` chạy preflight. Sau đối chiếu manifest, `uv run --offline --locked --env-file .env python -` gọi `research.gate_b_probes.live(...)` với permit tạm và runner mặc định. Process exit **0** và trace ghi 3/5 theo semantic scorecard.
- Từ repo root, `node backend/test/live-contract/run.cjs stop`, `start`, `test`, và `& .\ai-service\.venv\Scripts\python.exe backend/test/live-contract/check_adapter.py` đều exit **0**. Phase 3F dùng `uv run --offline --locked python -m research.live_contract_validation --output ../.tmp/backend-live-contract/gate-b-closeout-phase3f.json`, exit **0**.
- Từ ai-service, gọi `research.phase3c.offline()` với output riêng `../.tmp/gate-b-closeout-development`, exit **0**. Lượt cuối `uv run --offline --locked pytest -q` đạt **227 tests**, exit **0**. Ruff check hai file chẩn đoán và replay v3 đều exit **0**. [Hash source, plan và traces](results/gate-b-closeout-verification.json)

## Bước tối thiểu theo roadmap

Duyệt riêng **2 request chẩn đoán** LT và LE cho GPT-OSS 20B, giữ nguyên hai wire hash v3 và cap 512, reserve **9.398 token**, 8.000 TPM, hai cửa sổ, retry 0. Mục tiêu thu tín hiệu `failed_generation` để xác định lỗi provider/schema trước khi đổi cấu hình. Block năm probe đã dùng hết 5 attempts. Development live chỉ bắt đầu sau khi model vượt capability và có permit riêng. [Permit plan chẩn đoán](results/gate-b-slot-v3-diagnostic-permit-plan.json)

Hồi quy offline chạy runner qua gateway HTTP với hai phản hồi 400 giả lập. Runner gửi đúng hai wire hash ở giây 0 và 61 của đồng hồ test, giữ nguyên status và ghi đường dẫn lỗi, bỏ giá trị từ candidate lỗi và credential khỏi artifact. Permit có tập hash sai bị từ chối trước khi dispatch. Các test này kiểm chứng đường thu thập. Việc Groq có thực sự cung cấp `failed_generation` cho hai probe vẫn chờ lượt chẩn đoán. `uv run --offline --locked pytest -q tests/test_slot_wire.py tests/test_gate_b_probes.py tests/test_llm_baselines.py` đạt **43 tests**, exit **0**, với 0 HTTP thực. [Hồi quy](../../../../ai-service/tests/test_slot_wire.py)
