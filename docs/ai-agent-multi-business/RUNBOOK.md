# Vận hành nghiên cứu GlowUp M01–M10

## Bắt đầu hoặc tiếp tục

Trong PowerShell từ repo, dùng bốn lệnh đầu để đọc bàn giao; lệnh kiểm manifest chỉ đọc file. Các đường dẫn bên trong STATE, ledger và manifest tính từ root. Mã nguồn có thể chưa commit nên SHA-256 của working tree là bằng chứng chính. M01 đã hoàn tất. Chỉ chạy phép đo lại nếu cần kiểm một thay đổi liên quan, khôi phục lỗi hoặc tái lập có mục đích.

```powershell
Set-Location -LiteralPath 'D:\VS_Code\DUT\PBL6'
$ns = 'docs/ai-agent-multi-business'
$state = Get-Content -Raw -Encoding utf8 "$ns/STATE.json" | ConvertFrom-Json
Get-Content -Encoding utf8 "$ns/RUNBOOK.md","$ns/01_repo_audit.md","$ns/02_research_spec.md","$ns/ledger.jsonl"
$manifest = Get-Content -Raw -Encoding utf8 $state.manifest | ConvertFrom-Json
$drift = @($manifest.files | Where-Object { (-not (Test-Path -LiteralPath $_.path -PathType Leaf)) -or ((Get-FileHash -LiteralPath $_.path -Algorithm SHA256).Hash -ne $_.sha256) })
$drift | Select-Object path,role
```

Mỗi bước đọc thêm các hiện vật ghi trong bước tiền nhiệm. Nếu file đã đổi, xác định role/ảnh hưởng và kiểm đúng thành phần đó. Lưu manifest kế thừa kèm lý do khi phiên bản mới hợp lệ; không sửa hash quá khứ để làm mất dấu drift. Nếu đường dẫn ưu tiên không tồn tại, dùng `git rev-parse --show-toplevel` trong workspace, đối chiếu tên dự án, cấu trúc ai-service/backend và hash đề cương. Nếu thiếu nguồn thì tìm trong attachment/tài liệu được cấp và ghi nguồn thực. Không dựng lại đề cương làm bản gốc.

## Các lệnh M01

```powershell
git rev-parse --show-toplevel HEAD
rg --files --hidden -g '!node_modules' -g '!.git' -g '!**/.venv/**' -g AGENTS.md -g de-cuong-agent-da-nghiep-vu.md
Get-FileHash -Algorithm SHA256 docs/ai-agent/de-cuong-agent-da-nghiep-vu.md
rg -n 'def (search|detail|availability|preview|coupon|tracking|return_eligibility)' ai-service/app/backend_contracts.py
rg -n 'def (prepare_plan|candidate_selection|route_task|retrieve)' ai-service/app/routing_planning.py ai-service/research/llm_baselines.py
rg -n 'return-eligibility|coupons/validate|orders/preview|/tracking' backend/src/modules
Get-Content -Encoding utf8 "$ns/evidence/m01-checks-final.json"
```

M01 dùng virtualenv hiện có, không sync qua mạng, không nạp .env. Lần chạy bàn giao gọi script dưới đây với `--out docs/ai-agent-multi-business/evidence/m01-checks-final.json`. Khi cần tái lập, ví dụ dùng đường dẫn scratch mới dưới TEMP. Tên output cũ được bảo vệ khỏi ghi đè. Script chỉ chạy tám suite tường minh, dùng SQLite/pytest tạm, chặn connect/sendto/DNS trong tiến trình và xuất số liệu tổng hợp.

