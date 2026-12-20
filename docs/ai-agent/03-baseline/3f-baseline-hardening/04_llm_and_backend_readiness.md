# Readiness của LLM và backend

## Nghiệm thu theo standing authorization

**02/12/2026 · Gate B CLOSED/PASS trên development.** Audit xác minh **5/5** bằng chứng live trùng wire hash, **100/100** ca development, backend **35/35** và một chuỗi B2 cap 5 qua oracle sau bốn báo giá. Baseline đã khóa. Block L của Phase 5 còn khóa theo release tích hợp. [Final audit](10_gate_b_final_report.md) · [Baseline freeze](results/gate-b-baseline-freeze-v1.json)

## Slot contract v3

Block live v3 đã chạy với permit được duyệt và đạt **3/5**. Lookup, stock và preview đều đạt. Hai slot LT/LE nhận HTTP 400 `json_validate_failed` trước khi có output để chấm. Backend contract đạt **35/35**, gồm HTTP 401 sau logout và refresh rotation. Gate B vẫn BLOCKED ở slot capability và development live. [Closeout](09_gate_b_closeout.md) · [Trạng thái v3](results/gate-b-slot-v3-status.json)

## Cập nhật Gate B ngày 30/11/2026

**Gate B vẫn BLOCKED.** Pilot v2 của GPT-OSS 20B đạt **4/5**, gồm cả stock và preview. Ca ngân sách LE trả `json_validate_failed`; chưa có model được chọn hoặc tuning development. Migration product detail đã được xác minh trên DB hiện hữu và DB sạch. Phase 3F adapter đạt **21/21**, NestJS/DB đạt **34/35** và còn ca thu hồi phiên sau logout. Báo cáo bên dưới giữ mốc lịch sử trước khi xử lý các blocker. [Báo cáo kiểm chứng mới](07_gate_b_remediation.md) · [Trạng thái machine-readable](results/gate-b-remediation-status.json)

## Real LLM capability pilot · Đã đo, chưa đạt

