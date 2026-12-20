# M10 · Bàn giao và tái lập

**Trạng thái bàn giao** COMPLETE_WITH_LIMITATIONS. Kết luận nghiên cứu INCONCLUSIVE. Baseline demo là G với H và planner mock. Benchmark S mở rộng chưa được lập lịch, chưa có formal freeze và không có ô xác nhận dở. [Báo cáo](11_final_report.md) · [STATE](STATE.json) · [Ledger](ledger.jsonl)

## Xem kết quả

| Cần xem | Mở |
|---|---|
| So sánh 30 hàng, định danh ô/plan, nguồn và bộ đếm | [Bảng M08](evidence/m08-evaluation-results.json) |
| Kiểm toán từ raw, mẫu số, nhóm, retry, lý do unknown và chi phí | [Đối chiếu M10](evidence/m10-archive-audit.json) |
| Minh họa dòng sự kiện, claim và quan sát | [Trích trace](evidence/m10-trace-examples.json) |
| Raw đầy đủ và checksum | [Reference M03](evidence/m03-reference-traces.json) · [Mock M04](evidence/m04-g-mock-traces.json) · [Replay M05](evidence/m05-replay-traces.json) · [Manifest M10](m10-manifest.json) |
| Bằng chứng tích hợp, câu demo, lỗi và rollback | [M09](10_integration_and_demo.md) · [Smoke HTTP](evidence/m09-integration-checks-v2.json) · [Smoke browser](evidence/m09-browser-checks.json) |
| Rà độc lập và hồ sơ người chấm | [Review agent M10](review/m10_agent_review.md) · [Gói luyện chấm và phiếu](review/README.md) |

Gói `review/glowup-m10-review.zip` mở từ `README.md` ở đầu ZIP. Gói dùng đường dẫn tương đối giống repo để đọc tài liệu. `PACKAGE_CONTENTS.json` ghi SHA-256 từng thành phần và các link cần mở từ source checkout, ví dụ mã, raw trace đầy đủ và báo cáo tiền đề Phase 5. ZIP là bản đọc và review. Tái lập dùng đúng source repo có pin SHA-256 trong các manifest cha. Tệp `review/m10-package-verification.json` ghi kết quả xác minh gói và hash của ZIP.

## Kiểm toán và demo

Từ root repo, kiểm pin, đếm lại mẫu số và chi phí từ raw, kiểm bảng lưu M08 và mở lại ZIP. Lệnh dùng virtualenv sẵn có và đọc archive. Không chạy lại agent hoặc gọi model.

~~~powershell
Push-Location ai-service
try {
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.check_m07
  if ($LASTEXITCODE -ne 0) { throw 'Archive verification failed' }
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.closeout_m08
  if ($LASTEXITCODE -ne 0) { throw 'M08 checkpoint mismatch' }
  .\.venv\Scripts\python.exe -B -m scripts.multi_business.handoff_m10 --package ../docs/ai-agent-multi-business/review/glowup-m10-review.zip
  if ($LASTEXITCODE -ne 0) { throw 'M10 archive/package mismatch' }
} finally { Pop-Location }
~~~

Nếu pin hay checkpoint lệch, lưu hiện vật và kiểm phần khác theo manifest. Với bản ZIP lưu theo mốc, thay đổi tài liệu sau M10 cần tên ZIP mới tương ứng với phiên bản tài liệu đó. Để xem năm trace đã lưu mà không thực thi agent, chạy `check_m07 --show-demo` từ cùng thư mục và virtualenv.

**Demo offline.** Từ root chạy một terminal. Mở `http://127.0.0.1:8765/`. Dùng “Tồn kem dưỡng 30 ml tại cửa hàng A?” rồi “Đổi sang 50 ml.” Đây là snapshot với mock.

~~~powershell
Set-Location ai-service
.\.venv\Scripts\python.exe -B -m scripts.multi_business.chat_server --backend snapshot --port 8765
~~~