```powershell
$py = 'ai-service/.venv/Scripts/python.exe'
$ruff = 'ai-service/.venv/Scripts/ruff.exe'
$files = @('ai-service/research/multi_business/claims.py','ai-service/scripts/multi_business/check_m01.py','ai-service/tests/test_multi_business_claim.py')
& $ruff check --no-cache @files
& $ruff format --no-cache --check @files
$scratch = Join-Path $env:TEMP ("glowup-m01-" + [guid]::NewGuid() + ".json")
& $py -B ai-service/scripts/multi_business/check_m01.py --out $scratch
if ($LASTEXITCODE -ne 0) { throw 'M01 component check failed' }
Get-Content -Raw -Encoding utf8 $scratch
```

## Quy ước cả chuỗi

- Tự thực hiện các bước tiếp trong phạm vi được giao và tự sửa lỗi triển khai thông thường. Không thêm permit plan hay vòng ký duyệt ở mỗi mốc. Bảo toàn kiểm tra quyền và giới hạn của hệ thống hiện có. Chỉ dùng tài khoản, snapshot và DB thử đã nhận diện. Giữ nguyên thay đổi ngoài phạm vi và các hiện vật khóa 5C–5D.
- Mỗi lần chạy thí nghiệm có run_id, manifest với input/candidate/scorer/model, môi trường, nhánh, family, variant, seed/lần lặp, budget, thứ tự chạy và ledger chi phí. Checkpoint theo khóa ô gồm version và các chiều trên, ghi nguyên tử. Resume kiểm manifest rồi bỏ qua ô đã commit; audit missing, duplicate, failure và mẫu số. Ghi riêng các ô chưa chạy do blocker. Không đưa secret, URL kèm token, dữ liệu khách thật, headers, payload riêng tư hoặc nội dung .env vào package.
- Tách `steps[].status` (PENDING/IN_PROGRESS/DONE/BLOCKED), `research_decision` (UNDECIDED/GO/NO_GO/INCONCLUSIVE), và `blockers` có phạm vi/điều kiện gỡ. Mỗi thay đổi ghi một dòng JSON vào ledger theo thứ tự rồi cập nhật STATE từ ledger. Với lỗi giữa hai thao tác, đối chiếu event cuối và artifact đã tồn tại trước khi tiếp tục. Không coi lỗi quota, thiếu credential hoặc thiếu human review là kết quả âm. NO_GO kết thúc mở rộng S; hoàn thiện baseline, demo, phân tích và báo cáo. Giữ trạng thái những bước chưa đủ bằng chứng.
- Ngân sách M01 cho provider, external backend và chi phí trả tiền bằng 0. Chỉ bật model thật ở bước phù hợp khi có bằng chứng free-tier còn hiệu lực cho đúng provider/account/model và giới hạn hữu hạn cho requests/tokens/thời gian/lượt retry. Ghi metadata chứng minh đã lọc secret và nguồn xác minh. Không coi việc có key hoặc quota tĩnh trong code là bằng chứng. Nếu chưa xác minh được, dùng replay/offline, ghi blocker và tiếp tục phần độc lập. Không bật billing, nâng gói, tăng quyền, deploy hoặc sửa chính sách để vượt chặn.
- Thu thập raw quan sát qua danh sách field cho phép. Model không đọc oracle hoặc held-out riêng. Tách development, test khóa, component replay, live model và backend integration trong báo cáo. Human review theo [gói chấm](review/README.md); trước khi có hai phiếu thật dùng nhãn automated/synthetic đúng nguồn.

## M02

Đọc audit, spec, schema claim, manifest và báo cáo test M01. Dựng sáu family development mới, hai mỗi chuỗi; với mỗi family tạo cặp ổn định/thay đổi, phần public/private, mốc quan sát, output chấp nhận được và negative controls. Viết scorer độc lập với G/S và kiểm dấu S−G. Kiểm trường hợp đổi dòng đã có trong cùng response, zero tồn chưa xác định, coupon khác scope với preview, đổi ngân sách chỉ cần so lại. Ghi manifest/ledger và các kiểm tra thật. Có thể hoàn thành các việc này offline khi hai blocker bên ngoài đang mở.

