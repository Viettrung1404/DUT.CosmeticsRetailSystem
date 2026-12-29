# P14–P16 · Quy trình khóa trước khi chấm Gate 4

Tiếp theo [Gate 3 lần 4](../Gate3T/REPORT.md). Chỉ dùng [snapshot Lazada đã kiểm kê](../data-audit/README.md) trên máy. Tách riêng 334 câu dự trữ cho P17, chỉ đối soát mã băm. Không thay checkpoint hay đưa vào bán hàng. Không bổ sung thời gian cho pilot P06.

## P14 · Dữ liệu

Khóa trước một lô P16 từ eligible.json. Lấy ngẫu nhiên 5 dòng sản phẩm mỗi ngành chưa có trong 359 câu, 2 câu mỗi dòng, seed 401, trộn kín thứ tự. Không chọn theo điểm hoặc nội dung. Mỗi dòng phải có ít nhất 2 câu. Không dùng bất kỳ câu nào của 15 dòng này khi học hoặc thiết kế nhãn yếu. Lô này đã qua quy trình sàng lọc nguồn ở Gate 3R, khác với kiểm tra cuối P17. Dành một lượt riêng tối đa 15 phút nếu chủ dự án tự gán nhãn mù. Giữ cả câu rỗng, bỏ qua hoặc khó phải báo riêng. Chỉ chấm khi kết thúc lượt và đã cố định dự đoán. Không lấy nhãn máy làm đáp án.

Từ phần còn lại, tìm đoạn mô tả trung lập, màu son, phản hồi trái chiều và phàn nàn về da bằng mẫu ngôn ngữ có kiểm tra phủ định. Giới hạn đóng góp theo sản phẩm và loại tín hiệu. Chỉ dùng các đoạn tìm thấy làm nhãn yếu cho nhánh phụ, không suy diễn các từ khác là âm, không trộn với nhãn người. Giữ đối chứng học trên nhãn người thôi. Ghi số lượng, nguồn, băm và kiểm tra chéo với nhãn người trong phần học. Không đưa dòng ngoài phần học vào từ điển hoặc chuẩn hóa.

## P15 · Kiến trúc

Đóng băng PhoBERT. Thử mạng dự đoán trên từ với ngữ cảnh, dùng chung biểu diễn cho 42 cặp, 14 khía cạnh, 3 cực tính và sự hiện diện bằng chứng. So với cùng mạng chỉ học cặp, cùng mạng đa nhiệm bỏ phần nhãn yếu, Stacking Gate 3T và đối chứng từ vựng mạnh. Thêm điểm mạng vào bộ xác nhận từng cặp bằng dự đoán chéo theo nhóm trong train. Không cấp đoạn thật của câu chấm, nhãn gợi ý, sao, ID hay tín hiệu từ P16 cho mô hình. Cấu hình chính là Stacking cộng mạng đa nhiệm có nhãn yếu. Ngưỡng chung 0,38 như Gate 3T. Không chọn lại theo kết quả. Giữ nguyên cách chấm cho mô hình từ vựng có điều kiện đoạn tách biệt.

## P16 · Tái lập và sản phẩm chưa học

Đo hai cách chia sản phẩm 42 và 137 trên 299 câu, 60 câu thêm chỉ ở phía học. Dùng lại đặc trưng đã khóa và các dự đoán cơ sở đã xác minh. Thử seed học 42, 17, 97 cho mạng mới. Tính trung bình điểm mạng của ba seed trước khi xác nhận, báo thêm dao động từng seed. Ghi thời gian, thiết bị, đỉnh bộ nhớ và kiểm tra checkpoint. Huấn luyện lại trên toàn bộ 359 câu ở phía học để dự đoán lô P16, giữ 60 câu như phần bổ sung của các mô hình cơ sở. Không mở nhãn mới để chọn cấu hình.

## Gate 4

Đích F1 cặp ≥ 80% ổn định, giữ các mức sàn chất lượng đã dùng ở Gate 3 cho macro khía cạnh 78%, macro cảm xúc khi biết khía cạnh 65%, tiêu cực 60%, trung lập 50% và ngành thấp nhất 68%. Diễn giải ổn định là đạt ở cả hai cách chia và không rớt các mốc khi kiểm tra trên lô P16 có đủ bằng chứng. Lô mù nhỏ chỉ là kiểm tra ban đầu, không tự xác nhận độ tin cậy toàn thị trường. Thiếu lượt hoặc thiếu lớp thì ghi chưa đủ bằng chứng. Báo khoảng bootstrap theo sản phẩm và chênh lệch với Stacking, đối chứng từ vựng, đối chứng tắt nhiệm vụ phụ và tắt nhãn yếu. Không dùng phương án phụ để thay phương án chính sau khi chấm. NO_GO khi có đủ bằng chứng cho thấy không khả thi, còn lại INCONCLUSIVE nếu chưa qua. Dừng ở Gate 4.
