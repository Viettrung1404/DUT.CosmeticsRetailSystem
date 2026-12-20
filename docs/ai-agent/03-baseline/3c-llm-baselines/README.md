# Phase 3C · LLM Baselines

**Trạng thái ngày 02/12/2026.** Gate B đã đóng trên development. GPT-OSS 20B với định tuyến theo SKU đạt 5/5 bằng chứng live trùng wire hash, hoàn thành 100 ca development và chứng minh một chuỗi adaptive B2 cap 5 qua oracle. Main giữ cap 2. Cap 5 và phần tách chờ quota báo riêng. Phần bên dưới lưu kết quả theo thời điểm của Phase 3C. [Final audit Gate B](../3f-baseline-hardening/10_gate_b_final_report.md) · [Baseline freeze](../3f-baseline-hardening/results/gate-b-baseline-freeze-v1.json)

**Implementation offline hoàn tất. Real-model pilot BLOCKED.** Lần thực hiện này có 200 lượt development giả lập trên 25 ca, gồm 24 seed và biến thể biên U04-LT. Không phát sinh phí dịch vụ. Model chính và cấu hình ReAct trên model thật còn chờ kết quả thực nghiệm. [Trạng thái pilot](results/real-pilot-status.json) · [Raw results](results/offline.jsonl)

## Implementation

| Thành phần | Hành vi |
|---|---|
| Gateway | Dùng HTTP transport riêng cho Groq Chat Completions, Gemini generateContent và Ollama /api/chat. Capability cấu hình provider, model, revision khai báo, schema hoặc JSON mode, tool protocol và trần context/output. Mỗi response được kiểm bằng Pydantic. Telemetry ghi latency, HTTP status, số token do provider báo và model version trả về nếu có. |
| Quota và retry | Reserve trước từng attempt, kể cả retry. Kiểm trần lượt chạy, RPM, TPM tổng và input/output riêng. Dùng kích thước body UTF-8 cộng phần đệm để reserve input, giữ reserve khi thiếu usage, dừng nhận attempt mới nếu usage vượt reserve. Đây là dự trù phía client một process, cần đối chiếu dashboard để tính quota dùng chung và quota ngày. Timeout áp dụng cho kết nối/I/O và ngân sách retry. Với 429, chỉ thử lại khi Retry-After hợp lệ và nằm trong quỹ thời gian. Giới hạn tối đa hai retry và dừng khi hết attempt. |
| Local Privacy Guard | Chặn trước quota reserve và mạng khi chưa có xác nhận live đúng model, tài khoản, revision và thời hạn. Cloud yêu cầu phân loại synthetic_public, SHA-256 của toàn bộ JSON body có trong permit đã duyệt, đồng thời qua bộ dò email, điện thoại, từ khóa nhạy cảm và canary. Key lấy từ biến môi trường và được ràng buộc với permit qua hash. Transport cố định endpoint, tắt proxy và redirect. Trace gateway ghi hash, trạng thái và usage. |
| B0-rule / B0-llm | Dùng parser luật 3B hoặc typed parser qua gateway, rồi chạy solver B0 và gate 3B. Đối chứng luật giữ độ phủ hai mẫu câu. Parsed slots được chấm riêng với gold sau runtime. |
| B1 Traditional RAG | Truy xuất lexical top-K một lần từ metadata tĩnh của catalog fixture, gồm SKU, role, số lượng, brand và edition. Model sinh một đề xuất có cấu trúc. Lưu đề xuất thô để hậu kiểm, đồng thời đưa giỏ được chọn qua cùng gate 3B. |
| B2 ReAct | Cùng retrieval, model và schema đề xuất với B1. Có thể gọi nhiều tool độc lập mỗi lượt, đọc observation và chọn hành động tiếp. Registry cấp toàn bộ tool đọc mà phiên 3A có quyền, gồm search, detail, ingredients, directory, stock, preview, coupon, tracking và eligibility. Tool giả bị đếm và chặn. Tool ngoài quyền hoặc tham số sai bị chặn trước simulator. Order scope do phiên cấp. B2 cũng có hậu kiểm đề xuất thô và verification của 3B. |