**Demo NestJS thử.** Từ root chạy `node backend/test/live-contract/run.cjs start` và `node backend/test/live-contract/run.cjs health`. Sau khi health báo đúng DB thử `glowup_readiness_test`, mở terminal trong `ai-service` và chạy `.\.venv\Scripts\python.exe -B -m scripts.multi_business.chat_server --backend contract --port 8766`. Các câu demo contract và giới hạn phiên 15 phút nằm trong M09. Dừng đúng terminal bằng Ctrl+C, chạy lại với `--mode baseline` khi cần rollback. M09 dùng backend thật và parser mock trên dữ liệu thử. [RUNBOOK](RUNBOOK.md) · [Kịch bản M09](10_integration_and_demo.md)

## Resume đúng phạm vi còn thiếu

Các prompt được nhận diện bằng mã và câu mở đầu gốc bên dưới. Chỉ mở phần còn thiếu khi thỏa điều kiện tương ứng. Các phép đo mới cần ID, giới hạn và checkpoint riêng, giữ archive hiện tại.

| Điều kiện mới | Prompt cần gọi lại | Phân tích cập nhật sau resume |
|---|---|---|
| Xác minh free quota, billing, model/revision và trần requests/token/thời gian hữu hạn cho một pilot development mới | **M04** “Thực hiện M04 trong repo GlowUp đã xác minh.” Chỉ resume phần real-LLM pilot. CLI archive M04 vẫn mặc định mock. Cần cấu hình Gateway thật được xác minh và runner/checkpoint có version cho lần đo. | Báo lỗi planner, retrieval, thực thể, scope, freshness, budget và tổng hợp theo trace, giữ cả ca trượt. So riêng thực nghiệm từ tiếng Việt và replay có chung plan. |
| Pilot mới đủ cặp để đối chiếu và có ngân sách được cấp cho phần đó | **M05** “Thực hiện M05 trong repo GlowUp đã xác minh.” Chỉ resume đối chiếu đầu-cuối trên G/S/F đã kiểm. **M06** “Thực hiện M06 trong repo GlowUp đã xác minh.” Chỉ cập nhật quyết định trên pilot mới có tiêu chí và ngân sách công bố trước. | Báo thắng/thua, ca cứu strict success do support, chi phí/retry và theo family. Nếu INCONCLUSIVE hoặc NO_GO, tiếp tục dùng báo cáo/G demo. |
| GO mới và ngân sách tương ứng, quyết định hoàn thiện benchmark | **M07** “Thực hiện M07 trong repo GlowUp đã xác minh.” Hoàn thiện W/R/G/S/F trên development rồi freeze một protocol và test mới tách family trước khi chạy. Cần review mù có hai người thật độc lập trên mẫu phân tầng và phân xử trước khi xem output arms. | Khóa ngưỡng thực tiễn, model, scorer, timing, mẫu số, retry và matrix. Kiểm scorer cho nhiều thực thể hợp lệ, mẫu câu tự do và chung rule cho freshness. Báo provenance review thực tế. |
| Có formal freeze hợp lệ, reviewed dataset, quota/ledger khớp và đủ admission | **M08** “Thực hiện M08 trong repo GlowUp đã xác minh.” Execute-or-resume theo matrix mới. Chỉ skip ô hoàn tất hợp lệ và xử lý trạng thái request chưa rõ qua ledger. | Tính S−G trong pair rồi trong family, bootstrap theo family phân tầng theo protocol, đối chiếu missing/coverage/cost, báo amendment nếu cần. Sau đó **M10** “Thực hiện M10 trong repo GlowUp đã xác minh.” Cập nhật báo cáo và gói dưới phiên bản mới. |
| Riêng phép đo tích hợp có LLM thật cần chạy sau khi quota và cấu hình hợp lệ | **M09** “Thực hiện M09 trong repo GlowUp đã xác minh.” Chỉ resume real end-to-end trên stack thử và dữ liệu thử, dùng version integration riêng. | Báo hành vi model, token, latency, lỗi và quyền với NestJS thử. Giữ kết quả riêng khỏi benchmark snapshot, báo cấu hình đã chạy và giới hạn. |

DB thử NestJS đã được xác minh ở M09 nên blocker runtime đó đã đóng. Quota LLM thật và review người thật vẫn mở. Hai việc này chưa có checkpoint gửi request hay phiếu người thật đã nhận. Chỉ còn gói luyện chấm và các chứng cứ offline dùng ngay. [Trạng thái chính thức](STATE.json)

