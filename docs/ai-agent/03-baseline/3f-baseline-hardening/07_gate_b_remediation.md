# 07 · Kiểm chứng lại Gate B

Ngày 30/11/2026. Các trace cũ ghi lại lỗi Cloudflare 1010 và kết quả 2/5 sau khi xử lý transport. Trace cũ chỉ có status, usage và điểm tổng hợp. Các trường response body, finish reason và sai khác cụ thể của lần cũ không thể khôi phục từ những file đó. Lượt chẩn đoán gửi lại đúng 5 wire hash cũ đã duyệt, chia thành block 3 ca lỗi và 2 ca đối chứng. Evidence mới được lưu riêng. [Trace gốc](results/real-groq-pilot-identified-client.json) · [Chẩn đoán 3 ca](results/gate-b-original-probe-diagnostic.json) · [Đối chứng 2 ca](results/gate-b-original-probe-controls.json)

## Lỗi theo probe

| Probe, wire cũ | Kết quả tái hiện | Usage input/output |
| --- | --- | --- |
| `strict` | HTTP 400, Groq `json_validate_failed`. Lỗi kiểm JSON đã sinh. Finish reason và output structured không được trả trong projection | Unknown |
| `inclusive` | HTTP 200, `stop`. Gateway cũ chấm đúng LE, 300.000đ và 2 đơn vị. JSON có hai member `hard.units`. Audit v2 báo lỗi member lặp và giữ semantic score chưa xác định | 770 / 432 |
| `lookup` | HTTP 200, `stop`, đúng intent `tracking` | 762 / 255 |
| `tool` | HTTP 200, `stop`. Model trả action stock với target R2 ở root, thiếu envelope `actions`. Validator báo `extra_forbidden` tại `basket_key`, `coupon`, `target` và `tool` | 1.006 / 309 |
| `quote` | HTTP 200, `stop`. Envelope hợp schema cũ, giá trị tool là `basket_price` thay vì `preview`. Registry runtime không có alias này | 1.011 / 332 |

Mỗi trace lưu prompt hash, schema hash, config hash, wire hash, latency, status, finish reason, field đã lọc, lỗi schema theo path và diff semantic nếu đủ điều kiện chấm. Tổng usage có báo của chẩn đoán là **3.549 input / 1.328 output**, còn request 400 là unknown. Replay dùng chính parser gateway với transport offline, đọc riêng `choices[0].message.content`. Audit v2 từ chối member lặp trước khi chấm và kiểm action theo đủ `tool`, `target`, `basket_key`, `coupon`. Quy tắc canonical hiện tại yêu cầu basket key đúng theo registry và không có alias tool. Ajv 2020-12 kiểm golden bằng chính JSON Schema trong từng wire body. [Audit schema](results/gate-b-wire-schema-audit.json) · [Replay ca lỗi](results/gate-b-diagnostic-replay.json) · [Replay đối chứng v2](results/gate-b-controls-replay-v2.json)

## Cấu hình và permit

