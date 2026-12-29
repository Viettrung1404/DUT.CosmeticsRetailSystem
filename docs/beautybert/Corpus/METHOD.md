# BeautyBERT v1 · Dữ liệu và phương pháp

## Nguồn nhãn

Mọi thí nghiệm chạy trên máy nghiên cứu. Hai nguồn Lazada và Tiki, cách tách dòng và giới hạn sử dụng được mô tả trong [hồ sơ nguồn](README.md). Giữ nguyên [pilot](../Gate5/REPORT.md). Tách pipeline [beauty](../../../beautybert-research/beauty) khỏi mọi chỉ số mẫu cố định của pilot. Không dùng sao đánh giá, mã sản phẩm hoặc tên sàn làm đầu vào dự đoán.

| Lô dev | Số đọc | Giữ trong lô | Lũy kế | Còn trong hàng đợi sau thay thế |
|---|---:|---:|---:|---:|
| 1 | 100 | 95 | 95 | 403 |
| 2 | 100 | 94 | 189 | 307 |
| 3 | 100 | 96 | 285 | 211 |
| 4 | 100 | 95 | 380 | 116 |
| 5 | 116 | 112 | 492 | 2 |
| 6 | 2 | 2 | 494 | 0 |

Dev có 200 câu da mặt, 166 cơ thể, 100 hương thơm, 16 tóc và 12 son. Đã đọc hết 18 ứng viên son, loại 6. Không lấy câu từ tập khác để bù. Cả 24 câu dev bị loại và 123 câu train bị loại đều còn trong nhật ký gốc. 10 câu loại ở phần mở rộng được ghi riêng. STATE không tính phần mở rộng.

- [Chuẩn hóa](../../../beautybert-research/beauty/data.py) đối chiếu tập nhãn hợp lệ của từng ngành. Tóc và son có 482 câu cũ không đổi phạm vi. AI đọc 278 câu da mặt để tìm làm sạch, kiềm dầu, chống nắng và lớp hoàn thiện. Lưu riêng 59 đoạn mới, không thay thế nhãn gốc.
- Trộn ngẫu nhiên theo seed 137, lấy mẫu riêng 350 train và 49 dev, chỉ hiện ID, ngành, các vế khi đọc. Hai lượt khớp toàn bộ cặp ở 320 và 49 câu tương ứng. Có 38 câu khác cặp hoặc loại nhận xét. [Đối chiếu](../../../beautybert-research/beauty/freeze.py) chọn lượt hai cho 8 câu AI, giữ nguyên toàn bộ phần người dùng từng duyệt. Cùng AI đọc lại trong phiên, có thể nhớ câu trước đó, nhất là dev. Số liệu trong mục audit của [metrics.json](metrics.json) chỉ phản ánh độ lặp lại. Bản gốc có 338 câu từng qua người duyệt. Cả dev và phần mở rộng đều là nhãn AI.
- Quy ước phân biệt cảm giác tiếp xúc với ngứa rát, tình trạng có sẵn với phản ứng khi dùng. Mô tả thời lượng không tự động là khen. Nhận xét trái chiều cùng khía cạnh có thể giữ hai cực. Không gán trung lập khi người viết chưa biết kết quả. Những vế giống quảng cáo vẫn có thể lọt qua khi được viết như lời đánh giá.
- Chọn tối đa 200 ứng viên mỗi đợt với hai LR có đầu vào từ hoặc ký tự. Điểm gồm bất đồng tuyệt đối, độ bất định 4p(1−p), trọng số theo mục tiêu, cụm gợi ý và ưu tiên Tiki. Đợt ba dùng thêm lỗi ngoài fold của stacking theo cảm xúc trên train gốc, seed chia 42. Giới hạn 8 câu mỗi dòng trong một đợt và tránh trùng vế dài trong đợt. Xếp lại theo ID rồi gán khi ẩn dự đoán. Không đưa đề xuất từng phần vào nhãn học.

| Phiên bản | Đọc thêm | Giữ thêm | Tiki thêm | Số câu | Khen | Chê | Trung lập |
|---|---:|---:|---:|---:|---:|---:|---:|
| Cơ sở | 0 | 0 | 0 | 3.498 | 4.580 | 569 | 543 |
| Đợt 1 | 200 | 196 | 175 | 3.694 | 4.763 | 720 | 595 |
| Đợt 2 | 200 | 195 | 121 | 3.889 | 5.063 | 750 | 739 |
| Đợt 3 | 200 | 199 | 138 | 4.088 | 5.393 | 797 | 764 |

## Mô hình

Văn bản được chuẩn hóa NFC. PyVi tách từ, các BPE cùng từ dùng chung đoạn [đầu, cuối) theo chỉ số ký tự Python. Khi không căn được PyVi thì dùng từ phân cách bởi khoảng trắng. Với trên 254 BPE, giữ 127 đầu và 127 cuối. Dùng checkpoint cục bộ trong data/phobert, lấy trung bình lớp 6 và 9 trên từng BPE. Mô hình chỉ nhận văn bản và nhóm. Mặt nạ ngành loại các đầu ra không hợp lệ khi tính loss và suy luận.