Ngày 30/11/2026, request đọc metadata `GET /openai/v1/models/openai/gpt-oss-20b` xác thực key Groq và trả HTTP 200 với model active. Ảnh Organization Limits hiển thị **30 RPM, 1.000 RPD, 8.000 TPM và 200.000 TPD**. Trước khi dispatch, chủ dự án xác nhận tài khoản dùng Free Plan, quota chưa dùng và limit vẫn nguyên theo bảng. Bằng chứng về quota trước pilot là xác nhận của chủ dự án và ảnh Console. Provider chưa trả số dư hoặc thời điểm reset trực tiếp cho lượt này. [Models API](https://console.groq.com/docs/api-reference#models) · [Rate limits](https://console.groq.com/docs/rate-limits)

GPT-OSS 20B là ứng viên đầu tiên vì key đã xác thực metadata, trọng số có license Apache 2.0 và Groq công bố hỗ trợ JSON Schema theo chế độ best effort mà gateway đang dùng. Hai probe tool chấm JSON action do model sinh để ứng dụng thực thi. Năm probe Phase 3C dùng dữ liệu synthetic/public theo phạm vi đã xem xét. Quyết định chọn model chờ số đo tiếng Việt, intent/slot, schema, tool args, token usage và latency thực. [Structured outputs](https://console.groq.com/docs/structured-outputs) · [License](https://huggingface.co/openai/gpt-oss-20b/blob/main/LICENSE) · [Groq data policy](https://console.groq.com/docs/your-data)

Permit tạm chỉ duyệt năm wire hash Groq từ Phase 3C, tối đa 5 attempts, reserve tổng **18.984 token**, 512 completion token/request và retry bằng 0. Pilot dùng `--pace` với trần 8.000 TPM. Nhãn revision lấy từ trường created của catalog để nhận diện lượt thử. Lượt thử chưa xác minh được deployment revision từ completion.

Lượt đầu dừng ở probe `strict` khi Chat Completions trả **HTTP 403 sau 237,57 ms**. Hai request chẩn đoán tiếp theo cũng trả 403. Bộ đọc lỗi tạm của lần chẩn đoán đầu đóng response stream quá sớm nên lần đó chỉ xác nhận được status. [Trace lượt đầu](results/real-groq-pilot.json) · [Chẩn đoán](results/real-groq-diagnostic.json)

Chẩn đoán tái hiện 403 dạng text/plain ở Chat Completions, có header Cloudflare và không có request ID của Groq. Phép kiểm đối chứng trên endpoint metadata dùng cùng key và Python transport cho kết quả **Cloudflare 1010 với User-Agent mặc định của urllib** và **HTTP 200 với User-Agent nhận diện GlowUp**. Gateway nay tự gửi User-Agent mô tả ứng dụng. Phép đo lưu status và tín hiệu đã lọc. [Diagnostic evidence](results/real-groq-diagnostic.json) · [Cloudflare Error 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/)

Lượt chạy lại qua Chat Completions đã thực hiện đủ **5 request**, có **4 HTTP 200**, **3 output hợp schema** và **2/5 probe khớp kỳ vọng**. Hai ca đạt là ngân sách bao gồm ngưỡng và intent tra đơn. Ca ngưỡng nghiêm ngặt nhận HTTP 400. Ca action stock sai schema, ca action preview hợp schema nhưng không khớp trường kỳ vọng. Hai probe JSON action đều chưa đạt. Groq báo **3.549 input token và 1.325 output token** trên 4 response có usage. Latency client của 5 attempts có p50 **1.141,03 ms** và p95 **2.083,95 ms**. Đây là pilot nhỏ với dữ liệu synthetic/public. Model chưa đủ điều kiện chọn để tune các baseline. [Live rerun](results/real-groq-pilot-identified-client.json) · [Readiness record](results/real-model-status.json) · [Mock Phase 3C](../3c-llm-baselines/README.md)

Sau khi pilot đạt, so B0-LLM, B1 RAG và B2 ReAct theo các ca development ghép cặp với cùng revision, retrieval top-4, snapshot, quyền đọc, trần 14 logical tool calls và 512 output token/request. Block chính dùng cap 2. Sensitivity B2 dùng cap 5 trên dev. Đo intent, hard-slot F1, operator/amount, schema, tool contract, outcome, HTTP attempts, token, latency và lỗi theo arm. B2 sinh payload theo observation, mỗi body cần đi qua phê duyệt hash của gateway. [Baselines Phase 3C](../3c-llm-baselines/README.md)

## Backend live · PASS WITH CONDITIONS cho phần đã kiểm

Đã dùng deployment NestJS có sẵn tại **127.0.0.1:3101**, không tạo lại môi trường test. Trước HTTP, kiểm tra Docker project `glowup-live-contract`, volume riêng, endpoint TCP loopback 55434, DB `glowup_readiness_test`, role `glowup_test`, schema `readiness_ai_contract_v1`, fixture và cluster fingerprint khớp ở cả hai phía. Lượt chạy độc lập của AI adapter lưu **19/21 ca đạt và 27 HTTP attempts**. Tất cả 21 ca khớp số attempt dự kiến theo fan-out 3D, kể cả local refusal 0, availability/preview 2 và warehouse refusal 1. p50 **44,35 ms** và p95 **92,67 ms** trên 27 attempts loopback ở lượt này, gồm 4xx/5xx, chưa tính health/login. Orders, reservations, coupon usages, payments và outbox không đổi. [Live trace đã lọc](results/live-contract.json) · [Handoff](../backend-test-environment/05_ai_agent_integration_handoff.md)

- **Product detail 500.** Hai ca full/partial trong lượt 3F đều nhận `upstream_error`; lần xác minh của harness cũng gặp 500 với các slug missing/inactive. Log cô lập ghi SQLSTATE 42703, query truy cập `products.video_url`; Prisma model khai báo trường nhưng migration history của DB mới chưa tạo cột. Đề xuất migration riêng được duyệt và regression trên DB sạch. Không tạo fallback từ trường ingredient cấp product để suy Full INCI. [Đối chiếu API](../backend-test-environment/03_api_contract_validation.md) · [Catalog SQL](../../../../backend/src/modules/products/application/services/public-catalog.service.ts:364)
- **Auth.** Lượt 3F xác nhận tracking bearer sai → 401, tracking sai chủ → 404, return eligibility sai chủ → 403. Các kết quả 4xx chỉ đưa mã chuẩn hóa vào adapter. Handoff ghi nhận riêng JWT vừa logout vẫn được chấp nhận trong một phép thử. Cache session 15 giây là nguyên nhân phù hợp với source, cần quyết định invalidation và test riêng nếu yêu cầu thu hồi tức thì. Không sửa guard backend. [JWT guard](../../../../backend/src/core/guards/jwt-auth.guard.ts:88) · [Báo cáo cách ly và quyền](../backend-test-environment/04_security_and_isolation_report.md)
- **STORE, quote và lỗi vận chuyển.** Adapter chặn WAREHOUSE ở directory kể cả backend resolver raw có thể báo giá cho kho active. Explicit STORE East/West, echo lựa chọn, usePoints 0, coupon hợp lệ/hết hạn, và tiền hàng đã bỏ shipping qua live. Missing inventory row và zero cùng trả 0. Handoff kiểm timeout, 429 và 503 ở HTTP fault server riêng, tách khỏi NestJS attempts. [Kết quả API](../backend-test-environment/03_api_contract_validation.md) · [Live trace](results/live-contract.json)

Bộ bàn giao rộng hơn đạt 30/35 assertions NestJS/DB với 55 HTTP attempts, và 18/21 ca adapter gồm ba ca detail lỗi cùng ba ca fault injection. Lượt 3F dùng 21 ca khác, gồm hai ca detail và các phép kiểm principal/fan-out trực tiếp, nên giữ hai scorecard riêng. Hai bộ xác nhận cùng lỗi schema và cùng contract đọc đã đối chiếu. [Completion report của môi trường test](../backend-test-environment/06_completion_report.md)

### Checklist

- Chỉ dùng deployment do chủ dự án chỉ định. Kiểm cluster identity từ Docker và TCP trước khi gọi NestJS. Xác minh database/schema/role, loopback binding, fixture version, port, instance marker, readiness và không có job nền hoặc egress ngoài sandbox.
- Dùng luồng login test đã bàn giao. Token chỉ tồn tại trong process, không ghi vào artifact. Truy xuất cả guest và customer. Dùng owner/mismatch cases tại fixture A/B. Luồng thử chỉ gọi route đọc, POST preview/coupon và login để tạo phiên thử nghiệm.
- Đo từng attempt tại biên Python adapter → NestJS. Đếm auth/health riêng khỏi phép đo các tool. Latency là local loopback wall time, gồm response parsing nhẹ, có cả ca 4xx/5xx. Số HTTP downstream production cần telemetry khác.
- Kiểm biến động số dòng orders, reservations, coupon usages, payments và outbox trước/sau. Dữ liệu DB được kiểm bằng read-only queries trong schema đã xác minh. [Live adapter runner](../../../../ai-service/research/live_contract_validation.py)

~~~powershell
cd ai-service
uv run --offline --locked python -m research.live_contract_validation
~~~

Theo đề xuất 3D, cần correlation ID gắn trên từng inbound adapter call và propagation sang outbound HTTP. Dùng span riêng cho logical tool, adapter hops, nested service calls, retry và cache. Khi egress bị cấm và OpenSearch bị thay bằng SQL fallback, đo được biên adapter trong deployment test nhưng chưa đủ để suy ra nested HTTP ở deployment khác. [Đề xuất 3D](../3d-backend-contracts/backend-proposals.md)
