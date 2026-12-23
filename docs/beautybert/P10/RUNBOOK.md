# P10 · Chạy cục bộ và tái lập

Đọc [trạng thái](STATE.json), [báo cáo](REPORT.md) và [giới hạn nguồn](../data-audit/README.md). Làm việc từ gốc kho mã trong PowerShell, dùng môi trường riêng đã chuẩn bị theo [hướng dẫn pilot](../RUNBOOK.md). Mặc định chỉ kiểm tra và suy luận. Không chạy lại Studio.

```powershell
Set-Location beautybert-research
$py = '.\.venv\Scripts\python.exe'
$env:PYTHONIOENCODING = 'utf-8'
$env:HF_HUB_OFFLINE = '1'
$env:OMP_NUM_THREADS = '4'
$env:OPENBLAS_NUM_THREADS = '1'
& $py scripts/progress.py check
& $py -m evaluation.check_p10
& $py -m pytest -q tests
& $py -m evaluation.local predict makeup 'Màu son đẹp nhưng nhanh trôi.'
```

Ngành là skin, makeup hoặc hair. Đầu vào chuẩn hóa NFC. Offset bắt đầu từ 0, không bao gồm ký tự kết thúc. Cờ truncated báo văn bản vượt 128 token. Điểm đầu ra là điểm xếp hạng của cặp. Mô hình cục bộ gồm encoder trong data/phobert và các bộ phân loại trong experiments/p10/beautybert-p10.npz. Chỉ suy luận không cần nạp dữ liệu gán nhãn. Không đưa hai thư mục này lên Git hay ứng dụng thương mại.

## Tái lập khi cần

Để giữ nguyên kết quả gốc, dùng bản sao cục bộ riêng với thư mục experiments/p10 ban đầu trống. Cần đúng data/session.json đã khóa, pilot.json, các tệp nguồn trong manifest, taxonomy, checkpoint và experiments/4acd0f0c6bba-bf5e1036/validation.json của P09. Không thể dựng lại nhãn người duyệt chỉ từ Git. Đối chiếu [phiên bản thư viện và dấu vân tay](audit.json) và [manifest checkpoint](../evidence/inputs.json). Chạy lần lượt sau khi đặt biến môi trường như trên.

```powershell
foreach ($module in @('lora_probe','context','p10','calibrate_lora','polarity','lexical_control')) {
    & $py -u -m "evaluation.$module"
    if ($LASTEXITCODE -ne 0) { throw "Dừng tại $module" }
}
& $py -m evaluation.local fit
if ($LASTEXITCODE -ne 0) { throw 'Kiểm tra lưu mô hình thất bại' }
& $py -m evaluation.check_p10
```

- lora_probe và calibrate_lora dùng lại tệp điểm đã có để tiếp tục sau gián đoạn. Chỉ dùng bộ nhớ đệm cùng phiên, mã nguồn và cấu hình. Máy khác có thể có sai khác số học. Khi sai lệch, đối chiếu từng câu P09 và phiên bản trước khi so sánh. Không thay kết quả chuẩn để vượt kiểm thử.
- context lưu vector theo từ và câu từ checkpoint cố định. p10 chạy đối chứng chính. polarity và lexical_control kiểm tra nhánh cảm xúc và đối chứng từ vựng. local fit chỉ dùng sau khi đã đánh giá xong, so sánh đầu ra trước và sau tuần tự hóa trên mọi từ với sai số tuyệt đối tối đa 1e-6.
- check_p10 kiểm tra phiên, độ phủ bằng chứng, tính lại chỉ số từ dự đoán, so sánh cấu hình, phiên bản và hash với audit.json. Trạng thái STOP của scripts/progress.py thuộc P09. P10 có nhật ký riêng vì trình quản lý cũ chỉ hỗ trợ P00–P09.