M02 đã triển khai thêm nền tảng chung theo yêu cầu tại bước này. Các entry point là `Dialogue.bind/resolve`, `BusinessTools.read` và `Workflow.discover/purchase/after_sale`. Tạo một bộ tool theo một hội thoại với principal đã xác thực, order grants từ host và một ledger dùng chung. Phía gọi cung cấp cụm search và số lượng từng dòng cho `purchase`, cùng `Parsed` chứa ràng buộc. Các test dùng H fit ở `5a-readiness/frozen-comparators.json`. [Hợp đồng](03_adapter_contracts.md) · [Workflow](../../ai-service/app/multi_business/workflows.py)

Các lệnh đã chạy từ root repo. Chỉ chạy lại khi có thay đổi liên quan hoặc cần tái lập.

```powershell
Push-Location ai-service
$oldPlugins = $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD
try {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
  $files = @('app/multi_business','research/multi_business','tests/test_multi_business_foundation.py','app/backend_test_transport.py')
  & .venv/Scripts/ruff.exe check --no-cache @files
  & .venv/Scripts/ruff.exe format --no-cache --check @files
  & .venv/Scripts/python.exe -B -m pytest -q -p no:cacheprovider tests/test_multi_business_foundation.py tests/test_multi_business_claim.py tests/test_backend_contracts.py tests/test_phase4e.py
  if ($LASTEXITCODE -ne 0) { throw 'M02 verification failed' }
} finally {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = $oldPlugins
  Pop-Location
}
```

Máy chủ HTTP fixture dùng cổng loopback tạm và tự dừng sau ca kiểm tra. Kiểm tra NestJS dùng môi trường riêng theo [handoff backend test](../ai-agent/03-baseline/backend-test-environment/05_ai_agent_integration_handoff.md) khi có Docker engine và xác minh được identity môi trường. Trước khi gửi bất kỳ POST chỉ đọc nào, chạy lệnh `node backend/test/live-contract/run.cjs health` của môi trường đó để kiểm tra readiness và DB thử. M02 chỉ chạy kiểm tra listener `Get-NetTCPConnection -State Listen -LocalPort 3101,55434 -ErrorAction SilentlyContinue` và trạng thái container `docker --context desktop-linux ps --filter label=com.docker.compose.project=glowup-live-contract`. Chưa có môi trường chạy smoke NestJS.

Manifest M02 dẫn về manifest M01. Thay đổi có chủ đích ở `backend_test_transport.py` thêm callback tùy chọn lúc dispatch HTTP. Kiểm hồi quy cũ đạt. Khi resume, dùng manifest hiện hành và đối chiếu lineage để giải thích khác biệt, giữ manifest M01 làm bằng chứng tại thời điểm đó.

## M03

Harness development có checkpoint SQLite riêng. Từ root repo, chạy bộ lệnh dưới đây khi cần tái lập hoặc kiểm thay đổi. Biến `$checkpoint` phải trỏ cùng file cho lần resume. Mỗi file JSON xuất dùng đường dẫn mới. Fingerprint gồm code, fixtures và dependency lock. Đổi dữ liệu hay code liên quan cần checkpoint phiên bản mới. Một ô đã commit được đọc lại nguyên vẹn. [Thiết kế](04_harness_and_scoring.md) · [Kết quả đã lưu](evidence/m03-checks.json)

```powershell
Push-Location ai-service
$oldPlugins = $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD
try {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
  $checkpoint = ".runs/m03-" + [guid]::NewGuid().ToString('N') + ".sqlite"
  & .venv/Scripts/python.exe -B -m research.multi_business.pilot.run --checkpoint $checkpoint --out "$checkpoint.first.json"
  if ($LASTEXITCODE -ne 0) { throw 'M03 reference check failed' }
  & .venv/Scripts/python.exe -B -m research.multi_business.pilot.run --checkpoint $checkpoint --out "$checkpoint.resume.json"
  if ($LASTEXITCODE -ne 0) { throw 'M03 resume check failed' }
  & .venv/Scripts/python.exe -B -m pytest -q -p no:cacheprovider tests/test_multi_business_pilot.py tests/test_multi_business_foundation.py tests/test_multi_business_claim.py
  if ($LASTEXITCODE -ne 0) { throw 'M03 regression failed' }
  & .venv/Scripts/ruff.exe check --no-cache research/multi_business/pilot tests/test_multi_business_pilot.py
  & .venv/Scripts/ruff.exe format --no-cache --check research/multi_business/pilot tests/test_multi_business_pilot.py
} finally {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = $oldPlugins
  Pop-Location
}
```