1. TF-IDF từ 1–2 và ký tự 3–5 kết hợp LR độc lập cho từng cặp. PhoBERT đóng băng dùng trung bình token và đầu ra tuyến tính. Nhánh trực tiếp lấy điểm token cực đại cho mỗi cặp. Nhánh attention phối hợp điểm cực đại với trung bình có trọng số chú ý riêng theo khía cạnh theo tỷ lệ 60/40.
2. Mạng đa nhiệm chiếu 768 xuống 160 chiều, thêm embedding nhóm. Dùng 19 điểm phát hiện, logits riêng 57 cặp và 3 logits cảm xúc dùng chung tại mỗi token. Sigmoid độc lập cho phép hai cảm xúc cùng tồn tại. Điểm cặp cuối nhân với xác suất khía cạnh lũy thừa 0,35 và xác suất loại sản phẩm lũy thừa 0,2. Đầu loại nhận xét có ba lớp sản phẩm, dịch vụ và thiếu thông tin.
3. Loss tổng bằng loss cặp + 0,45 loss khía cạnh + 0,07 cross-entropy loại + 0,55 loss token + 0,055 loss chú ý. Nhãn token là giao khác rỗng với đoạn bằng chứng đúng cặp. Loss chú ý là âm log tổng khối lượng chú ý rơi vào đoạn đúng khía cạnh. Tắt từng thành phần theo cấu hình. BCE tăng trọng số nhãn có mặt 7 lần ở cặp, 3 ở khía cạnh và 25 ở token. Focal dùng gamma 2. ASL dùng gamma dương 1, âm 3 và giảm điểm âm 0,05 trước khi tính loss.
4. LoRA chỉ gắn vào query và value lớp 9, dùng đầu vào lớp 8 đã lưu. Thử rank 8, 16 và hai tốc độ học adapter 0,0001 và 0,0002. Batch 4 tích lũy 4, batch 32 cho nhánh đóng băng. AdamW cho đầu dự đoán ở 0,002, tối đa 8 epoch, dừng sau hai epoch không cải thiện. Lượt sàng lọc dùng một fold train để chọn epoch và thử ngưỡng nên điểm có thể lạc quan. Không diễn giải khác biệt nhỏ là có ý nghĩa thống kê.
5. Stacking học LR theo cảm xúc từ dự đoán ngoài fold, điểm cực đại, cực cạnh tranh và tích điểm. Nhánh phrase bổ sung cụm 1–4 từ nằm trong bằng chứng ít nhất hai lần. Điểm cụm bằng số câu có cụm trong bằng chứng đúng cặp chia số câu chứa cụm cộng 2. Lấy cực đại trong câu. Học lại từ điển trên từng phần học. Nhánh rules áp dụng hàm language kế thừa trên ba ngành cũ. Full Language là bản thích nghi dùng adjust, levels và language trên điểm trung bình nhánh token và stacking, giữ ngưỡng gốc 0,38/0,33/0,25. Các nhánh corrected và large của pilot phụ thuộc ma trận cố định nên chưa tái huấn luyện nguyên bản. Bảng so sánh chỉ chiếu về 42 cặp cũ trên ba ngành.
6. Dò từ 0,04 đến 0,94, bước 0,02 cho ngưỡng chung hoặc từng cảm xúc. Ngưỡng cặp có từ 40 mẫu dương được trộn đều với ngưỡng cảm xúc, các cặp khác dùng ngưỡng cảm xúc. Chỉ dùng train cho stacking và ngưỡng. Đoạn trả về khi suy luận bắt đầu từ đỉnh điểm token của cặp rồi mở rộng qua token liền kề đạt 40% đỉnh. Đây là giải thích gần đúng, có thể thiếu phủ định hoặc trỏ sai khi quy tắc đổi kết quả.

## Thiết kế thực nghiệm

Ba fold StratifiedGroupKFold theo dòng, phân tầng nhóm × sàn, hai seed chia 42 và 137. Chấm từng câu gốc đúng một lần mỗi cách chia. Ba fold con tạo điểm ngoài fold cho stacking. Trong từng phần học tách thêm một phần theo dòng trong bảy phần để chọn epoch. Nước hoa Tiki chỉ có 5 câu train gốc, một số phần nhỏ thiếu tầng này. Tránh chồng dòng quan trọng hơn cân bằng tuyệt đối. Loại câu bổ sung nếu cùng dòng với phần đang chấm, kể cả phần dừng sớm. Việc chọn ứng viên bổ sung dùng thông tin tổng hợp trên toàn train nên so sánh giữa các đợt có tính khám phá.

Với tập cặp thật Y và dự đoán P, Micro-F1 bằng 2TP/(2TP+FP+FN) trên toàn bộ câu và cặp. Macro khía cạnh lấy trung bình F1 của 19 khía cạnh sau phép OR qua cảm xúc. Macro cảm xúc lấy trung bình F1 của ba cực trên mọi vị trí câu × khía cạnh, bao gồm lỗi bỏ sót và gán thừa. Mẫu số bằng 0 được ghi 0. Câu nhiều cảm xúc có ít nhất hai cực bất kỳ. Câu trái chiều có khen và chê cùng khía cạnh. Câu không trùng vế trên dev không có vế từ 4 từ trùng kho huấn luyện của mô hình sau chuẩn hóa hoa thường và khoảng trắng. Trong phân tích nội bộ, dùng vế không lặp trong toàn train gốc.

Chọn ba cấu hình theo trung bình Micro-F1 của hai lần chia. Với mỗi cấu hình, học lại trên toàn phiên bản train tương ứng theo số epoch trung vị từ sáu mô hình ngoài fold, làm tròn xuống. Dùng trung bình ba seed huấn luyện 42, 137 và 2026 trước stacking. Ngưỡng và LR cuối dùng điểm ngoài fold train gốc của hai cách chia. Trên dev, xét các mô hình kém điểm cao nhất dưới 0,5 điểm phần trăm, ưu tiên trung bình F1 chê và trung lập rồi kích thước gói nhỏ. Khoảng tin cậy percentile 95% lấy 2.000 lượt lấy mẫu lại dòng sản phẩm, seed 137. Không bao gồm biến thiên do huấn luyện lại hoặc chọn cấu hình. Điểm dev có thiên lệch do dùng để chọn phiên bản.