Wire cũ thực gửi `json_schema` best effort với `strict: false`, 512 completion token và không gửi tùy chọn reasoning. Groq hỗ trợ strict mode cho GPT-OSS 20B, đòi toàn bộ properties required, object đóng và biểu diễn trường tùy chọn bằng null. Probe budget hiện có trường tùy chọn và `hard.roles` dạng map mở. Action schema v2 được đóng, đủ required và coupon nullable. Block v2 vẫn giữ best effort cho cả năm ca để cô lập thay đổi prompt và contract. Các ca tool dùng JSON action mà ứng dụng đọc, chưa dùng native tool calling. Groq API ghi effort mặc định là medium cho model này và hỗ trợ low/medium/high. `include_reasoning` chỉ điều khiển phần reasoning trong response. Hai ca action đều kết thúc `stop` và usage dưới 512, nên evidence không chỉ ra truncation ở hai ca đó. Ca HTTP 400 thiếu finish reason và usage. [Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Reasoning](https://console.groq.com/docs/reasoning) · [API Reference](https://console.groq.com/docs/api-reference)

Chủ dự án duyệt file plan có SHA-256 `4ad6738871b604f56b9d4b11c2440bcc5fd90f66753dad30a27fd5ac530e2751` cho đúng 5 wire hash v2. Permit chạy model `openai/gpt-oss-20b` trên Free Plan, reserve 15.378 token, trần 8.000 TPM, output cap 512 và retry 0. Các file chỉ lưu dữ liệu synthetic và hash. Timestamp `created` của response là metadata thời điểm tạo. Nhãn config `phase3c-action-contract-v2` cũng không định danh deployment revision của provider. [Permit plan](results/gate-b-revised-permit-plan.json) · [Wire bodies](results/gate-b-revised-wire-bodies.json)

## Kết quả live v2

| Probe | HTTP | Finish | Schema và semantic | Input/output token |
| --- | --- | --- | --- | --- |
| `strict` | 200 | `stop` | Hợp schema, khớp intent, LT và 360.000đ theo trường pilot chấm | 836 / 418 |
| `inclusive` | 400 | Unknown | `json_validate_failed`, không có output để chấm | Unknown |
| `lookup` | 200 | `stop` | Hợp schema, khớp intent tracking | 832 / 275 |
| `tool` | 200 | `stop` | Hợp schema, stock R2 trong đúng envelope, đối số phụ đúng contract | 411 / 276 |
| `quote` | 200 | `stop` | Hợp schema, preview D2+R1 trong đúng envelope, đối số phụ đúng contract | 416 / 292 |

Block v2 đạt **4/5**, trong đó **2/2 JSON action**. Usage được provider báo ở 4 response là **2.495 input / 1.261 output**. Lượt 400 có usage unknown. Latency client của 5 requests có p50 **1.138,98 ms** và p95 **1.186,99 ms**. Cả 4 response chấm được có `finish_reason=stop` và ghi model ID GPT-OSS 20B. Trong lượt này, tổng cộng có **10** inference HTTP attempts qua ba block và 2 response không có usage. Với audit v2, original diagnostic và controls có **1/5** qua toàn bộ kiểm tra vì raw LE bị lặp member, còn lượt historical báo **2/5** theo evaluator cũ. Hai phép đo dùng response khác nhau và cỡ mẫu nhỏ. [Live v2](results/gate-b-revised-pilot.json) · [Replay v2](results/gate-b-revised-replay.json)

Kết quả semantic ở đây chỉ bao phủ các trường đã định trước cho từng probe. Ví dụ, ca LT kiểm intent, op và amount. Output có thêm đề xuất minimize price và thiếu role có cấu trúc, các trường này nằm ngoài assertion LT gốc. Phần LLM của Gate B vẫn chưa đạt do structured output thiếu ổn định ở hai probe ngân sách. Evidence hiện tại chưa chứng minh lỗi do cap 512 hay cho thấy model sai nghĩa ở ca LE v2, vì provider chỉ trả lỗi kiểm JSON. Chưa tuyển model chính hoặc chạy main/sensitivity development block B0-LLM, B1, B2. Bước có thể kiểm tra tiếp là schema slot riêng tương thích strict mode, với roles biểu diễn theo kiểu đóng và phép ánh xạ giữ nguyên semantics. Block mới cần review wire hash và permit riêng. [Protocol Phase 3C](../3c-llm-baselines/README.md)

## Backend

Migration bổ sung đúng nullable `TEXT` cho `Product.videoUrl`. DB `glowup_readiness_test`, schema `readiness_ai_contract_v1`, role `glowup_test` được xác minh trên Docker project `glowup-live-contract`, tại TCP `127.0.0.1:55434`. Cluster fingerprint Docker/TCP là `983d58679740b46b`. DB hiện hữu chạy đủ **45 migrations**, giữ 4 product fixture. DB mới được tạo từ `template0`, có 0 bảng ở schema mục tiêu trước migration và cũng chạy đủ 45. New DB kiểm tra Prisma đọc được field. Instance NestJS hiện hữu tại `127.0.0.1:3101` trả readiness 200. [Migration](../../../../backend/prisma/migrations/20261130120000_add_product_video_url/migration.sql) · [DB evidence](results/gate-b-backend/migration.json)

| Scorecard | Kết quả | HTTP attempts |
| --- | --- | --- |
| Phase 3F adapter | **21/21**, gồm detail full/partial | **27** tới NestJS, không tính login/health |
| NestJS/DB handoff trước bản sửa auth | **34/35**, cả 4 detail assertions đạt | **55** tới NestJS |
| Python handoff, live cases | **18/18**, có một local refusal trước dispatch | **22** tới NestJS |
| Fault injection handoff | **3/3** | **3** tới fault server |

Product full, partial, missing ingredient trả 200, inactive trả 404. Adapter dùng `partial_or_unknown` cho ingredient coverage. Availability chỉ tính số lượng từ dòng của đúng STORE trong response cho cặp product/variant đã yêu cầu. Zero báo được cho cặp đó, nguyên nhân physical zero hay thiếu inventory row còn chưa phân biệt. Thiếu dòng STORE trả `None`/`store_not_returned`, giữ UNKNOWN ở lớp quyết định. Scope lỗi và sai schema tiếp tục bị từ chối. [Phase 3F live](results/gate-b-backend/phase3f-live-contract.json) · [NestJS summary](results/gate-b-backend/nest-http-summary.json) · [Handoff và faults](results/gate-b-backend/handoff-adapter-and-faults.json)

### Thu hồi phiên auth

Ca 34/35 trượt vì guard tái sử dụng kết quả kiểm phiên dương tính trong 15 giây. Handoff công bố thu hồi phiên khi logout và thu hồi access của phiên cũ khi refresh rotation, với hiệu lực sau khi thao tác hoàn tất. Guard hiện kiểm trực tiếp qua Prisma trên PostgreSQL primary mỗi lần xác thực. Truy vấn ràng buộc `sessionId` hoặc `sid` với chủ phiên, cờ thu hồi, hạn phiên và trạng thái tài khoản. Phiên bị thu hồi trả 401. Lỗi dependency khi kiểm quyền trên route private trả 503 `AUTH_DEPENDENCY_UNAVAILABLE`. Route public vẫn cho khách truy cập và chỉ gắn danh tính sau khi xác thực thành công. Cache mã quyền hiện có vẫn hoạt động sau bước kiểm phiên. [Auth contract](../../../../backend/docs/api/nextjs-expo-handoff.md) · [Guard](../../../../backend/src/core/guards/jwt-auth.guard.ts)

Logout đợi transaction thu hồi hoàn tất trước khi trả 200. Refresh HTTP thực hiện hai ghi trong cùng transaction, đánh dấu phiên cũ đã thu hồi và tạo phiên có `sid` mới. Refresh và logout khóa hàng user trước khi ghi session. Refresh chỉ consume đúng refresh token của phiên còn hiệu lực. Nếu logout commit trước, refresh đang chạy bị từ chối ngay cả khi đã đọc phiên còn active. Nếu refresh commit trước, logout bằng refresh token cũ áp dụng cho `sid` cũ. Cặp mới thuộc phiên thay thế và cần refresh token mới để logout phiên đó. Bản sửa tái sử dụng schema và claim hiện có. [Logout](../../../../backend/src/modules/auth/application/use-cases/logout.use-case.ts) · [Rotation](../../../../backend/src/modules/auth/application/use-cases/refresh-token.use-case.ts) · [Repository](../../../../backend/src/modules/auth/infrastructure/persistence/prisma-user-session.repository.ts)

**Auth đạt trên backend test biệt lập.** Hai process NestJS A/B dùng chung PostgreSQL primary tại `127.0.0.1:55434`, schema `readiness_ai_contract_v1`. Harness đối chiếu fingerprint TCP và Docker, kiểm readiness từng process và chạy B mới sau khi dừng B cũ. [Topology và trace đã lọc](results/gate-b-backend/auth-revocation.json)

| Kiểm tra | Kết quả |
| --- | --- |
| Logout trên A | Cùng access token trả 200 trên cả A/B trước logout, sau đó trả 401 trên cả A/B. B sau restart vẫn trả 401 và PostgreSQL lưu `isRevoked=true`. |
| Refresh rotation trên A/B | Hai request cùng refresh token trả 200 và 401. Access cũ trả 401 trên cả hai, access mới gắn `sid` mới trả 200 trên cả hai. Phiên đối chứng của người dùng khác tiếp tục trả 200. |
| Logout cạnh tranh refresh | HTTP logout trả 200, refresh trả 401. Access cũ trả 401 trên cả hai instance. Ca tích hợp PostgreSQL cố định thứ tự logout commit sau lượt đọc active của refresh và xác nhận refresh không tạo phiên thay thế. |
| Lỗi dependency | Unit test cho guard chấp nhận token một lần, sau đó DB lỗi. Route private trả 503, route public tiếp tục dưới danh tính khách. Unit test logout xác nhận lỗi ghi được truyền ra thay vì trả thành công. |
| NestJS/DB handoff | **35/35**, **55 HTTP requests**, giữ assertion 401 gốc, các kiểm tra ownership, guest và endpoint công khai. |

Mốc đồng bộ là response thành công được nhận sau khi transaction commit. Sau logout 200, các request mới được dispatch sau khoảng **0,03 ms** trên A và **1,03 ms** trên B. Kiểm thử giữ riêng các request đã được cho phép trước commit với các lượt kiểm quyền mới sau commit. Trace lưu thời điểm tương đối, endpoint, instance và HTTP status. [Trace auth](results/gate-b-backend/auth-revocation.json) · [Kết quả NestJS/DB sau bản sửa](results/gate-b-backend/nest-http-summary-after-auth.json)

Jest chạy **15 suite, 58 test đạt**, gồm tích hợp PostgreSQL. Type-check cấu hình build đạt. Type-check toàn bộ backend còn 7 lỗi ở các spec products, returns và shipping ngoài phần auth. Gate B vẫn chưa đạt vì scorecard LLM live v2 giữ **4/5**. [Lệnh, revision và hash source](results/gate-b-backend/auth-revocation.json)

## Phạm vi source và lệnh kiểm chứng

Workspace chứa thay đổi đang thực hiện ở Phase 4 và các phần checkout/mobile. App gateway, schemas, executor, Phase 3C runner dùng chung và oracle được đọc để đối chiếu. Chỉnh sửa LLM nằm ở runner/audit và test Gate B riêng. Backend thêm migration và harness kiểm DB sạch. [Source hashes và trace lịch sử](results/gate-b-source-manifest.json)

- Backend sau bản sửa auth, từ repo root. `node backend/test/live-contract/run.cjs auth-test` chạy kiểm tra hai instance và chạy lại suite NestJS/DB gốc trên instance A. Jest dùng `withDatabase` của harness để xác minh đích và truyền `TEST_DATABASE_URL` vào môi trường test biệt lập. [Lệnh và tham số đã chạy](results/gate-b-backend/auth-revocation.json)

- Backend, từ repo root. `node backend/test/live-contract/run.cjs health`, `node backend/test/live-contract/run.cjs seed`, `node backend/test/live-contract/check-migration.cjs`, `node backend/test/live-contract/run.cjs test`, và `& .\ai-service\.venv\Scripts\python.exe backend/test/live-contract/check_adapter.py`.
- Từ ai-service. `uv run --offline --locked python -m research.live_contract_validation --output ../.tmp/backend-live-contract/gate-b-phase3f.json`.
- Từ ai-service. `uv run --offline --locked python -m research.gate_b_probes revised --wire-bodies --output <new-json>`. Lượt thật dùng cùng runner với permit tạm qua `live(...)`. Replay dùng `python -m research.gate_b_probes diagnostic --replay <recording> --output <new-json>` và tương tự cho controls. `uv run --offline --locked pytest -q` đạt **213 test**. Ruff check và format check đạt trên hai file Gate B mới.