[Gateway](../../../../ai-service/app/llm_gateway.py) · [Baselines và tool registry](../../../../ai-service/research/llm_baselines.py) · [Harness](../../../../ai-service/research/phase3c.py) · [Phase 3A](../3a-research-infrastructure/08_phase_3a_completion_report.md) · [Phase 3B](../3b-deterministic-baselines/README.md) · [Protocol Phase 2](../../02-literature-review/08_experimental_protocol.md)

Tool calling của benchmark dùng **JSON action do model sinh và app thực thi**. Cách này giữ cùng contract trên ba adapter và tránh yêu cầu Groq kết hợp native tools với Structured Outputs, tổ hợp tài liệu hiện ghi chưa hỗ trợ. Pilot đo khả năng tạo action và chọn đúng đối số. Native function-call wire protocol chưa nằm trong phép đo. [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output) · [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs)

## Quota, license và data policy

Kiểm tra tài liệu công khai ngày **30/11/2026**. Quota công khai chỉ dùng để lập dự toán; khóa pilot cần bằng chứng từ đúng account/project hoặc từ máy chạy local.

| Provider | Ứng viên và quyền sử dụng | Điều kiện hiện tại |
|---|---|---|
| Groq | **GPT-OSS 20B**, license trọng số Apache 2.0, có JSON Schema. Bảng Free Plan công khai hiển thị 30 RPM, 1.000 RPD, 8.000 TPM, 200.000 TPD. Groq mặc định không giữ nội dung inference, với các ngoại lệ nêu ở data policy. | Tìm thấy tài liệu công khai, trang Limits yêu cầu tài khoản để xem quota thực. Workspace không có GROQ_API_KEY được cấu hình. BLOCKED. [Model card](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [License](https://huggingface.co/openai/gpt-oss-20b/blob/main/LICENSE) · [Rate limits](https://console.groq.com/docs/rate-limits) · [Account limits](https://console.groq.com/settings/limits) · [Data policy](https://console.groq.com/docs/your-data) |
| Gemini | **Gemini 3.1 Flash-Lite**, API model theo điều khoản Google. Standard text input/output được liệt kê miễn phí với dự án đủ điều kiện. Việt Nam có trong danh sách vùng. Dịch vụ miễn phí có thể dùng nội dung và cho reviewer xử lý, vì vậy chỉ duyệt dữ liệu tổng hợp công khai. | Quota theo dự án trong AI Studio. Workspace không có GEMINI_API_KEY hoặc GOOGLE_API_KEY được cấu hình. Eligibility, hạn mức còn lại và billing của dự án chưa xác minh. BLOCKED. [Model card](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite) · [Pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Quota](https://ai.google.dev/gemini-api/docs/rate-limits) · [Vùng hỗ trợ](https://ai.google.dev/gemini-api/docs/available-regions) · [Điều khoản](https://ai.google.dev/gemini-api/terms) |
| Ollama | **Qwen2.5 7B**, Apache 2.0, bản mặc định khoảng 4,7 GB. API inference local, có schema. Ollama có chế độ tắt cloud. | Máy có khoảng 15,4 GiB RAM. Chưa tìm thấy Ollama CLI hoặc listener trên 11434. Chưa xác minh artifact digest, chế độ tắt cloud hoặc throughput. BLOCKED. [Model local](https://ollama.com/library/qwen2.5) · [License](https://ollama.com/library/qwen2.5%3A7b/blobs/832dd9e00a68) · [Ollama Local FAQ](https://docs.ollama.com/faq) |

## Development offline

Ma trận ghép cặp dùng cùng 25 utterance, fixture, T1, top-4, 14 tool calls và tối đa 512 token output/request. Trần LLM chính là 2 attempts, thêm sensitivity 5 attempts. B1 luôn sinh một lượt theo định nghĩa. B2 có thể gom các phép đọc độc lập, xem observation, sau đó trả đề xuất hoặc tiếp tục nếu còn quỹ. Các lượt check cuối đi qua simulator và oracle 3A. Không dùng gold slot, nghiệm hoặc snapshot để chọn hành động. B0-rule giữ candidate intersection của luật với miền được simulator hỗ trợ. [Phương pháp scorer](../../../../ai-service/research/phase3c.py) · [Config và hash](results/config.json)

| Arm, cap 2 | Intent | Slot exact | Budget operator | Structured valid | Tool contract | Thành công sau gate |
|---|---:|---:|---:|---:|---:|---:|
| B0-rule | 3/25 | 2/25 | 3/15 | N/A | N/A | 3/23 |
| B0-llm mock | 4/25 | 3/25 | 3/15 | 25/25 | N/A | 4/23 |
| B1 mock | 4/25 | 3/25 | 3/15 | 25/25 | N/A | 3/23 |
| B2 mock | 4/25 | 3/25 | 3/15 | 41/41 | 17/17 | 3/23 |

Slot F1 tính trên cặp tên–giá trị chuẩn hóa, gồm amount và operator, bỏ description. Block này chưa chấm span F1. Mẫu số structured output là response 200; mẫu số tool contract là action đề xuất. B2 có 17/17 action thuộc nhóm tool phù hợp intent fixture và 0/17 tên tool ngoài registry. Các con số phản ánh kịch bản mock. Test hồi quy tiêm tool giả, tool sai scope, JSON sai schema và 429 có/không có Retry-After. Báo cáo lưu riêng latency cục bộ p50/p95, token mô phỏng và tỷ lệ 429 của mock. B0-llm/B1 mỗi arm nhận 1.000 input và 500 output token giả lập, B2 nhận 1.640 input và 820 output. Không dùng các số này để dự báo chất lượng tiếng Việt, tốc độ model hay quota thực. [Metric và mẫu số](results/metrics.json) · [JUnit](results/tests.xml)

### Tuning và tiêu chí chọn model

Pilot định sẵn năm probe công khai bằng tiếng Việt: LT, LE kèm số lượng, intent tra đơn, tool stock, tool preview. So đúng intent, operator, amount, args, valid schema, input/output tokens, p50/p95, 429 và quota thực còn lại. Model chỉ vào vòng so sánh khi đáp ứng hồ sơ free tier và data policy, xuất được schema và chọn tool đúng trong pilot. Trên dev thật, giữ cùng revision, retrieval, tool scope, caps và gate giữa B1/B2, so lần lượt cap 2/5 và báo tỷ lệ hoàn thành cùng cost. Chọn cấu hình đủ chất lượng hard slots/tool, đủ throughput ở quota thực, rồi ưu tiên latency/token thấp hơn. Mỗi block cố định model và lưu lỗi theo mẫu số. Số liệu mock không tham gia chọn model hay cấu hình. Việc tune ReAct trên model thật và quyết định model chính hiện **BLOCKED**. [Pilot probes và CLI](../../../../ai-service/research/phase3c.py)

## Tái lập và trạng thái

Chạy từ thư mục ai-service.

~~~powershell
uv run --offline --locked python -m research.phase3c offline
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked pytest -q --junitxml=../docs/ai-agent/03-baseline/3c-llm-baselines/results/tests.xml
uv run --offline --locked python -m research.phase3c pilot groq --revision plan-only
~~~

Lệnh pilot ở trên chỉ in hash để duyệt. Với Groq/Gemini, chế độ live chỉ nhận permit cục bộ đã xác thực về tier, billing tắt, số dư quota theo account/project, license và data policy. Permit khớp provider/model/revision, có expiry, dấu vân tay SHA-256 của credential, trần run/RPM/TPM, và hash body đã duyệt. Giới hạn lượt chạy phải lấy theo phần RPD/TPD còn lại đã xác minh. Dùng key qua biến môi trường, giữ permit bên ngoài repo. Với Ollama, đối chiếu digest model đã cài, cấu hình local-only và log máy chủ trước khi lập permit. Chỉ khi đủ điều kiện mới dùng tùy chọn --permit và ghi kết quả thật vào artifact riêng. [Schema của permit và boundary](../../../../ai-service/app/llm_gateway.py)

- [x] Gateway ba provider, schema validation, timeout, retry và quota accounting đã kiểm thử offline.
- [x] B0-rule, B0-llm, B1 RAG và B2 ReAct đã qua ma trận development mock. Bộ test có replay định dạng response cả ba adapter.
- [x] Privacy guard và contract read-only có test chặn trước dispatch. Đã lưu raw, config hash, metrics và JUnit.
- [ ] Pilot model thật, xác minh quota tài khoản, tune ReAct trên model thật và chọn model chính. **BLOCKED** vì thiếu điều kiện chạy thật. [Evidence](results/real-pilot-status.json)

**Phase 3C đã hoàn thành phần offline. Trạng thái pilot thật là BLOCKED.** Phase 3D, AEACV, proposed Agent và held-out nằm ngoài phạm vi lần thực hiện này.
