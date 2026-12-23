# Tiếp tục Gate 3 lần 3

Đọc [trạng thái kỹ thuật](STATE.json), [trạng thái kiểm tra mù](blind.json) và [nhật ký](ledger.jsonl) trước khi làm tiếp. Phiên này độc lập với trạng thái đã đóng của P00–P13 và Gate 3 lần 2.

| Mốc | Điều kiện hoàn thành | Bằng chứng |
|---|---|---|
| S1 · Quy tắc | Phân tích ba câu lệch, cố định cách chấm | [Hướng dẫn](GUIDE.md), [kế hoạch](PLAN.md) |
| S2 · Chuẩn bị | Chọn ngẫu nhiên 4 câu mỗi nhóm, loại 15 lượt cũ, thử trên Chrome với câu giả | [Mẫu](sample.json) |
| S3 · Độ lặp | Người duyệt tự làm, kết thúc sau 12 câu hoặc 15 phút | [Trạng thái trực tiếp](blind.json) |
| S4 · Thực nghiệm song song | 3 phần ngoài, 9 phần trong, đối chứng cùng điều kiện | [Điểm](results.json) |
| S5 · Kiểm tra lỗi | Tách riêng ba cách gộp được thử sau khi thấy lỗi | [Thiết kế](DIAGNOSTIC.md), [kết quả](diagnostic.json) |
| S6 · Kết luận kỹ thuật | Kiểm tra lại kết quả và đưa ra đề xuất có điều kiện | [Báo cáo](REPORT.md) |

## Tiếp tục đúng phiên

Từ thư mục gốc, dùng PowerShell trong môi trường nghiên cứu. Kiểm tra này không huấn luyện lại.

```powershell
Set-Location beautybert-research
$py = '.venv/Scripts/python.exe'
$env:HF_HUB_OFFLINE = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& $py -m evaluation.stage3s_check
```

Nếu S3 còn WAITING_USER, dùng [Studio](http://127.0.0.1:4201/). Chỉ khi máy chủ đã tắt mới chạy `& $py -m annotation.blind12` từ thư mục nghiên cứu. Không khởi động lại phiên cũ ở cổng khác. Máy chủ tự lưu nhãn và công bố số liệu tổng hợp khi lưu, hoàn tác, tạm dừng hoặc hết giờ. Tệp blind.json là nguồn trạng thái S3 duy nhất. Không lưu lại nội dung đánh giá vào tài liệu.

Khi S3 DONE, chạy lại lệnh kiểm tra. Nếu repeat_check sai thì xem số lượt dùng được và các khía cạnh bất đồng. Nếu đúng thì cân nhắc phép thử tiếp theo trong báo cáo. Dừng trước P14 trong cả hai trường hợp. Không dùng điểm mô hình để điền nhãn kiểm tra.

## Đối soát khi có nghi vấn

```powershell
& $py -m pytest -q tests
& $py -m evaluation.stage3s
& $py -m evaluation.stage3s_eval
& $py -m evaluation.stage3s_diagnostic
& $py -m evaluation.round2_audit
& $py -m evaluation.g3_check
& $py scripts/progress.py check
```

Cần các tệp dữ liệu và đặc trưng cục bộ của P10 và Gate 3 lần 2. Lệnh stage3s kiểm tra chữ ký và chỉ tính phần thiếu. Hai lệnh chấm từ bộ nhớ đệm so khớp kết quả đã ghi. Nếu chữ ký hoặc số liệu thay đổi, giữ lại bản cũ và ghi nhận nguyên nhân trước khi tạo đợt mới. Không đưa dữ liệu thô, dự đoán từng câu hoặc mô hình vào Git.
