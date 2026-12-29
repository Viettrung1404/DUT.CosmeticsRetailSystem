# Kiểm chứng lại Gate 4.1 trên Tiki

Giữ nguyên [kết quả ban đầu](../Gate41/REPORT.md). Không mở P17, không dùng P16 hoặc lô mù cũ để học hay chọn ngưỡng. Không cần thêm nhãn người. Gán nhãn AI theo sổ tay 0.1 và [bổ sung](../Gate3S/GUIDE.md). Chỉ nghiên cứu riêng trên máy.

## Giao thức trước khi xem bình luận

Nguồn mới là [Vietnamese E-commerce Suspicious Reviews Dataset](https://www.kaggle.com/datasets/farmingfree/vietnamese-e-commerce-suspicious-reviews-dataset) của farmingfree, Tiki, v1, CC BY-NC-SA 4.0 theo [metadata](https://www.kaggle.com/api/v1/datasets/view/farmingfree/vietnamese-e-commerce-suspicious-reviews-dataset). Dùng các trường tên sản phẩm, ID sản phẩm, ID nhận xét và nội dung để lập mẫu. Không dùng sao, danh tính người viết hoặc nhãn nghi vấn của nguồn. Dữ liệu có thể gồm phản hồi không xác thực. Giữ dữ liệu, nhãn dẫn xuất và tham số học riêng tư. Không triển khai vào hệ thống bán hàng.

Chọn các dòng qua tên, gộp biến thể, loại những dòng có khả năng trùng Lazada, chỉ dùng dưỡng da mặt, son và dầu gội. Lọc 22–280 ký tự, dấu hiệu thông tin cá nhân, trùng và gần trùng. Giữ lại cả đánh giá dịch vụ. Khóa trước 60 câu mới lấy ngẫu nhiên theo sản phẩm, mỗi ngành 4 dòng x 5 câu, seed 410. Không xem nhãn, sao, thống kê cảm xúc hay dự đoán để chọn. Các dòng khác dùng cho học phụ và chẩn đoán, ưu tiên phủ định, so sánh, phát biểu mô tả và phản ứng. AI tự đọc và gán từng đoạn, đánh dấu phần khó. Không xem đáp án AI là kiểm chứng độc lập bằng người. Không đổi lô vì thiếu lớp hoặc điểm thấp.

Giữ cả hai cách chia chéo theo sản phẩm 42 và 137 trên cùng 299 câu gốc. Bổ sung dữ liệu chỉ ở phần học. Giữ bộ xác nhận chéo bên trong. So sánh mô hình cũ, nhánh có dữ liệu mới và điều chỉnh theo đoạn. Khóa cách chọn trước khi đánh giá. Chỉ mở 60 câu sau khi đạt cả hai lần chia phát triển, khóa mô hình và băm dự đoán. Quyết định dựa trên cả 3 phép đo riêng rẽ, đủ 3 lớp, không gộp điểm. F1 cặp ≥80%, macro khía cạnh ≥78%, macro cảm xúc có điều kiện ≥65%, F1 cặp tiêu cực ≥60%, trung lập ≥50%, ngành thấp nhất ≥68%. Dùng 2.000 lượt bootstrap theo dòng. Không thay chuẩn, không dùng lại lô đã chấm để chọn mô hình. Kết luận giới hạn ở pilot AI. Dừng trước P17.
