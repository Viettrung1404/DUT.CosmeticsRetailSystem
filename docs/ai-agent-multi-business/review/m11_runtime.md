# Gói review M11 · Runtime và tái lập

Mở báo cáo [M11](../13_real_model_pilot_report.md) và [manifest thí nghiệm](../m11-experiment-manifest.json). Gói giữ code M11, cấu hình, kiểm thử, ledger và kết quả wiring. [Trace real](../evidence/m11-real-status.json) giữ hai lượt 403, preflight thành công sau sửa header, các phiên pilot G/S và các lượt chat real đã chạy. Khi có số liệu mới, xuất status từ SQLite và đóng gói, giữ gói hiện tại làm mốc.

## Chạy từ mã nguồn

Dùng checkout GlowUp và virtualenv repo. Đối chiếu hash trong experiment manifest. ZIP giữ đúng đường dẫn source từ root. Module M11 gọi gateway, adapter, scorer và frontend loopback M09 đã có trong repo. Phép thử wiring và đọc archive không cần account evidence.

~~~powershell
Set-Location ai-service
$env:PYTEST_DISABLE_PLUGIN_AUTOLOAD='1'
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider tests/test_multi_business_m11.py tests/test_multi_business_g.py tests/test_multi_business_scope.py
$mockRun = Join-Path $env:TEMP ('m11-wiring-' + [guid]::NewGuid().ToString('N') + '.sqlite')
.\.venv\Scripts\python.exe -B -m research.multi_business.m11.runner --mode mock --phase pilot --checkpoint $mockRun
~~~

Tái lập phần NestJS từ root chạy `node backend/test/live-contract/run.cjs health`. Khi runner xác minh `glowup_readiness_test`, dùng `.\.venv\Scripts\python.exe -B -m research.multi_business.m11.chat --mode mock --checkpoint $mockRun` ở `ai-service`. Có thể thêm `--serve 8767` để dùng giao diện loopback, gửi đúng câu trong [cases.json](../../../ai-service/research/multi_business/m11/cases.json), mỗi hội thoại dùng phiên trình duyệt riêng.

## Chứng cứ tài khoản riêng cho real

Lưu file xác nhận cục bộ bên ngoài repo, chỉ sau khi xem Billing/Plan và Limits của tổ chức/dự án sở hữu Groq key. `rpd_remaining` và `tpd_remaining` là phần headroom thực có thể dành cho M11 trong ngày quan sát. Có thể chọn thấp hơn phần còn lại sau khi đối chiếu Usage. `itpm` và `otpm` chỉ thêm nếu Limits nêu trần tách riêng. Các giá trị `null` bên dưới là chỗ để điền từ chứng cứ. Trạng thái Free được chuyển thành hai trường plan và paid billing bên dưới. Dùng thời điểm quan sát UTC thực, hiệu lực xác nhận tối đa 24 giờ.

~~~json
{
  "source": "account_console_free_plan_and_limits",
  "observed_utc": null,
  "plan": "Free",
  "paid_billing_enabled": false,
  "model": "openai/gpt-oss-20b",
  "rpm": null,
  "tpm": null,
  "rpd_remaining": null,
  "tpd_remaining": null
}
~~~

M11 đọc key từ `ai-service/.env` khi account admission qua. Không lưu key, ảnh Console, thông tin thanh toán, file xác nhận, SQLite hay `.env` vào gói review. Provider retry bằng 0. Lần thứ ba dùng pha `preflight-user-agent` theo phân bổ người dùng đã duyệt. Lệnh status đọc cả ba preflight. Giữ nguyên checkpoint khi đọc lại. Xem điều kiện thực thi trong báo cáo M11.

