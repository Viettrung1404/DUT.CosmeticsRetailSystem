# Phase 05 · Giá và điều kiện phủ định

[Cập nhật Phase 07](../phase-07/REPORT.md) đã xử lý 111 cặp V1 và kiểm tra 14 câu rỗng. Số liệu dưới đây thuộc thời điểm trước khi bổ sung.

**PASS cho tiêu chí dev.** Chạy `node search-research/constraints.cjs` từ gốc dự án. [Kết quả từng câu](checks.json) lưu cả số sản phẩm trả về và các vi phạm.

Đặt kỳ vọng riêng theo mẫu câu và ID trước khi so với understand. Phát lại M5 và M6 từ raw.jsonl, yêu cầu thứ tự khớp kết quả lưu trữ trên 100 câu dev. Kiểm tra giá sinh viên tối đa 200.000 đồng, dưới 200k, từ 100k đến 300k, tối đa 500.000đ, trên 150k và hai câu ngoài catalog dưới 500k. Kiểm tra riêng không nâng tone, không hương liệu và phối hợp cả hai.

| Tiêu chí | Kết quả |
|---|---|
| Nhận diện giá đúng ≥ 95% | 22/22, không báo nhầm trên 78 câu còn lại |
| Nhận diện phủ định đúng ≥ 95% | 20/20, không báo nhầm trên 80 câu còn lại |
| Vi phạm giá hoặc thuộc tính bắt buộc | 0/67 lượt sản phẩm mỗi phương pháp trên 32 câu có điều kiện |
| Vi phạm theo nhãn Phase 02 trong Top 10 | 0 trên cả M5 và M6 |

10 câu có cả giá và phủ định. 14/32 câu có điều kiện trả rỗng ở cả M5 và M6, gồm câu kem chống nắng không nâng tone giá sinh viên. Không dùng kết quả rỗng làm bằng chứng nhận diện đúng. Cần bổ sung bằng chứng thuộc tính để tăng độ phủ. Bài kiểm tra theo mẫu câu chưa đo khả năng hiểu mọi cách diễn đạt hoặc độ chính xác của các yêu cầu mềm như nhẹ mặt.
