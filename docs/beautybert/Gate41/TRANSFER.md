# Thử tiếp sau khi chốt dự đoán Gate 4.1

Ứng viên precision đạt 81,85% và 81,43% trên phát triển nhưng F1 cặp chỉ đạt 78,61% trên lô mới. Không tái sử dụng lô đó để học, chọn ngưỡng hay đánh giá vòng mới. Lô chẩn đoán cũng không dùng để học. Nguồn học cũ còn 373 câu từ sản phẩm chỉ để học, chỉ 11 lượt dấu hiệu mô tả theo bộ phát hiện vòng 3. Thử thay nguồn.

## Nguồn bổ trợ

[UIT-ViLipBTA](https://huggingface.co/datasets/visolex/UIT-ViLipBTA/tree/4390ecd11bb6d2bb239f40e2b80f8f315f70f23c) của Anh Thi-Hoang Nguyen và Dung Ha Nguyen, UIT, VNU-HCM. [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Chỉ sử dụng cục bộ cho nghiên cứu phi thương mại. Dùng train.jsonl với nhãn silver có hỗ trợ LLM của nguồn, tách riêng khỏi nhãn do Codex tạo, không tải validation và test. Không dùng tên nhãn hàng, ngữ cảnh cha, ID làm đầu vào hoặc công bố bình luận. Bỏ liên hệ, lượt phản hồi lệ thuộc ngữ cảnh, câu quá ngắn hoặc gần trùng. Chỉ chuyển các nhãn có nghĩa gần nhau về màu, độ bám, giá, bao bì, mùi và kết cấu. Bỏ qua nhãn lệch nghĩa như Benefits. Đơn vị là video về sản phẩm môi, thiếu ID sản phẩm, không chứng minh được tách dòng son giữa hai nguồn. Không dùng dữ liệu này làm bằng chứng đạt Gate.

## Thí nghiệm chuyển miền

Chỉ đánh giá thăm dò trên 299 câu. Học bộ phân loại phụ riêng cho từng cặp trên văn bản TikTok, giữ tách biệt khỏi các mô hình Lazada. So sánh TF-IDF với PhoBERT đóng băng. Thêm điểm tương đối của cả hai vào bộ xác nhận học chéo, trộn đều với nhánh đã gán lại 31 câu. Giữ ngưỡng và quy tắc precision. So sánh với cách chỉ bổ sung điểm cho 6 khía cạnh tương thích. Không chọn lại theo lô mù. Nếu không đạt trên cả hai cách chia hoặc không có lô đa ngành hợp lệ mới, báo giới hạn, không kéo dài việc dò trên cùng tập.
