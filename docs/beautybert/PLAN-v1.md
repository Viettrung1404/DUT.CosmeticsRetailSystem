# BeautyBERT · Cam kết pilot ban đầu
Nguồn là yêu cầu thực hiện của chủ dự án. Bản gốc tiêu chí v1, giữ nguyên sau khi quan sát kết quả. Thay đổi ghi riêng trong DECISIONS.md.

- P00 cô lập Python, duy trì hồ sơ có thể tiếp tục. Không sửa ứng dụng, dữ liệu hay nghiên cứu cũ. Không trả phí, gửi đánh giá ra dịch vụ AI, crawl diện rộng hay huấn luyện bằng nguồn chưa rõ quyền.
- P01 đối chiếu ít nhất 12 công trình. Hỏi liệu dữ liệu đa ngành hàng có tín hiệu học được, Transformer có đáng đầu tư và máy hiện tại có chạy được. Chưa kiểm chứng quan hệ nhân quả về học chung.
- P02 kiểm kê toàn bộ catalog, khảo sát skincare, makeup, haircare, bodycare, fragrance. Ưu tiên chống nắng, son và dầu gội, thay nhóm cuối bằng bodycare rồi fragrance khi cần. Mỗi nhóm cần quyền nghiên cứu, 500 nhận xét hữu ích sau lọc, 10 sản phẩm phân biệt được, có khen và chê, tách được theo dòng sản phẩm.
- P03 thử H1 TF-IDF, H2 inference, H3 frozen, H4 LoRA, H5 layer cuối nếu đủ tài nguyên. Batch 2, dài 128, đo tài nguyên và kiểm tra học 16–32 mẫu đơn giản.
- Gate 1 cần P01, ba nhóm đạt P02, chia tập không rò rỉ, baseline CPU và Transformer khả dụng, chi phí bằng 0. Chỉ sau đó mới mở pilot cho người dùng.
- P04 4–6 khía cạnh chung, 2–3 riêng mỗi nhóm, cảm xúc, bằng chứng, trực tiếp/ngầm, liên quan, khó. P05 công cụ cục bộ, phím tắt, lưu, xuất JSONL, ẩn gợi ý.
- P06 tối đa 6 phiên 15 phút, đo sau 30 mẫu hoặc hết phiên đầu. Mục tiêu 180–300, kiểm tra lại 10–15% mù, cùng một người. Gate 2 cần trung vị mẫu ngắn ≤20s, chưa quyết định ≤15%, F1 khía cạnh ≥0,80, nhất quán cực tính ≥80%, ≥150 mẫu hợp lệ và đủ 3 nhóm.
- P07 so sánh B0 tần suất, B1 luật, B2 TF-IDF logistic, B3 frozen, B4 LoRA nếu được. Ba fold theo nhóm sản phẩm khi đủ phủ, cùng đầu vào văn bản, bỏ số sao. Đo macro-F1 khía cạnh, macro-F1 cảm xúc trên khía cạnh thật, micro-F1 cặp và chi phí từng ngành.
- P08 đường học 25/50/75/100% trên cùng validation, phân tích lỗi, thời gian gán nhãn và train 1k/3k/5k. Pilot chỉ dùng phát triển, test chính thức độc lập.
- P09 tín hiệu học cần micro-F1 cặp ≥0,55, vượt B0 ≥0,10 và tốt hơn B0 ở ≥2/3 nhóm. So với B1, B2, bootstrap theo sản phẩm khi đủ nhóm. Tách quyết định về dữ liệu, Transformer và máy. Thiếu bằng chứng là INCONCLUSIVE. Dừng sau P09.
