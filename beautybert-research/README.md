# GlowUp BeautyBERT

Nghiên cứu cục bộ về 19 khía cạnh và ba cảm xúc trong bình luận mỹ phẩm tiếng Việt. [Báo cáo mới nhất](../docs/beautybert/Corpus/SPAN-REVIEW.md) trình bày kết quả ngoài fold, sai số và các giới hạn của nhãn AI.

| Thư mục | Nội dung |
|---|---|
| `corpus`, `annotation`, `configs` | Chuẩn bị corpus, gán nhãn và định nghĩa khía cạnh |
| `beauty` | Huấn luyện và suy luận v1 |
| `beauty_oof` | Kiểm toán và so sánh ngoài fold trên train |
| `beauty_span` | Xác minh cặp, điều chỉnh biên và so sánh hai cách bổ sung dữ liệu |
| `evaluation`, `training`, `scripts` | Mã pilot, các thành phần dùng lại và công cụ nghiên cứu |

## Kiểm thử độc lập với dữ liệu riêng

Chạy trong thư mục này với Python 3.10 và các phiên bản ở [requirements.lock](requirements.lock). Môi trường nghiên cứu dùng PyTorch CUDA 12.4. Hai bộ kiểm thử dưới đây dùng ví dụ tổng hợp.

```powershell
$py = '.venv/Scripts/python.exe'
$env:HF_HUB_OFFLINE = '1'
$env:PYTHONIOENCODING = 'utf-8'
& $py -B -m unittest discover -s tests -p test_beauty_oof.py
& $py -B -m unittest discover -s tests -p test_beauty_span.py
```

## Dữ liệu và mô hình cục bộ

Kho Git chỉ chứa mã, cấu hình, kiểm thử và tài liệu tổng hợp. Thư mục `data/` và `experiments/` trên máy nghiên cứu chứa corpus, nhãn, PhoBERT, checkpoint và dự đoán riêng. Chỉ sử dụng dữ liệu cho nghiên cứu cục bộ phi thương mại. Không đưa dữ liệu hoặc trọng số này lên Git. Giữ kín tập test trong quá trình tối ưu.

Xem [bàn giao v1](../docs/beautybert/Corpus/HANDOFF.md), [hướng dẫn OOF](../docs/beautybert/Corpus/OOF-REVIEW.md) và [hướng dẫn bộ xác minh](../docs/beautybert/Corpus/SPAN-REVIEW.md) để tái lập trên máy có đủ đầu vào.