## M04

G nhận câu tiếng Việt thô qua Gateway mock. Model thật chờ xác minh quota miễn phí và cấu hình theo hợp đồng Gateway. Các bản kết quả giữ trong evidence. Lệnh tái lập từ root repo khi cần kiểm lại. [Thiết kế, ngân sách và kết quả](05_g_baseline_and_failures.md)

```powershell
Push-Location ai-service
$priorPlugins = $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD
try {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
  $checkpoint = ".runs/m04-" + [guid]::NewGuid().ToString('N') + ".sqlite"
  & .venv/Scripts/python.exe -B -m research.multi_business.baselines.g_run --checkpoint $checkpoint --out "$checkpoint.first.json"
  if ($LASTEXITCODE -ne 0) { throw 'M04 run failed' }
  & .venv/Scripts/python.exe -B -m research.multi_business.baselines.g_run --checkpoint $checkpoint --out "$checkpoint.resume.json"
  if ($LASTEXITCODE -ne 0) { throw 'M04 resume failed' }
  & .venv/Scripts/python.exe -B -m pytest -q -p no:cacheprovider tests/test_multi_business_g.py tests/test_multi_business_pilot.py tests/test_multi_business_foundation.py tests/test_multi_business_claim.py
  if ($LASTEXITCODE -ne 0) { throw 'M04 regression failed' }
  & .venv/Scripts/ruff.exe check --no-cache research/multi_business/baselines tests/test_multi_business_g.py
  & .venv/Scripts/ruff.exe format --no-cache --check research/multi_business/baselines tests/test_multi_business_g.py
} finally {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = $priorPlugins
  Pop-Location
}
```

CLI cho phép `--family D1` để chỉ chạy cả hai biến thể của một nhóm. Resume dùng đúng cùng danh sách family và phiên bản. Giữ output cũ, dùng tên mới cho lần xuất lại. Các lần chạy có lỗi nghiệp vụ vẫn là phiên terminal và giữ nguyên trong checkpoint. Lỗi checkpoint hoặc thiếu artifact ngăn việc lấy lại kết quả dưới cùng fingerprint.

## M05

Replay dùng 12 intent/DAG trong [export M04](evidence/m04-initial-plans.json) và hai plan lỗi có chủ đích. Runner kiểm hash trace gốc và khớp nội dung plan. Dùng cùng checkpoint để resume, xuất tên JSON mới. Runner cố định transport mock và fixture. [Hợp đồng, kết quả và câu hỏi pilot](06_scope_mechanism.md)

```powershell
Push-Location ai-service
$priorPlugins = $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD
try {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
  $checkpoint = ".runs/m05-" + [guid]::NewGuid().ToString('N') + ".sqlite"
  & .venv/Scripts/python.exe -B -m research.multi_business.scope.replay --checkpoint $checkpoint --out "$checkpoint.first.json"
  if ($LASTEXITCODE -ne 0) { throw 'M05 replay failed' }
  & .venv/Scripts/python.exe -B -m research.multi_business.scope.replay --checkpoint $checkpoint --out "$checkpoint.resume.json"
  if ($LASTEXITCODE -ne 0) { throw 'M05 resume failed' }
  & .venv/Scripts/python.exe -B -m pytest -q -p no:cacheprovider tests/test_multi_business_scope.py tests/test_multi_business_g.py tests/test_multi_business_pilot.py tests/test_multi_business_foundation.py tests/test_multi_business_claim.py
  if ($LASTEXITCODE -ne 0) { throw 'M05 regression failed' }
  & .venv/Scripts/ruff.exe check --no-cache research/multi_business/scope tests/test_multi_business_scope.py
  & .venv/Scripts/ruff.exe format --no-cache --check research/multi_business/scope tests/test_multi_business_scope.py
} finally {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = $priorPlugins
  Pop-Location
}
```

