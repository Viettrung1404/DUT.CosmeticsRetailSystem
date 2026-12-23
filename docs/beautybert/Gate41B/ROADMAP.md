# Gate 4.1 · Kiểm chứng với dữ liệu Tiki và Lazada

[Báo cáo](REPORT.md) · [Trạng thái](STATE.json) · [Nhật ký](ledger.jsonl) · [Lịch sử](../Gate41/REPORT.md)

| Phần đã hoàn thành | Kết quả | Bằng chứng |
|---|---|---|
| Nguồn mới | 2.251 ứng viên, 37 dòng sản phẩm | [Giao thức](PLAN.md), [lô](split.json), [nhãn](train.json) |
| Học | 149 câu Tiki và 270 câu bổ sung cũ | [Phương pháp](METHOD.md), [thực nghiệm](models.json) |
| Chọn phiên bản | 80 câu phụ, chọn polarity | [Giao thức](VERIFY.md), [đối chứng](comparison.json), [khóa](frozen.json) |
| Kiểm tra Tiki | INCONCLUSIVE | [Điểm](holdout.json), [đối soát](audit.json), [quyết định](gate.json) |
| Chuyển ngược | Thêm 80 câu vào học, chọn full_language | [Giao thức](RETURN.md), [đối chứng](return_dev.json), [khóa](return_frozen.json) |
| Kiểm tra Lazada | GO trong pilot | [Điểm](return_holdout.json), [đối soát](return_audit.json), [quyết định](return_gate.json) |
| Độ nhạy | 9/13 lần bỏ một dòng Lazada vẫn đạt tất cả mốc | [Tính lại độc lập](sensitivity.json) |

**Điểm dừng.** Gate 4.1 đủ ngưỡng với pilot Lazada. Trường decision chung trong STATE là kết luận cho cả hai sàn, còn platforms ghi kết quả từng sàn. Chưa có bằng chứng cùng một phiên bản đạt trên cả hai. Dừng trước P17. Không yêu cầu thêm lượt gán nhãn. Nếu kiểm chứng tiếp, cần dữ liệu mới độc lập có nhiều nhãn hiếm. Đóng băng các lô mù đã xem.

## Kiểm tra lại không huấn luyện

Chạy trên máy có snapshot riêng và bộ nhớ đệm, từ thư mục gốc dự án. Không chạy mô-đun tạo lô hoặc huấn luyện để đọc lại điểm.

```powershell
Set-Location beautybert-research
$py = '.venv/Scripts/python.exe'
$env:PYTHONIOENCODING = 'utf-8'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
$env:HF_HUB_OFFLINE = '1'
& $py -m evaluation.g41b_audit
& $py -m evaluation.g41b_sensitivity
& $py -m pytest -q tests --tb=short --disable-warnings
```

60 kiểm thử đã qua trên máy có dữ liệu. Máy không có dữ liệu riêng có thể bỏ qua kiểm thử tích hợp. Lệnh kiểm toán kiểm tra băm, tách dòng, tái tạo dự đoán từ điểm đã lưu, tính lại F1, bootstrap và kiểm tra nhật ký. Lệnh thứ hai kiểm tra sáu chỉ số bằng NumPy và mô phỏng bỏ từng dòng. Lịch sử được tổng hợp theo thời điểm ghi tệp rồi xác minh khi chạy lại. Không sửa STATE hoặc ledger của đợt cũ.

## Dựng lại theo thứ tự trong bản sao riêng

Dùng [môi trường trước](../Gate41/ROADMAP.md), dữ liệu riêng và các đặc trưng đã khóa của các đợt trước. Nguồn bổ sung là [Tiki phiên bản 1](https://www.kaggle.com/datasets/farmingfree/vietnamese-e-commerce-suspicious-reviews-dataset/versions/1). Tệp ZIP nội bộ data/g41b/6.zip phải khớp SHA-256 trong split.json. Không đưa bản ghi gốc, đầu ra cấp câu, bộ nhớ đệm hoặc nhãn chi tiết vào Git.

1. Dùng annotation.g41b split và annotation.g41b train để dựng lô và đọc phiếu nhãn AI riêng. Chạy evaluation.g41b_features và evaluation.g41b_models.
2. Dùng annotation.g41b_verify, evaluation.g41b_validation và evaluation.g41b_freeze. Chỉ sau khi khóa mới cung cấp tệp nhãn blind.txt cho annotation.g41b blind.
3. Dùng annotation.g41b_return split, evaluation.g41b_reverse và evaluation.g41b_final. Chỉ sau khi khóa mới đặt return.txt cho annotation.g41b_return tags. Cuối cùng dùng hai lệnh kiểm toán bên trên.
4. Gọi các module bằng Python với cờ -m. Chỉ dựng các giai đoạn từ đầu trong bản sao trống cho đợt này, theo đúng thứ tự. Các tệp đã khóa không được ghi đè. models.json ghi danh sách cache lúc kết thúc đợt đầu, chạy lại mô-đun huấn luyện sau khi đã có cache của đợt tiếp theo có thể báo khác hồ sơ. Không xóa kết quả cũ để né kiểm tra.

**Chi phí.** Không thuê GPU, không API trả phí, không dùng thời gian gán nhãn của chủ dự án. Tổng thời gian đo riêng 19 bước tính và ghi cache khoảng 274 giây, dung lượng riêng của experiments/g41b khoảng 272 MiB. Chưa bao gồm kiểm kê, đọc nhãn, tải dữ liệu, kiểm thử hoặc các cache kế thừa. Chưa đo đỉnh VRAM toàn chuỗi. Không thay đổi AI Agent, Search, Prisma hoặc API bán hàng.
