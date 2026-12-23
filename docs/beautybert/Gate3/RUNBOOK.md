# Gate 3 · Kiểm tra và tái lập

Bắt đầu bằng [trạng thái](STATE.json), [lộ trình](ROADMAP.md) và [kết luận](REPORT.md). Nhật ký cũ của P00–P09 vẫn trả STOP. P10 và Gate 3 có trạng thái riêng. Không tự động mở P14. Dữ liệu nội bộ chỉ dùng cục bộ cho nghiên cứu phi thương mại.

## Kiểm tra nhanh trong PowerShell từ gốc kho

```powershell
Set-Location beautybert-research
$py = '.\.venv\Scripts\python.exe'
$env:PYTHONIOENCODING = 'utf-8'
$env:HF_HUB_OFFLINE = '1'
$env:OMP_NUM_THREADS = '4'
$env:OPENBLAS_NUM_THREADS = '1'
& $py scripts/progress.py check
& $py -m evaluation.g3 check
& $py -m evaluation.g3_check
& $py -m pytest -q tests
```

Kiểm tra thứ ba đọc lại điểm riêng từng fold đã lưu, chọn lại cấu hình theo các phần train, tính lại TP/FP/FN, hai macro-F1, đối chứng, khoảng bất định và quyết định. Không chạy lại học mô hình. Nếu tệp tiến độ gặp gián đoạn khi ghi, dùng lệnh `& $py -m evaluation.g3 resume` để dựng lại bảng và trạng thái từ ledger, có kiểm tra hash bằng chứng. Nếu hash khác, đối chiếu nguyên nhân trước khi tiếp tục. Đầu ra theo từng câu, trọng số, danh sách nghi vấn và điểm fold thuộc experiments/gate3 hoặc experiments/p10, nằm ngoài Git.

## Tái lập từ đầu trên bản sao riêng

Cần cùng [môi trường P10](../P10/RUNBOOK.md), tệp cục bộ P10 gồm cả features.npz, polarity.npz, oof.npz, beautybert-p10.npz, dữ liệu đã khóa, encoder cục bộ và các bằng chứng trước P11. Git đơn thuần không có nhãn. Không chạy đè lô hiện tại. Ở bản sao mới, chuẩn bị thư mục docs/beautybert/Gate3 chỉ chứa PLAN.md, chưa có ledger hoặc kết quả Gate 3, không dùng lại thư mục experiments/gate3 từ lần chạy khác. Dùng các biến PowerShell trên.

```powershell
& $py -m evaluation.g3 audit
if ($LASTEXITCODE -ne 0) { throw 'P11' }
& $py -m evaluation.g3_models
if ($LASTEXITCODE -ne 0) { throw 'P12 models' }
& $py -m evaluation.g3_score P12
if ($LASTEXITCODE -ne 0) { throw 'P12 score' }
& $py -m evaluation.g3_neural
if ($LASTEXITCODE -ne 0) { throw 'P13 models' }
& $py -m evaluation.g3_score P13
if ($LASTEXITCODE -ne 0) { throw 'P13 score' }
& $py -m evaluation.g3_check
```

Nếu bị gián đoạn, đọc trạng thái trước. Các lệnh mô hình bỏ qua fold đã có tệp, chỉ dùng lại với đúng dữ liệu và mã nguồn. Lượt thực tế chạy trước phần neural song song với chuẩn bị P12, chỉ chấm E07/E08 ở P13. Lần tái lập sẽ dừng ở bước rà soát quyết định. So sánh chỉ số và cấu hình với bản lưu, viết báo cáo mới trước khi ghi nhận Gate3 DONE bằng hàm progress trong evaluation/g3.py. Không sao chép kết luận hoặc số đo thời gian của đợt cũ.

## Chi tiết kỹ thuật