Chạy `python -B -m research.multi_business.scope.diagnostics` trong cùng virtualenv để xuất controls dạng JSON. Scorer của replay và kiểm predicate giữa snapshot dùng chung phạm vi hợp đồng nghiệp vụ. Controls được ghi nhãn structured diagnostic. Hành vi model thật tiếp tục chờ chứng cứ quota đúng tài khoản và model. Đọc [trace replay](evidence/m05-replay-traces.json), [snapshot controls](evidence/m05-scope-diagnostics.json) và [tổng hợp](evidence/m05-checks.json) trước khi điều chỉnh phương pháp.

## M06

Đã kiểm lại 12 cặp từ sáu family. Audit đọc các trace ghim M03–M05 và không dispatch agent. Checkpoint JSON giữ hash của report, mã và dữ liệu. Dùng đúng file dưới đây để resume. Mismatch dừng với lỗi và giữ file cũ. [Báo cáo M06](07_pilot_report.md) · [Trần đã ghi](m06-pilot-budget.json)

```powershell
Push-Location ai-service
$priorPlugins = $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD
try {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
  $checkpoint = '../docs/ai-agent-multi-business/evidence/m06-six-family-pilot.json'
  & .venv/Scripts/python.exe -B -m research.multi_business.scope.pilot_audit --checkpoint $checkpoint
  if ($LASTEXITCODE -ne 0) { throw 'M06 pilot audit failed' }
  & .venv/Scripts/python.exe -B -m pytest -q -p no:cacheprovider tests/test_multi_business_pilot_audit.py
  if ($LASTEXITCODE -ne 0) { throw 'M06 regression failed' }
  & .venv/Scripts/ruff.exe check --no-cache research/multi_business/scope/pilot_audit.py tests/test_multi_business_pilot_audit.py
  & .venv/Scripts/ruff.exe format --no-cache --check research/multi_business/scope/pilot_audit.py tests/test_multi_business_pilot_audit.py
} finally {
  $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = $priorPlugins
  Pop-Location
}
```

## M07 · Kết thúc pilot

Quyết định `INCONCLUSIVE`, ngân sách bổ sung 0. `steps[M07].status=DONE` là trạng thái hồ sơ kết thúc pilot. Mở rộng M07 và đánh giá xác nhận M08 có trạng thái `NOT_APPLICABLE` theo nhánh hiện hành. Bàn giao tiếp M09–M10. [Hồ sơ kết thúc](08_evaluation_protocol.md) · [Ma trận](m07-run-matrix.json)

Từ root repo, kiểm chuỗi hash, trạng thái review, điều kiện chạy và năm ca demo đã lưu. Lệnh có thể gọi lại và giữ nguyên các hiện vật hợp lệ, không tạo test, không ghi lại checkpoint cũ và không chạy benchmark.

```powershell
Push-Location ai-service
try {
  & .venv/Scripts/python.exe -B -m scripts.multi_business.check_m07
  if ($LASTEXITCODE -ne 0) { throw 'M07 archive verification failed' }
  & .venv/Scripts/python.exe -B -m scripts.multi_business.check_m07 --show-demo
  if ($LASTEXITCODE -ne 0) { throw 'M07 archived demo verification failed' }
} finally {
  Pop-Location
}
```

