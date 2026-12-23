# BeautyBERT · P17–P20 và Gate 5

[Báo cáo và đề xuất P21–P23](REPORT.md) · [Giao thức ban đầu](PLAN.md) · [Trạng thái](STATE.json) · [Nhật ký](ledger.jsonl) · [Gate 4.1](../Gate41B/ROADMAP.md)

**Dừng ở REVIEW.** Đã chạy đủ các bước. Kết luận liên sàn và lợi thế kiến trúc đều là INCONCLUSIVE. Toàn bộ 424 bình luận đã được AI xử lý. Không mở lại hai lô này để tối ưu và không phát sinh việc cho người gán nhãn. Các đề xuất sau Gate 5 chưa chạy.

| Bước | Thực hiện | Bằng chứng |
|---|---|---|
| Chuẩn bị P17, P20 | DONE | [Chia dữ liệu](split.json), kiểm tra mã băm 334 câu dự trữ, 90 câu Tiki, 798 câu học |
| P18 | DONE | [Cấu hình](network.json), [đặc trưng](cache_features.json), [huấn luyện và checkpoint](training.json) |
| P19 | DONE | [Hai lần kiểm tra chéo](dev.json), [khóa dự đoán trước nhãn](frozen.json) |
| P17 | DONE | [Nguồn nhãn](p17_source.json), [nhãn](p17_labels.json), [Lazada](p17.json), [lọc gần trùng](p17_unique.json) |
| P20 | DONE | [Nguồn nhãn](p20_source.json), [nhãn](p20_labels.json), [Tiki](p20.json) |
| Gate 5 | DONE | [Đối soát](audit.json), [chú ý](alignment.json), [quyết định](gate.json) |
| Phân tích sau Gate | DONE | [So sánh với full_language và câu trùng vế](diagnostics.json) |

Ghi nhận theo thời điểm tệp kết quả được tạo. Lệnh kết thúc đối chiếu nhật ký, chỉ thêm các mốc chưa ghi và từ chối thay đổi bằng chứng cũ. Lần đầu gán cả hai lô trước khi chấm. Các bản kế hoạch, số liệu và nhãn của Gate 4.1 được giữ nguyên.

## Kiểm tra lại trên máy có dữ liệu

Từ thư mục gốc của dự án, dùng PowerShell và môi trường BeautyBERT riêng. Không cần huấn luyện lại.

```powershell
Set-Location beautybert-research
$py = '.venv/Scripts/python.exe'
$env:PYTHONIOENCODING = 'utf-8'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
$env:HF_HUB_OFFLINE = '1'
& $py -m evaluation.g5_close
& $py -m evaluation.g5_diagnostics
& $py -m pytest -q tests --tb=short --disable-warnings
```

Trên máy nghiên cứu, **67/67 kiểm thử qua**, gồm kiểm tra nhãn tiếng Việt và emoji, hai ý trái chiều cùng vế, chia theo dòng, mặt nạ padding, gradient, điều kiện quyết định và tái chấm từ tệp đã khóa. Tính lại sáu chỉ số bằng cách khác, kiểm tra checkpoint và nhật ký khi tái chấm. Số liệu F1 trùng khớp. Kiểm tra Ruff đầy đủ còn 22 cảnh báo trong mã đã khóa theo băm, gồm 16 cách viết dict, 5 thứ tự import và một hàm dùng biến vòng lặp trong g5_base. Hàm này được gọi ngay bên trong mỗi lượt khi tạo cache. Giữ nguyên mã đã dùng để tránh mất khả năng xác minh bản chạy.

## Dựng lại khi cần kiểm toán

Chỉ dựng từ đầu trong bản sao có [dữ liệu và kết quả tiền nhiệm](../Gate41B/ROADMAP.md) cùng môi trường tương ứng. Dùng Python với cờ `-m` theo thứ tự dưới đây. Tệp nhãn chi tiết cùng dữ liệu gốc, điểm từng câu và checkpoint thuộc vùng riêng. Kho mã chỉ có số liệu tổng hợp nên không thể tái tạo nhãn AI chỉ từ Git.

1. `annotation.g5 split` chọn hai lô, lưu mã băm và kiểm tra chồng lặp. Dùng nguồn đã lưu cục bộ, không cào thêm dữ liệu.
2. `evaluation.g5_base` tạo năm bộ đặc trưng. `evaluation.g5_train` chạy ba biến thể với seed 42, 17, 97, AdamW 0,0025, 10 epoch, batch 64. `evaluation.g5_stack` đối chiếu với bản cũ và khóa kết quả. Dùng ba phần chia theo dòng với hai seed 42 và 137. Giữ nguyên thứ tự P17 rồi P20.
3. Sau khi khóa dự đoán mới đặt phiếu riêng `data/gate5/p17.clauses` và `p20.clauses`. Với từng tên lô, chạy `annotation.g5_spans p17` rồi `annotation.g5 p17` và tương tự cho p20. Mỗi dòng là chỉ số câu theo thứ tự và thẻ gồm mã khía cạnh, dấu cảm xúc, số vế từ 0, dấu ~ nếu ngầm. Có thể chỉ định cụm con bằng dấu hai chấm và dùng gạch dưới thay khoảng trắng. v chỉ dịch vụ, n thiếu thông tin và x loại khỏi chấm. Đối chiếu băm phiếu và nhãn với hồ sơ trước khi sử dụng.
4. Chạy các lệnh kiểm tra lại. Đối chiếu song song với bản gốc vì thời gian chạy, thiết bị và tệp nhị phân có thể khác. Không xóa tệp, sửa nhãn hoặc đổi ngưỡng khi gặp sai khác. Các bước có cache chỉ tái sử dụng nếu qua kiểm tra tương ứng.

Không dùng API trả phí, không triển khai vào hệ thống bán hàng. Các nguồn chỉ dùng trong phạm vi nghiên cứu đã ghi ở [giao thức](PLAN.md).