- Ba phần ngoài và ba phần trong trên mỗi train dùng chung hàm folds của P09. Dữ liệu phân tầng theo ngành, nhóm theo family, kiểm tra chéo product và family. Chỉ dùng text và nhóm ngành lúc suy luận. Tách từ, BPE, ánh xạ Unicode và giới hạn 128 token như P10. Đặc trưng đông cứng lấy từ cache P10, mô hình LoRA nạp lại trọng số ban đầu mỗi lượt và kiểm tra đặc trưng khởi tạo ở tầng 6 với cache.
- P12 dùng Ridge dự đoán nhãn từ và khía cạnh, logistic C=10 học cực tính trên từ có bằng chứng. So sánh lấy mẫu có hoàn lại cho đủ lớp lớn nhất, trọng số theo số mẫu hiệu dụng với beta 0,995 và focal gamma 2. Hard negative tăng trọng số gấp ba cho 10% từ nền có điểm khía cạnh cao trên phần học của nhánh từ vựng. Không coi đây là dự đoán ngoài mẫu.
- Cửa sổ tối đa hai từ mỗi phía, ngắt ở ranh giới câu, dấu câu và một số từ tương phản. E04 kết hợp điểm tầng 6, 9 và từ vựng ở nhánh cặp, nối đặc trưng hai tầng ở nhánh cảm xúc. E05 gộp cảm xúc trong cửa sổ có trọng số theo khía cạnh dự đoán. E06 softmax theo từ cho từng khía cạnh với nhiệt độ 0,10. Đây là chú ý từ điểm khía cạnh đã học, chưa dùng riêng mạng attention có tham số. E05 chưa đánh giá chất lượng trích xuất ranh giới đoạn văn.
- E07 và E08 dùng LayerNorm, Linear 768→128, GELU, dropout 0,15 và Linear 128→61. Năm phần đầu ra gồm 42 cặp, 14 khía cạnh, 3 cảm xúc, cờ từ thuộc bằng chứng và cờ liên quan sản phẩm. Loss cặp có trọng số dương theo căn bậc hai tần suất nghịch đảo nhân 10. Các loss phụ lần lượt có hệ số 0,4, 0,08, 0,1 và 0,04. Batch 4, 5 epoch, AdamW với tốc độ học 0,003 cho đầu ra, 0,0002 cho adapter, clip gradient 1. LoRA hạng 8, alpha 16 trên query và value của sáu tầng đầu, tắt dropout encoder. So sánh cùng cách đọc đầu ra khi bật/tắt loss phụ. Số liệu GPU do PyTorch ghi, không bao gồm tổng bộ nhớ tiến trình.
- Cùng quy tắc lọc khía cạnh ngoài ngành và lưới 0,01 đến 0,99. Đuôi _per dùng một ngưỡng cho mỗi cực tính, các tên còn lại dùng một ngưỡng chung. Mỗi cấu hình chọn bằng OOF bên trong. 24 cấu hình × 2 phương pháp ngưỡng và hai dòng quy trình được chọn. Hàm chọn ghi trong [kế hoạch](PLAN.md). Tối đa F1 cặp không phải mục tiêu duy nhất. Ba fold ngoài lần lượt chọn separate_per, separate_per và context_per. Không fit lại trên toàn bộ dữ liệu sau khi Gate 3 chưa đạt.
- Dùng một seed 42, chưa đo biến thiên giữa các seed. Khoảng bootstrap 95% ghép cặp theo 60 nhóm sản phẩm từ dự đoán cố định, chưa bao gồm huấn luyện lại. Mọi kết quả đều mang tính thăm dò trên dữ liệu đã xem. Khi số nhãn thật bằng 0, báo số dự đoán thừa thay vì diễn giải F1 bằng 0.
- E03 trả HTTP 401 GatedRepo khi thử truy cập công khai trọng số gốc. Không dùng token, không thay thế bằng checkpoint không rõ nguồn. Trong kiểm thử, một lần dữ liệu giả lập có mã nhóm dạng tuple làm sklearn nhận sai số chiều. Đã đổi fixture sang mã chuỗi như dữ liệu thật và chạy lại toàn bộ kiểm thử.