Nếu hash lệch, giữ bản lưu và xác định đúng thành phần đã thay đổi. Ghi version/amendment và phạm vi kết quả bị ảnh hưởng trước khi dùng nguồn thay thế. M09 dùng kết quả fixture cho demo ngoại tuyến, hoặc giữ bổ sung trace NestJS thử khi runner hiện hữu xác minh DB thử. M10 đọc nguyên checkpoint M06 và gắn rõ nhãn mock, fixture, live nếu có. Các điều kiện quota và review người thật vẫn theo dõi riêng.

## M08 · Tổng hợp và resume

Trạng thái `COMPLETE` áp dụng cho hồ sơ tổng hợp. Benchmark xác nhận vẫn `NOT_APPLICABLE`, thực thi chính thức `NOT_RUN`. Lệnh dưới đây tái dùng checkpoint M06 và kiểm lại bảng M08. Bảng khác với đầu vào đã ghim làm lệnh dừng. Không có ô xác nhận nào đang chờ resume.

```powershell
Push-Location ai-service
try {
  & .venv/Scripts/python.exe -B -m scripts.multi_business.closeout_m08
  if ($LASTEXITCODE -ne 0) { throw 'M08 archive verification failed' }
} finally {
  Pop-Location
}
```

Đợt chạy mới cần nguồn lực được cấp, GO, formal freeze, review người thật và attempt ledger đã khóa. Runner tổng hợp M08 dành cho nhánh archive hiện tại. [Báo cáo](09_evaluation_results.md) · [Bảng máy đọc](evidence/m08-evaluation-results.json)

## M09 · Chat và demo local

Từ root repo, khởi động stack contract trên DB thử có sẵn. Dùng Docker Desktop ở chế độ Linux. Chạy các lệnh theo thứ tự và chờ `health` báo 200 cùng identity đúng `glowup_readiness_test`. Cổng snapshot chạy độc lập.

```powershell
node backend/test/live-contract/run.cjs start
node backend/test/live-contract/run.cjs health
```

Mở hai terminal riêng tại root. Mỗi terminal chạy một cấu hình. Chrome hoặc trình duyệt thường mở `http://127.0.0.1:8765/` cho snapshot hoặc `http://127.0.0.1:8766/` cho NestJS thử. Cả hai dùng mock planner. Có thể xem backend/language hoạt động bằng `Invoke-RestMethod http://127.0.0.1:8766/healthz`.

```powershell
# Terminal snapshot
Set-Location ai-service
.\.venv\Scripts\python.exe -B -m scripts.multi_business.chat_server --backend snapshot --port 8765
```

```powershell
# Terminal contract, sau khi health đạt
Set-Location ai-service
.\.venv\Scripts\python.exe -B -m scripts.multi_business.chat_server --backend contract --port 8766
```

Nếu contract lỗi startup hoặc quá 15 phút, kiểm lại `health` rồi khởi động lại chat contract với token thử mới do runner tự lấy. Dừng đúng terminal chat bằng Ctrl+C. Để rollback, chạy lại cùng lệnh và thêm `--mode baseline`; dùng `--backend snapshot` chỉ định rõ khi muốn chuyển sang dữ liệu mô phỏng. Runner contract có lệnh `node backend/test/live-contract/run.cjs stop` để dừng riêng stack thử do mình khởi động và giữ volume. Giao diện chat chỉ phục vụ loopback M09.

