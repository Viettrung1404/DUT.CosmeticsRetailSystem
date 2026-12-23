# Thử nghiệm bổ sung sau khi xem kết quả P10

Mix chỉ nhận ra 11/60 cặp tiêu cực và 5/40 cặp trung lập. Macro-F1 cảm xúc có điều kiện giảm. Đây là thử nghiệm thăm dò sau khi xem lỗi, dùng lại đúng ba fold và không đổi báo cáo gốc.

Cố định biểu diễn tầng 6 + từ vựng của Mix. So sánh hai cách học trên các từ có bằng chứng. Cách đầu học trực tiếp 42 cặp. Cách sau học 14 khía cạnh và một bộ phân loại 3 cảm xúc dùng chung cho mọi khía cạnh. Dùng logistic cân bằng, đặc trưng từ ngữ cảnh tầng 6 hoặc tầng 9, có và không thêm điểm của nhánh cặp. Điểm cặp tách được tính bằng tích điểm khía cạnh và xác suất cảm xúc ở cùng từ trước khi lấy max. Chọn biến thể và ngưỡng bên trong tập huấn luyện. Cố gắng giữ micro-F1 cặp trong 0,02 của kết quả tốt nhất bên trong, rồi ưu tiên macro-F1 cảm xúc khi biết khía cạnh. Báo riêng điểm đầu cuối để không nhầm với độ chính xác khi đã biết khía cạnh. Không đổi tiêu chí P09, không dùng điểm ngoài để chọn ngưỡng.
