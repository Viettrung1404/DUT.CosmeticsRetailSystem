# P14–P16 đã hoàn tất · Gate 4 INCONCLUSIVE

Đọc [trạng thái](STATE.json), [lượt mù trực tiếp](live.json), [kết quả kiểm chứng](STATUS.md) và [báo cáo](REPORT.md). Các kết quả của Gate 3 nằm ở thư mục riêng. [Nhật ký](ledger.jsonl) giữ cả quyết định sơ bộ và kết quả sau khi chốt.

| Mốc | Điều kiện kiểm tra | Bằng chứng |
|---|---|---|
| P14 | Cách ly 15 dòng sản phẩm và lưu riêng nhãn yếu | [Lô mù](split.json), [lô học](p14.json) |
| P15 | Ba cấu hình, ba seed, gradient hữu hạn và kiểm tra nạp lại đầu phân loại | [Huấn luyện](training.json) |
| P16 kỹ thuật | Dự đoán trên hai cách chia, khớp từng dự đoán của mốc cũ, khóa đầu ra trên 30 câu mới | [Điểm](dev.json), [dự đoán đã khóa](frozen.json) |
| P16 mù | 30/30 hợp lệ, 15 dòng sản phẩm, 77,78% F1 cặp | [Kết quả](p16.json), [đối soát](audit.json) |
| Gate 4 | Đã chốt INCONCLUSIVE, dừng trước P17 | [Quyết định](gate.json), [đề xuất](REPORT.md#quyết-định-đầu-tư) |

## Kiểm tra kết quả đã chốt

Dùng PowerShell từ gốc dự án. Không cần khởi động lại Studio hay huấn luyện lại. Không có lượt nào đang chờ người dùng.

```powershell
Set-Location beautybert-research
$py = '.venv/Scripts/python.exe'
$env:HF_HUB_OFFLINE = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& $py -m evaluation.g4_audit
```

Lệnh đối soát chín cấu hình và khoảng bootstrap từ dữ liệu riêng đã lưu. Giữ nguyên cả preliminary.json và gate.json. Quyết định hiện hành nằm trong gate.json. Cột F1 tiêu cực trong bảng tự động không có giá trị đánh giá vì thiếu cặp tham chiếu tiêu cực.

## Kiểm chứng sâu khi có lý do

Giữ nguyên các tệp riêng trong data và experiments. Nếu dấu vân tay thay đổi, dùng thư mục thí nghiệm mới thay vì ghi đè lịch sử.

```powershell
& $py -m evaluation.gate3t_check
& $py -m evaluation.g4_data
& $py -m evaluation.g4_train
& $py -m evaluation.g4_score
& $py -m evaluation.g4_finish
& $py -m pytest -q tests
```

Hai lệnh đầu của Gate 4 sử dụng lại tệp đã kiểm tra. Lệnh g4_score huấn luyện lại các bộ xác nhận từ điểm đã lưu để so sánh từng dự đoán. Giữ nguyên phiên bản thư viện và số luồng khi đối soát. Không sử dụng tài nguyên trả phí hoặc thay đổi hệ thống bán hàng.