Chạy smoke từ root và dùng đường dẫn đầu ra mới để giữ checkpoint cũ. Bỏ `--contract` khi chạy snapshot độc lập. Chrome smoke chạy khi hai cổng đã ready, dùng Playwright của frontend. Nếu máy đã có browser Playwright, có thể bỏ biến đường dẫn Chrome.

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
Push-Location ai-service
try {
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.check_m09 --contract --out "../docs/ai-agent-multi-business/evidence/m09-local-$stamp.json"
  if ($LASTEXITCODE -ne 0) { throw 'M09 smoke failed' }
} finally { Pop-Location }
$env:GLOWUP_M09_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node ai-service/scripts/multi_business/check_m09_browser.cjs 8765 8766 "docs/ai-agent-multi-business/evidence/m09-browser-$stamp.json"
```

Hồi quy đã chạy từ `ai-service` với `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`.

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q tests/test_backend_contracts.py tests/test_phase4e.py tests/test_multi_business_foundation.py tests/test_multi_business_claim.py tests/test_multi_business_g.py tests/test_multi_business_scope.py tests/test_multi_business_pilot.py tests/test_multi_business_pilot_audit.py
.\.venv\Scripts\ruff.exe check scripts/multi_business/chat_session.py scripts/multi_business/chat_server.py scripts/multi_business/check_m09.py
.\.venv\Scripts\python.exe -B -m scripts.multi_business.check_m07
.\.venv\Scripts\python.exe -B -m scripts.multi_business.closeout_m08
```

[M09 demo và kết quả](10_integration_and_demo.md) có câu tiếng Việt đã chạy và nhãn backend/mock. Resume M09 dùng bằng chứng và manifest hiện có. Khi cần xác minh lại sau thay đổi môi trường, dùng tên output mới. Cấu hình demo không tham gia bảng thí nghiệm đã ghim.

## M10 · Kiểm toán và bàn giao

Dùng [báo cáo cuối](11_final_report.md) và [bàn giao](12_handoff.md). M10 chỉ tính lại từ raw đã ghim và kiểm 27 event M01–M09, không gửi request hoặc mở test. ZIP chứa hồ sơ chọn lọc để đọc, bảng và trace minh họa. Manifest của repo vẫn là nguồn để xác minh toàn bộ code và dữ liệu.

~~~powershell
Push-Location ai-service
try {
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.handoff_m10 --package ../docs/ai-agent-multi-business/review/glowup-m10-review.zip
  if ($LASTEXITCODE -ne 0) { throw 'M10 archive/package mismatch' }
} finally { Pop-Location }
~~~

Nếu cần resume phần chưa đo, dùng đúng prompt theo bảng trong [bàn giao M10](12_handoff.md). Thiếu quota miễn phí và review người thật giữ nguyên trạng thái chặn của phần real-model và formal. Demo M09 có thể chạy độc lập.

## M11 · Pilot development LLM thật

M10 giữ nguyên archive. Experiment M11 có manifest, ledger và checkpoint riêng. Chạy từ `ai-service` với virtualenv repo. `--phase status` đọc kết quả đã có, không gọi provider.

~~~powershell
.\.venv\Scripts\python.exe -B -m research.multi_business.m11.runner --mode real --phase status --checkpoint .runs/m11-dev-gs-v2-real.sqlite
~~~

Thứ tự khi có bằng chứng Free/plan đúng tài khoản là preflight, pilot rồi demo NestJS thử nếu còn quỹ. Cả ba dùng cùng checkpoint real. Mỗi lần export chọn đường dẫn mới. Giữ ca trượt và các request chưa rõ đã tới provider. Các đường mock dùng checkpoint khác. [Báo cáo và lệnh resume](13_real_model_pilot_report.md) · [Runtime gói review](review/m11_runtime.md)

Người dùng đã chuyển 1 lượt demo sang preflight. Lượt thứ ba dùng `User-Agent` GlowUp và đạt điều kiện schema/tool. Ngân sách cuối là 3 preflight, 48 pilot và 5 demo. Trong đợt đo, dùng `--max-new-cells 1` với pha pilot để giãn theo cửa sổ TPM và giữ thứ tự ô. Lệnh status đọc cả preflight, pilot và demo trong cùng checkpoint. [Báo cáo M11](13_real_model_pilot_report.md)

## M12 · Regression và demo kỹ thuật với model thật

Stack NestJS dùng `backend/test/live-contract/run.cjs health` ở root để xác nhận DB thử. Các lệnh từ `ai-service` dùng virtualenv repo. M12 dùng checkpoint riêng `.runs/m12-development.sqlite`, tổng trần 80 request. Runner bỏ qua các ca đã terminal và giữ request chưa rõ trạng thái. `status` chỉ đọc checkpoint.

