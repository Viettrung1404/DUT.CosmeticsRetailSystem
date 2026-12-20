# M11 · Pilot development với model thật

**COMPLETE_WITH_LIMITATIONS.** Preflight đạt với User-Agent GlowUp. Pilot lưu **12/12 phiên, 6/6 cặp**. G **1/6**, S **1/6**, chênh mô tả S−G **0 điểm phần trăm**. Kết luận nghiên cứu vẫn **INCONCLUSIVE**. [Trace thực thi](evidence/m11-real-status.json) · [Bảng số liệu](evidence/m11-real-results-table.json)

## Môi trường và điều kiện gọi model

`ai-service/.env` có một dòng key Groq. Người dùng xác nhận **gói Free, billing trả phí tắt và chưa dùng quota trong ngày** trước preflight. Ảnh Console cho thấy dòng `openai/gpt-oss-20b` ở cấp tổ chức có 30 RPM, 1.000 RPD, 8.000 TPM và 200.000 TPD. Runner qua gate dựa trên thông tin đó và giới hạn M11 thấp hơn. File chứng cứ tài khoản được giữ cục bộ ngoài repo. Ảnh không hiển thị Permissions của key ở project. [Rate Limits](https://console.groq.com/docs/rate-limits) · [Billing FAQs](https://console.groq.com/docs/billing-faqs)

Tài liệu công bố model ID và khả năng JSON Schema. Chưa xác minh immutable revision của endpoint, nên manifest để `null`. Gateway ghi thời điểm, model trả về, ID response/request, fingerprint, HTTP status, headers rate-limit đã lọc và usage nếu provider có trả. Trường vắng để `null`; reserved input dựa trên kích thước wire, đứng riêng so với token provider. Planner dùng schema của repo, local validation, synthetic text đã ghim và projection hẹp từ tool. Có kiểm exact-wire và guard dữ liệu hiện có. Dữ liệu khách thật, order ID, auth headers và credential không đi vào context gửi model. [Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Model](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Chính sách dữ liệu](https://console.groq.com/docs/your-data)

## Preflight thật và chẩn đoán

| Lượt | Kết quả vận chuyển | Dự trù input / output | Usage provider | Tool quan sát |
|---|---|---:|---|---:|
| 1 | HTTP 403, không có request ID hoặc rate headers trong receipt | 3.357 / 800 | Không trả | 0 |
| 2 | HTTP 403, phản hồi có header Cloudflare, định dạng ngoài JSON | 3.357 / 800 | Không trả | 0 |
| 3 | HTTP 200, `openai/gpt-oss-20b`, schema hợp lệ | 3.357 / 800 | 840 input / 507 output | 4 |

DNS và TCP/443 tới endpoint hoạt động. Lượt 2 chỉ bổ sung chẩn đoán response, dùng lượt còn lại của preflight và giữ nguyên key, model, prompt, ngân sách và checkpoint. Phản hồi 403 xảy ra trước khi xác thực schema đầu ra. Groq liệt kê 403 khi quyền truy cập bị từ chối và công bố mã JSON riêng nếu model bị chặn ở org/project. Receipt lần 2 không có mã đó, nên bằng chứng chưa xác định chính xác lớp từ chối hay nguyên nhân cấu hình. Không có 429 trong trace. Bài kiểm allowlist mã lỗi đã qua, cùng các kiểm tra M11 còn lại, tổng 6 test. [Groq API errors](https://console.groq.com/docs/errors) · [Groq Model Permissions](https://console.groq.com/docs/model-permissions) · [Ledger M11](m11-ledger.jsonl)

Sau đó người dùng báo lỗi **Cloudflare 1010** và thử đối chiếu trên cùng key, cùng endpoint metadata. Theo kết quả người dùng cung cấp, Python `urllib` với header mặc định nhận 403, còn client tự nhận diện là GlowUp nhận 200. Kết quả đó nhất quán với phản hồi đi qua Cloudflare và với việc người dùng không thấy log lỗi ở Groq Console. Đây là chẩn đoán endpoint metadata do người dùng báo, tách khỏi preflight Chat Completions của M11. [Cloudflare Error 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/)

Gateway dùng chung đã có header nhận diện. M11 dùng transport riêng để ghi metadata và chi phí nên đường gửi này vẫn thiếu header. Đã đặt `User-Agent: GlowUp-M11-Development/2.0` ngay trên HTTP request của M11. Kiểm thử dùng request giả đã xác nhận header, payload schema và ledger; cả sáu kiểm tra M11 đạt. Manifest ghi bản sửa header và giữ pin checkpoint cũ. [Manifest trước sửa header](evidence/m11-before-user-agent-manifest.json)

Preflight dùng 3/3 lượt sau khi người dùng cho phép chuyển 1 lượt từ demo. Hai lượt 403 được tính đầy đủ và giữ dự trù vì thiếu usage. Lượt thứ ba được cấp một lần gọi model để kiểm schema và tool. Phiên preflight dừng ở bước cần plan thứ hai theo trần đã cấp, nằm ngoài điểm G/S.

## Cấu hình đã khóa

| Hạng mục | M11 |
|---|---|
| Thiết kế | Ba family D1, B2, P1, mỗi giai đoạn một family và có bản ổn định/thay đổi. Câu mới do agent soạn, có thiếu dấu, số viết bằng chữ và tham chiếu qua lượt. Dùng lại các world development; mỗi nhánh nhận câu thô và tự lập plan. |
| So sánh | G giữ cache/phụ thuộc mạnh, S thêm support AND sau executor. Cùng H, claims, rubric M03 và công cụ M11. S chưa chọn nguồn thay thế. Gold ở scorer và không xuất cho planner. |
| Thứ tự | D1 trước, rồi B2 và P1. Stable G→S, changed S→G, 1 replicate. Lưu terminal failure, không chọn kết quả tốt nhất. M11 chưa thêm replay chẩn đoán. |
| Lượt gọi | Trần **56** trên cùng checkpoint: preflight tối đa 3, pilot tối đa 48 (4 mỗi phiên), demo tối đa 5. Demo dự kiến 5 lượt qua ba hội thoại, mỗi lượt chat tối đa một request. |
| Token và thời gian | Tối đa 6.200 đơn vị admission input và 800 output token/lượt, tổng trần giữ quỹ 392.000 đơn vị. Meter dùng hạn mức thấp hơn giữa cap cục bộ và tài khoản, theo cửa sổ phút/ngày, kể cả yêu cầu lỗi và usage mất. Thời gian 8 giây/request, 30 giây/phiên, 240 giây/lần chạy pilot CLI. Một request tại một thời điểm, provider retry = 0. |
| Phân tích | Tổng hợp outcome theo cặp trong family, ghi số ô thiếu và partial. Thí nghiệm thăm dò trên ba nhóm, có 0 phiếu human. Điều kiện formal về freeze, GO và chấm người thật vẫn riêng. |

[Manifest và lịch chạy](m11-experiment-manifest.json) · [Ca tiếng Việt](../../ai-service/research/multi_business/m11/cases.json) · [Trần kỹ thuật](../../ai-service/research/multi_business/m11/budget.json)

## Kết quả pilot real

Tính strict success theo rubric đã khóa. Mỗi cặp dùng cùng family/variant, các nhánh tự lập plan. Trọng số gia đình bằng nhau sau khi lấy trung bình hai biến thể trong mỗi family. CI không công bố vì đây là pilot thăm dò với ba family tự soạn và 0 phiếu người thật.

| Family | Biến thể | G | S |
|---|---|---:|---:|
| D1 | stable | 1 | 1 |
| D1 | changed | 0 | 0 |
| B2 | stable | 0 | 0 |
| B2 | changed | 0 | 0 |
| P1 | stable | 0 | 0 |
| P1 | changed | 0 | 0 |

Có 0 cặp G thắng, 0 cặp S thắng, 1 cặp hòa đạt và 5 cặp hòa trượt. Chênh lệch quan sát S−G là **0 điểm phần trăm** ở cả ba family. [Bảng số liệu](evidence/m11-real-results-table.json)

| Nhánh | Strict | Provider requests | Logical calls / adapter attempts | Input/output do provider báo | Ca trượt theo mã lưu |
|---|---:|---:|---:|---:|---|
| G | 1/6 | 11 | 12/14 | 6.100/3.752 | http_400 ×4, account_minute_budget ×1 |
| S | 1/6 | 12 | 17/19 | 9.763/6.619 | incomplete_output ×1, invalid_structure ×2, http_400 ×1, account_minute_budget ×1 |

Các lỗi HTTP giữ trong trace và được tách khỏi lỗi lựa chọn intent hay đáp án. `incomplete_output` là output kết thúc không theo điều kiện nhận đủ đáp án của Gateway. Số token báo thực tế chỉ cộng trên các attempt có usage. Pilot dùng snapshot, với 0 HTTP backend vật lý. Chênh lệch lượt gọi giữa G và S có đóng góp từ các đường lỗi và plan độc lập, nên chưa thể quy cho cơ chế S.

Tổng đã dispatch **31/56** gồm 3 preflight, 23 pilot và 5 demo. Provider báo **18.365 input / 12.070 output tokens** trên 21 attempt, còn 10 attempt chưa báo usage. Dự trù là **108.979 input / 24.800 output**, còn 258.221 đơn vị dự trù cục bộ và 25 lượt chưa dùng. Model và fingerprint quan sát được ghi theo attempt trong trace. [Trace provider](evidence/m11-real-status.json)

## Demo real với NestJS thử

Runner contract xác minh identity của DB thử \`glowup_readiness_test\`. Demo dùng chat loopback, mỗi hội thoại có cookie riêng và dùng cùng Gateway real. Các phép đo trong bảng này tách khỏi pilot snapshot.

| Chuỗi | Lượt chat | Trạng thái theo lượt | HTTP nghiệp vụ NestJS | Lỗi terminal |
|---|---:|---|---:|---|
| discovery | 2 | error → error | 0 | unrecognized_catalog_term, http_400 |
| purchase | 1 | error | 0 | http_400 |
| after_sale | 2 | error → error | 0 | missing_query, http_400 |

Cả **5 lượt** được gửi qua chat local. Có **0/3 hội thoại** đạt chuỗi trạng thái mong đợi và **0 HTTP nghiệp vụ** đến NestJS vì mọi lượt dừng ở planner hoặc trước khi chọn được tham số tool. Chuỗi sau mua ở lượt đầu có plan thiếu truy vấn sản phẩm. Demo dùng đúng backend thử đã qua health check; kết quả real ở đây chỉ xác nhận việc tiếp nhận hội thoại và đường gọi planner. [Trace demo](evidence/m11-real-status.json)

## Bằng chứng triển khai

- Entry point `research.multi_business.m11.runner` nhận `--mode real` hoặc `mock`, có preflight, pilot và status. Đường real không chạy parser fixture hay fallback. Kiểm transport dùng stub để quan sát đầu ra request, Intent, usage, ID, fingerprint mà không gửi request thật. Gate real đã xác minh dừng đúng khi thiếu plan. Kiểm wiring G/S chạy đủ 12 ô mock và lần sau dùng lại checkpoint; không đưa điểm này vào kết quả nghiên cứu real.
- M11 gắn dung tích bằng option backend có nhãn như `Size` hoặc `Dung tích`, đổi đơn vị ml/l và loại xung đột. Snapshot dùng SKU thử không có hậu tố dung tích. Thuộc tính thiếu hoặc mơ hồ không được bổ sung từ SKU. Code nằm trong namespace M11 để không sửa nguồn đã ghim M01–M10.
- Chat dùng server/renderer M09 và endpoint loopback. Đã kiểm ba hội thoại **mock planner + NestJS thử** trên `glowup_readiness_test`: tồn hai dung tích, H/preview/coupon, tracking/eligibility có hỏi lại. Năm lượt phát sinh 22 backend HTTP nghiệp vụ. M09 vẫn là chứng cứ tích hợp riêng. Đường **LLM thật + NestJS thử** được báo riêng trong bảng demo ở trên. Nhánh real chỉ xử lý các câu demo synthetic đã ghim trong M11. [M09](10_integration_and_demo.md) · [Wiring M11](evidence/m11-offline-checks.json)

### Vị trí lỗi trong pilot real

- **D1.** Hai ô ổn định đạt. Hai ô đổi dung tích đã đọc được bốn quan sát trước khi S dừng vì output không hoàn chỉnh ở 800 token output và G dừng khi nhận HTTP 400.
- **B2.** Cả bốn ô dừng trước khi gọi tool. Hai ô G nhận HTTP 400. Hai ô S nhận HTTP 200 có usage nhưng không qua xác thực cấu trúc. Không có dữ liệu từ bốn ô này để so tác động của sổ support trong luồng mua.
- **P1.** Hai ô ổn định nhận HTTP 400. Hai ô thay đổi có ba request đã gửi mỗi ô, sau đó bị chặn trước request thứ tư bởi trần phút cục bộ `account_minute_budget`. Các lượt bị chặn trước dispatch không thêm request provider. Các ô giữ nguyên trạng thái trượt theo giao thức.

Cả 10 thất bại nằm ở HTTP provider, schema/độ dài output hoặc trần token trong cửa sổ phút. Không có 429 trong phần pilot. Trace cất lỗi HTTP và usage, nhưng không đủ chi tiết để xác định mã nguyên nhân bên trong các HTTP 400. [Trace thực thi](evidence/m11-real-status.json)

## Checkpoint và điều kiện tiếp tục

Giữ `ai-service/.runs/m11-dev-gs-v2-real.sqlite`. Từ `ai-service`, lệnh dưới đây chỉ đọc checkpoint và không gửi request.

~~~powershell
$cp = '.runs/m11-dev-gs-v2-real.sqlite'
.\.venv\Scripts\python.exe -B -m research.multi_business.m11.runner --mode real --phase status --checkpoint $cp
~~~

Preflight được lưu dưới `preflight_user_agent`; hai lượt đầu vẫn có bản ghi riêng. Runner giữ checkpoint, chạy D1 và chặn B2/P1 cho đến khi cả G và S ở D1 đã đi qua model và tool. `--max-new-cells 1` giới hạn mỗi lệnh pilot chạy một ô mới để giãn cửa sổ TPM. Chạy `--phase status --out <đường dẫn JSON mới>` để xuất trace. File account-evidence vẫn nằm ngoài repo và ZIP. [Runtime](review/m11_runtime.md) · [Manifest trước đổi phân bổ](evidence/m11-before-preflight-reallocation-manifest.json)

Khi 12 ô đã lưu và còn quỹ, kiểm health đúng DB thử như M09 rồi chạy chat M11 cùng checkpoint. Kết quả demo ghi riêng dưới `chat` trong status.

~~~powershell
.\.venv\Scripts\python.exe -B -m research.multi_business.m11.chat --mode real --checkpoint $cp --account-evidence $m11Account
~~~

Pilot ba family chưa đủ bằng chứng để đổi mặc định sang S hoặc tuyên bố hai phương pháp tương đương. Giữ G cho demo và xét các lỗi theo trace trước khi thiết kế đánh giá tiếp. Benchmark xác nhận chưa freeze và chưa có chấm người độc lập.

V2 chỉnh cộng rate limit trước dispatch. Sau 403 đầu tiên, manifest ghi thay đổi chẩn đoán và dẫn về pin gốc của cùng SQLite checkpoint. V1 chỉ thử gate và không gửi request nào. [Manifest V1](evidence/m11-prelive-v1-manifest.json) · [Pin V2 gốc](evidence/m11-v2-original-manifest.json) · [Manifest hiện hành](m11-experiment-manifest.json)

