# Báo cáo giữa kỳ · BeautyBERT
**Gate 1 đạt cho nghiên cứu cục bộ.** Kiểm chứng chất lượng mô hình còn chờ người gán nhãn. Chưa có F1 của pilot.

| Câu hỏi | Bằng chứng | Kết luận hiện tại |
|---|---|---|
| Có thể thử đa ngành? | [300 câu từ 60 sản phẩm](../data-audit/selection.json) và quyền nghiên cứu giới hạn | Đủ để thử. Hiệu quả đầu tư nhãn lớn chưa rõ. |
| Có đáng dùng Transformer? | Đã chạy được nhưng chưa có đối chứng thực | INCONCLUSIVE |
| Máy chạy được không? | [5 phép đo kỹ thuật](../evidence/hardware-20261221-144915.json) | GO cho bước thử nhỏ. Chưa đo tải dài. |

## P03 · Ryzen 5 5600H, GTX 1650 4 GiB, Python 3.10.7, PyTorch 2.6.0 cu124
| Phép thử | Tham số cập nhật | Mẫu/s | MiB đỉnh tensor CUDA | MiB đỉnh RAM tiến trình | Giây / 1.000 mẫu |
|---|---:|---:|---:|---:|---:|
| H1 TF-IDF logistic CPU | — | 2.793 | 0 | 570 | 0,36 |
| H2 suy luận | 0 | 61,40 | 532 | 1.170 | 16,29 |
| H3 encoder cố định | 592.130 | 59,31 | 545 | 1.391 | 16,86 |
| H4 LoRA | 887.042 | 29,28 | 655 | 1.681 | 34,15 |
| H5 mở tầng cuối | 7.680.002 | 47,19 | 652 | 1.688 | 21,19 |

Dùng [checkpoint wonrax](https://huggingface.co/wonrax/phobert-base-vietnamese-sentiment) và 16 câu giả nhị phân tự tạo đã tách từ, đệm tới 128, batch 2. H1 lặp fit 30 lần. H2–H5 bỏ vòng khởi động khi tính tốc độ. H3–H5 có gradient hữu hạn, loss giảm, học thuộc 16 câu. H3 nạp lại được classifier. H4 đạt loss 0,1721 → 0,000051. Không suy ra khả năng tổng quát hóa từ học thuộc.
 
RAM là đỉnh của tiến trình tích lũy. Đỉnh CUDA tính tensor do PyTorch cấp phát, không gồm toàn bộ driver. Tốc độ ngoại suy chưa gồm tải mô hình, đọc file, tách từ hay validation. H4 dự kiến khoảng 34/102/171 giây cho 1k/3k/5k mẫu mỗi epoch ở điều kiện này. H5 nhanh hơn H4 trong phép thử do H4 phải lan truyền ngược qua nhiều tầng. Cần đo lại với bài toán thật.

## Quyết định kế tiếp
Dừng nếu trung vị câu ngắn vượt 20 giây hoặc tỷ lệ khó vượt 15% ở lần kiểm đầu. Không tăng ngân sách 90 phút. Sau Gate 2 mới đo P07–P09. Không diễn giải chênh ngành như ảnh hưởng tiêu cực của học đa nhiệm khi chưa có đối chứng riêng.