~~~powershell
.\.venv\Scripts\python.exe -B -m research.multi_business.m12.run status
.\.venv\Scripts\python.exe -B -m research.multi_business.m12.run regression
.\.venv\Scripts\python.exe -B -m research.multi_business.m12.chat demo
.\.venv\Scripts\python.exe -B -m research.multi_business.m12.chat new
~~~

Có thể mở `chat demo --serve 8768` với tài khoản Free còn hiệu lực và ngân sách còn lại để xem UI loopback. Kênh này chỉ nhận câu thử synthetic đã được khai báo, và mọi lượt model dùng chung journal. Đọc [báo cáo M12](15_autonomous_repair_report.md), [manifest](m12-manifest.json) và kết quả trước khi tái lập.

## M13 · Conversation state và evidence

Release `m13-context-v4`, model `openai/gpt-oss-20b` với reasoning low. Checkpoint dùng chung của mọi stage M13 là `ai-service/.runs/m13-development.sqlite`. Giữ file và tất cả attempt. `status` và `handoff_m13` không gọi provider. Lệnh `check_m13_offline --nest` dùng decoded slot M12 với NestJS thử và không tiêu request Groq. Kiểm health thử ở root trước khi chọn `--nest`. [Báo cáo M13](16_context_state_engineering_report.md) · [Manifest](m13-manifest.json) · [Ledger](m13-ledger.jsonl)

~~~powershell
Push-Location ai-service
try {
  .\.venv\Scripts\python.exe -B -m research.multi_business.m13.run status
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.check_m13_offline
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.handoff_m13
} finally { Pop-Location }
~~~

Bản bàn giao hiện có 46/80 lượt, không có attempt pending. M13 dùng 47.050 trên 49.657 token liability được cấp theo chứng cứ cùng cửa sổ. Mười ô V4 chưa bắt đầu. Ô B2 ổn định S có một request thực và được lưu với `daily_token_cap`. Chờ đến khi có bằng chứng quota Free mới thực sự khả dụng cho cùng tổ chức/project, nhập mức còn lại theo Usage vào chứng cứ cục bộ ngoài Git. Tiếp tục dùng schema của M11 và cùng key đã được xác nhận. Giữ tối đa 34 lượt M13 còn lại. Đường `--account-evidence` có thể chỉ định file cục bộ khi không dùng vị trí mặc định. [Schema bằng chứng cục bộ](review/m11_runtime.md)

~~~powershell
node backend/test/live-contract/run.cjs health
Push-Location ai-service
try {
  .\.venv\Scripts\python.exe -B -m research.multi_business.m13.run regression
  .\.venv\Scripts\python.exe -B -m research.multi_business.m13.run demo
  .\.venv\Scripts\python.exe -B -m research.multi_business.m13.run legacy
  .\.venv\Scripts\python.exe -B -m research.multi_business.m13.run fresh
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.handoff_m13 --package
} finally { Pop-Location }
~~~

Nếu một lệnh báo `daily_token_cap` hoặc `request_cap`, kiểm status trước khi chạy khối sau. Resume bỏ qua ô đã chốt và giữ ô lỗi trong mẫu số tương ứng. M13 dành cho nghiệm thu development. Không mở benchmark formal từ các lệnh này và không dùng tập fresh để sửa code hoặc prompt. Nếu cần dùng một ca fresh để điều tra, ghi amendment và chuyển ca đó sang development trước khi đánh giá phiên bản tiếp theo.

Các ZIP đóng gói và hồ sơ benchmark giới hạn quyền được lưu cục bộ. Để chạy lại `handoff_m13 --package`, khôi phục ba ZIP nguồn V1–V3 từ thư mục lưu cục bộ vào `evidence/`. Lệnh status, regression và kiểm offline dùng trực tiếp checkpoint, manifest và source.



