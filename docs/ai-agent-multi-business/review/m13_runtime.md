# M13 · Runtime và tái lập

Từ root của checkout GlowUp, dùng virtualenv đã cài phụ thuộc. Gói review giữ cùng đường dẫn tương đối với repo để đối chiếu manifest, mã, kết quả và trace. Dùng checkout đầy đủ để chạy các lệnh. [Báo cáo](../16_context_state_engineering_report.md) · [Manifest](../m13-manifest.json) · [Bảng từng ô](../evidence/m13-results.json) · [Ledger](../m13-ledger.jsonl)

## Kiểm offline

~~~powershell
Set-Location ai-service
$env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider tests/test_multi_business_m13.py
.\.venv\Scripts\ruff.exe check --no-cache research/multi_business/m13 tests/test_multi_business_m13.py scripts/multi_business/handoff_m13.py
.\.venv\Scripts\python.exe -B -m research.multi_business.m13.run status
~~~

Lệnh status chỉ đọc kết quả của checkpoint M13 sau khi tạo schema SQLite nếu checkpoint chưa tồn tại. Các bài kiểm archive dùng output xác định và snapshot.

Để tái hiện đối chứng qua NestJS, kiểm health của stack thử rồi chạy lệnh dưới đây từ `ai-service` với một tên output mới. Dùng [trace đối chứng gốc](../evidence/m13-offline-controls.json) để so sánh.

~~~powershell
.\.venv\Scripts\python.exe -B -m scripts.multi_business.check_m13_offline --nest --out .runs/m13-offline-reproduction.json
~~~

## Tiếp tục đợt real

Dùng cùng tài khoản Free và model đã khóa. Đọc điều kiện quota và giai đoạn dang dở trong [RUNBOOK](../RUNBOOK.md). Kiểm đúng instance NestJS thử từ root bằng `node backend/test/live-contract/run.cjs health` trước các lệnh `demo`, `legacy` và `fresh`. Checkpoint giữ tất cả lượt đã gửi và các ô đã chốt. Lệnh regression không giới hạn family sẽ bỏ qua ô đã chốt; `--family B2` chỉ xử lý ô báo giá của bản hiện tại.

~~~powershell
Set-Location ai-service
.\.venv\Scripts\python.exe -B -m research.multi_business.m13.run regression
.\.venv\Scripts\python.exe -B -m research.multi_business.m13.run demo
.\.venv\Scripts\python.exe -B -m research.multi_business.m13.run legacy
.\.venv\Scripts\python.exe -B -m research.multi_business.m13.run fresh
.\.venv\Scripts\python.exe -B -m scripts.multi_business.handoff_m13 --package
~~~

Ba lệnh chat đi qua HTTP loopback với cookie riêng cho từng hội thoại. Dữ liệu thử được cấp qua adapter NestJS. Oracle của các ca nghiệm thu chỉ đi vào scorer. Mã hỗ trợ và trace D1/B2/P1 của bản v1–v3 được lưu riêng trong các archive, không ghép điểm vào bản hiện tại.
