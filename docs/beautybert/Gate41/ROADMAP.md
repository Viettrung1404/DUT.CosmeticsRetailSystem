# Gate 4.1 · Tiếp tục từ kết quả đã khóa

[Trạng thái](STATE.json) · [Nhật ký](ledger.jsonl) · [Báo cáo](REPORT.md) · [Ngưỡng ban đầu](PLAN.md)

| Mốc đã chạy | Kiểm chứng |
|---|---|
| Tách dữ liệu và gán nhãn AI | [Danh sách lô](split.json), [đợt 1](train.json), [đợt 2](more.json), [chẩn đoán](challenge.json) |
| Đo tác động của nhãn AI | [Thiết kế](METHOD.md), [so sánh](first.json) |
| Dấu hiệu mô tả | [Lý do](LOCAL.md), [kết quả](second.json) |
| Gán lại 31 câu của luật và học trung lập | [Thiết kế](REFINE.md), [kết quả](third.json) |
| Giảm nhãn thừa | [Cách chọn](PRECISION.md), [kết quả](fourth.json), [khóa](frozen.json) |
| Chấm 60 câu sau khi khóa | [Nhãn tổng hợp](blind.json), [kết quả](holdout.json) |
| Thử thêm dữ liệu công khai sau khi chấm | [Nguồn và giới hạn](TRANSFER.md), [thử trên phát triển](transfer.json) |
| Đối soát | [Kiểm toán](audit.json), [quyết định](gate.json) |

**DONE · INCONCLUSIVE.** Bước kế tiếp NEW_SOURCE yêu cầu dữ liệu được phép sử dụng, nhận diện sản phẩm và có khả năng bổ sung lớp hiếm. Chưa mở P17. Giữ nguyên phiếu nhãn người, không mở Studio. Không tự chạy lại lô mù để chọn mô hình. Nhật ký của đợt này được tổng hợp từ thời điểm ghi tệp bằng chứng, kiểm tra và nối tiếp khi chạy lại audit. Nhật ký và trạng thái v1 của P00–P09 cùng các Gate trước giữ nguyên.

## Xác minh nhanh trên máy đã có dữ liệu

Chạy từ thư mục gốc dự án. Cần bản dữ liệu riêng, bộ nhớ đệm mô hình và nhãn AI đã khóa trên máy. Git chỉ có mã và số liệu tổng hợp. Không xóa bộ nhớ đệm để thử lại.

```powershell
Set-Location beautybert-research
$py = '.venv/Scripts/python.exe'
$env:PYTHONIOENCODING = 'utf-8'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
$env:HF_HUB_OFFLINE = '1'
& $py -m evaluation.g4_audit
& $py -m evaluation.g41_audit
& $py -m pytest -q tests --tb=short --disable-warnings
```

Đã chạy 54 kiểm thử thành công. Đối chiếu F1 cặp và khoảng bootstrap với cách tính bằng tập hợp. Kiểm tra trùng nhóm, nhãn Unicode, dấu vân tay tệp, chọn ứng viên và chạy lại nhật ký. Bộ kiểm thử riêng tư có thể bị bỏ qua khi thiếu dữ liệu. Bản gốc của 334 câu dự trữ chỉ được kiểm tra băm.

Nếu cần tái tạo, dùng đúng snapshot trên máy và một bản sao riêng. Thứ tự các module là annotation.g41 split, annotation.g41 train, annotation.g41_extra, annotation.g41 challenge, evaluation.g41_features, evaluation.g41_eval, evaluation.g41_local, evaluation.g41_recheck, evaluation.g41_refine, evaluation.g41_precision, annotation.g41 blind, evaluation.g41_transfer và evaluation.g41_audit. Gọi bằng Python với cờ -m. Các lệnh gán nhãn đọc đặc tả riêng trong data/gate41, không tạo đáp án từ mô hình. Khi tái dựng từ đầu chỉ đặt blind.txt vào bản sao sau khi khóa. Không đưa văn bản ra nhật ký dùng chung. Một số mô-đun từ chối ghi nếu tệp khác băm.

## Môi trường và chi phí

Python 3.10.7, scikit-learn 1.7.2, NumPy 1.26.4, SciPy 1.15.3, PyTorch 2.6.0+cu124, Transformers 4.49.0 và PyVi 0.1.1. PhoBERT cục bộ, không thuê GPU, không API tính phí, không mất thời gian gán nhãn của người dùng. Bộ nhớ đệm riêng của Gate 4.1 khoảng 136,3 MiB trên đĩa. Lần đo bổ sung 31 câu mất 14,15 giây cho bước tạo đặc trưng và điểm phụ. Thử chuyển miền mất 35,9 giây gồm bước học trên nguồn bổ sung 13,57 giây. Không đo đỉnh VRAM hay thời gian huấn luyện từ đầu của toàn chuỗi trong vòng này. Không dùng số đo Gate 4 thay thế.

Không có black trong môi trường. Dùng Ruff có sẵn ngoại tuyến để định dạng các mô-đun sau, giữ nguyên mã đã băm trước đó. Không thay gói của AI Agent, nguồn Search, Prisma hoặc API bán hàng.
