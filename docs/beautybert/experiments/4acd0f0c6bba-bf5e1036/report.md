# BeautyBERT · Kết quả thăm dò

Gate 2 chưa đạt. Có 9 lượt kiểm tra trong 37 lượt dự kiến, dưới 10% của 299 mẫu hợp lệ. F1 khía cạnh khi tự gán lại là 0.867, nhất quán cực tính trên khía cạnh trùng là 100.0%. Không dùng lượt lặp hoặc bản nháp để huấn luyện hay tính điểm mô hình.

Lô 4acd0f0c6bba. 299 mẫu. Có hỗ trợ bằng luật và 284 mẫu được gợi ý bởi Codex. Người duyệt có thể bị ảnh hưởng bởi gợi ý. Kiểm tra lặp cùng người, chưa có test độc lập.

| Mô hình | Micro-F1 cặp | Macro-F1 khía cạnh | Macro-F1 cực tính |
|---|---:|---:|---:|
| B0 | 0.293 | 0.045 | 0.305 |
| B1 | 0.380 | 0.617 | 0.408 |
| B2 | 0.535 | 0.484 | 0.467 |
| B3 | 0.405 | 0.385 | 0.479 |
| B4 | 0.280 | 0.245 | 0.480 |

| Mô hình | Da mặt | Son | Dầu gội | Đỉnh CUDA MiB | Thời gian 3 fold (s) |
|---|---:|---:|---:|---:|---:|
| B0 | 0.312 | 0.229 | 0.348 | 0 | 0.0 |
| B1 | 0.257 | 0.429 | 0.443 | 0 | 0.1 |
| B2 | 0.572 | 0.436 | 0.614 | 0 | 1.0 |
| B3 | 0.395 | 0.372 | 0.456 | 540 | 9.4 |
| B4 | 0.258 | 0.274 | 0.307 | 645 | 44.6 |

![Đường học](curve.svg)

## Lỗi và chi phí
- skin có 64 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
- negation có 69 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
- makeup có 84 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
- implicit có 17 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
- hair có 67 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
- service có 4 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
- teencode có 38 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
- mixed có 8 câu dự đoán lệch. Đối chiếu từng câu trong bản riêng để kiểm tra nhãn trước khi thay đổi phương pháp.
Các nhóm lỗi có thể trùng nhau. Phủ định, teencode là dấu hiệu theo luật. So lại các nhãn hiếm và kiểm tra lặp. Chưa kết luận ảnh hưởng tiêu cực giữa các ngành.
Chi phí gán nhãn gồm cả thời gian kiểm tra và bỏ qua. Ước tính một epoch LoRA dùng tốc độ H4 kỹ thuật, chưa gồm tách từ.
- 1000 câu khoảng 3.46 giờ kiểm duyệt và 34.2 giây H4.
- 3000 câu khoảng 10.38 giờ kiểm duyệt và 102.5 giây H4.
- 5000 câu khoảng 17.30 giờ kiểm duyệt và 170.8 giây H4.

## Quyết định
Dữ liệu INCONCLUSIVE · Transformer INCONCLUSIVE · Máy GO.
So với B0, khoảng chênh 95% theo bootstrap sản phẩm [0.19892235389155252, 0.2821201097720818]. Chênh ['B3', 'B2'] là [-0.17155338183222907, -0.08955337817409896]. So sánh thăm dò sau chọn mô hình.
Nếu có tín hiệu, đề xuất tăng nhãn nhóm yếu, đo trên test riêng và so học riêng với học chung. Nếu chưa đủ bằng chứng, kiểm tra nguồn và độ nhất quán trước. Không tự triển khai tiếp.