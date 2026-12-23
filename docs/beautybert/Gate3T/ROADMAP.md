# Gate 3 lần 4 · Dừng trước P14

Đọc [báo cáo](REPORT.md), [trạng thái](STATE.json), [nhật ký](ledger.jsonl) và [kiểm chứng](verification.json). Các đợt trước giữ nguyên làm bằng chứng lịch sử.

| Mốc | Thực hiện | Kết quả và bằng chứng |
|---|---|---|
| T1 · Đối soát 12 câu | DONE | Đủ điều kiện thử tiếp trên nhãn gốc theo [kiểm tra mù](../Gate3S/blind.json) |
| T2 · Xác nhận cặp | DONE | [Kế hoạch](PLAN.md), [bảng kết quả](results.json). F1 cặp 80,50%, 3A và 3B INCONCLUSIVE |
| T3 · Thử trung lập và seed học | DONE | [Thiết kế](NEUTRAL.md), [kết quả](neutral.json). Một số biến thể đạt 3A trên cách chia gốc |
| T4 · Chia lại sản phẩm | DONE | [Thiết kế](RESPLIT.md), [kết quả](resplit.json). Chưa lặp lại được mức 3A |
| T5 · Đối soát và quyết định | DONE | [Kiểm tra](verification.json). Dừng trước P14, chưa triển khai |

## Tiếp tục từ tệp cục bộ

Chạy PowerShell từ gốc dự án. Lệnh cuối chỉ kiểm tra dữ liệu và kết quả đã lưu. Cần giữ các tệp riêng của P10, Gate 3, Gate 3R, Gate 3S và Gate 3T trên máy.

```powershell
Set-Location beautybert-research
$py = '.venv/Scripts/python.exe'
$env:HF_HUB_OFFLINE = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& $py -m evaluation.gate3t_check
```

Chỉ khi cần xác minh sâu mới chạy các lệnh bên dưới. Các lệnh tạo đặc trưng bỏ qua phần đã lưu sau khi kiểm tra chữ ký. Các lệnh chấm so khớp kết quả của cùng phiên bản, không ghi đè kết quả khác số liệu.

```powershell
& $py -m evaluation.verify_pairs_base
& $py -m evaluation.verify_pairs
& $py -m evaluation.verify_neutral
& $py -m evaluation.resplit_base
& $py -m evaluation.verify_resplit
& $py -m pytest -q tests
& $py -m evaluation.gate3t_check
```

Hai cách chia được kiểm tra riêng. Bảng chính có cả các mốc cũ để so sánh. Bảng bổ sung gồm nhiều cấu hình dùng chung dự đoán. Không cộng các dòng thành số mô hình độc lập. Biến thể window và union chỉ thay tập dự đoán trung lập nên giữ thứ tự cảm xúc có điều kiện từ bộ chung. Các dự đoán theo câu nằm ngoài Git trong experiments/gate3t.

Đề xuất kế tiếp là thiết kế phép xác nhận trên sản phẩm độc lập và tách lô kiểm tra lỗi khỏi lô đánh giá đại diện. Chưa tự mở lô đánh giá mới.
