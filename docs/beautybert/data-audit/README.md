# P02 · Nguồn và giới hạn sử dụng
## Danh mục nội bộ
[Truy vấn Prisma chỉ đọc](catalog.json) chỉ đếm sản phẩm, danh mục và thương hiệu. Tổng 350 đang hoạt động, 102 thương hiệu, 29 danh mục kể cả cấp cha. Chăm sóc da 131, trang điểm 140, tóc 29, cơ thể 24 và phụ kiện 26. Có 14 chống nắng, 31 son kem/thỏi, 14 dầu gội. Không thấy danh mục nước hoa độc lập. Không đọc bảng review hay dữ liệu seed.

## Nguồn
- [Lazada, trucmtnguyen, 2024](https://huggingface.co/datasets/trucmtnguyen/multimodal-product-reviews-lazada), revision d8434afae9bce0592df10ae245e9850ac5182d59, health_beauty.json. ID sản phẩm, mô tả, review_id và comment. Không có sao từng nhận xét. Chỉ nghiên cứu cục bộ phi thương mại. Theo [CC BY-NC-ND 4.0 §2, §4](https://creativecommons.org/licenses/by-nc-nd/4.0/legalcode.en), giữ dữ liệu, phần đã chuẩn hóa, nhãn, mô hình thử nghiệm và bản xuất riêng trên máy. Không phát hành bản chuyển thể hay đưa vào bán hàng. Ghi công tác giả, giữ liên kết và phiên bản khi sử dụng. Nếu mục đích hoặc quyền thay đổi, dừng để đánh giá lại.
- [PACLIC son môi](https://github.com/linh222/Aspect-based-Sentiment-Analysis-for-Vietnamese-Reviews-about-Beauty-Product-on-E-commerce-Websites), revision 2b71dc5, full_data.csv có text và 8 cột cực tính, thiếu mã sản phẩm. [Thống kê](lip.json). Chưa xác minh quyền train.
- [DucAnh204](https://huggingface.co/datasets/DucAnh204/vietnamese-skincare-reviews), revision 70d0467, reviews_final_cleaned.csv có ID, comment và sao, chưa xác minh quyền train. [Thống kê](skin.json). Hai nguồn này chỉ dùng kiểm kê.
- [Hasaki by categories v1](https://www.kaggle.com/datasets/nielclinton/hasaki-by-categories), MIT trên metadata. Quét products.csv không thấy trường comment_data dài hơn 20 ký tự. Tệp [Q&A riêng](https://www.kaggle.com/datasets/nielclinton/hasaki-qa-and-comments) ghi Unknown. Không đưa vào pilot.
- [Shopee v1](https://www.kaggle.com/datasets/dduongdev/shopee-vietnamese-product-reviews-sentiment), Apache 2.0 trên metadata. 9.599 dòng gốc có 9.599 ID khác nhau và thiếu khóa liên kết sản phẩm. Loại.

## Kết quả sàng lọc
| Tệp hoặc ngành | Dòng | Trùng / gần trùng | Nghiêng dịch vụ | Ứng viên | ID | Dấu hiệu khen / chê |
|---|---:|---:|---:|---:|---:|---:|
| Son PACLIC | 16.227 | 308 / 22 | 1.792 | 13.801 | thiếu | 9.267 / 464 |
| Skincare Shopee | 834.251 | 12.627 / 955 | 127.660 | 684.565 | 426 | 379.445 / 18.981 |
| Lazada skincare | 1.600 | 28 / 2 | 275 | 1.215 | 80 | 516 / 8 |
| Lazada son | 1.020 | 30 / 0 | 92 | 816 | 51 | 521 / 17 |
| Lazada dầu gội | 1.900 | 46 / 2 | 236 | 1.530 | 95 | 668 / 14 |
| Lazada body | 920 | 16 / 0 | 86 | 732 | 46 | 327 / 11 |
| Lazada nước hoa | 1.880 | 61 / 2 | 139 | 1.440 | 94 | 629 / 10 |

[Phân bố, độ dài, dấu tiếng Việt, teencode, emoji và từ khóa](lazada.json). Tỷ lệ tính trên tổng dòng của nhóm. Chỉ báo có thể sai do phủ định, text mẫu của sàn và từ đa nghĩa. Không suy ra phân bố cảm xúc. Kiểm tra ngữ cảnh trực tiếp thấy phản hồi tích cực và các lời chê khô tóc, son trôi và mùi kem nồng. Không lưu trích dẫn khách hàng trong Git.

Phân nhóm theo tên và chỉ mục của snapshot cố định. Lọc trống, chuẩn hóa NFC, trùng sau bỏ dấu câu, gần trùng bằng tiền tố 20 ký tự và tỷ lệ khớp ≥0,93 với tối đa 50 ứng viên cùng tiền tố trên Lazada, 4 trên hai kho khảo sát. Loại câu ngắn, dấu hiệu liên hệ và dịch vụ không kèm từ khóa sản phẩm. Bộ lọc có thể bỏ sót, cần bỏ qua nhận xét chứa dữ liệu cá nhân. Không lấy ảnh, tên người viết hay lịch sử mua.

## Chọn mẫu
Sau khi khử trùng liên ngành còn 1.213 skincare, 815 son và 1.530 dầu gội. Riêng tiêu đề chứa chống nắng chỉ có 200 dòng ở lần dò 85 ký tự đầu. Mở rộng sang chăm sóc da mặt gồm serum và kem dưỡng để đủ tín hiệu. Chọn 20 listing có tiêu đề khác dòng mỗi ngành, mỗi listing 5 mẫu, 22–280 ký tự, lọc tương đồng toàn bộ danh sách ở 0,90. Dùng cùng khóa family cho mọi nhận xét cùng listing. Kiểm tra thận trọng theo tiêu đề, không xác minh công thức. Ưu tiên câu có tương phản, dùng để phát triển, không ước lượng tỷ lệ thị trường. [Dấu vân tay lô](selection.json).

