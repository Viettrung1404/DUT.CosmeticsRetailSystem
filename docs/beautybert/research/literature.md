# P01 · Đánh giá theo khía cạnh trong mỹ phẩm Việt
Đọc có mục tiêu theo bài toán, tập dữ liệu, kiến trúc và cách đo. Cột cuối là giới hạn khi chuyển kết quả sang GlowUp. Không so điểm giữa những tập khác nhau.

| Công trình gốc | Bài toán và dữ liệu | Phương pháp và đánh giá | Giới hạn và ứng dụng |
|---|---|---|---|
| [Tran và cộng sự, PACLIC 2022](https://aclanthology.org/2022.paclic-1.84/) | ABSA son Shopee tiếng Việt, tám khía cạnh | BiLSTM, BiGRU, CNN, học đơn và đa nhiệm, F1 phát hiện và cảm xúc | CSV có 16.227 dòng nhưng thiếu ID sản phẩm và span. Kế thừa định nghĩa giá, mùi và độ bám. |
| [Nguyen & Do, PACLIC 2025](https://aclanthology.org/2025.paclic-1.76.pdf) | Theo dõi thảo luận mỹ phẩm, module ABSA dùng lại tập son | PhoBERT v2 nối bốn tầng cuối, đầu ra từng khía cạnh, F1 có trọng số | Nhãn cố định dễ che nhóm hiếm. Dùng macro-F1 và đánh giá từng ngành. |
| [PhoBERT, 2020](https://aclanthology.org/2020.findings-emnlp.92/) | Văn bản tiếng Việt, POS, phân tích phụ thuộc, NER, NLI | Tiền huấn luyện theo RoBERTa, so các chỉ số từng tác vụ với encoder đa ngữ | Kết quả không riêng cho review. Kiểm tra tách từ, lưu tokenizer và phiên bản checkpoint. |
| [SemEval 2014 Task 4](https://aclanthology.org/S14-2004/) | Laptop và nhà hàng, từ chỉ đối tượng, loại khía cạnh, cảm xúc | Shared task, F1 cho phát hiện và accuracy cho cực tính | Nhãn danh mục và cụm từ có vai trò khác nhau. Đo phát hiện tách khỏi dự đoán cảm xúc với nhãn thật. |
| [Wang và cộng sự, 2016](https://aclanthology.org/D16-1058/) | Cảm xúc theo khía cạnh nhà hàng SemEval 2014 | AT-LSTM và ATAE-LSTM dùng embedding khía cạnh, so accuracy | Đã biết khía cạnh. Sau pilot có thể đối chứng cơ chế chú ý, vẫn cần người gán span. |
| [Sun và cộng sự, 2019](https://aclanthology.org/N19-1035/) | SentiHood, SemEval 2014 | Tạo câu phụ theo khía cạnh, fine-tune BERT phân loại cặp, F1/accuracy theo tác vụ | Số lượt tính tăng theo số khía cạnh. Gợi ý thử điều kiện hóa trước khi tăng độ phức tạp. |
| [Opinion Triplet Extraction, 2020](https://aclanthology.org/2020.findings-emnlp.72/) | Triplet đích, ý kiến và cảm xúc trên REST14/15/16, LAP14 | Học chung trích xuất và quan hệ, đo F1 bộ ba | Đích hiện rõ khác nhãn danh mục ngầm. Pilot chỉ đánh giá cặp, giữ bằng chứng riêng. |
| [Aspect-Specific Opinion Spans, 2020](https://aclanthology.org/2020.emnlp-main.288/) | Phân cực theo đích trên bốn tập SemEval | Attention có cấu trúc kết hợp nhiều CRF, so accuracy và macro-F1 | Điểm cảm xúc không đảm bảo span đúng. Lưu offset để kiểm tra độc lập. |
| [Generative Cross-Domain Data Augmentation, 2022](https://aclanthology.org/2022.naacl-main.312/) | Đồng trích xuất đích và ý kiến qua miền nhà hàng, laptop, thiết bị | Sinh dữ liệu đích có nhãn từ nguồn, so F1 các cặp miền | Thay miền dễ làm sai ý nghĩa. Để dữ liệu sinh ngoài tập đo của GlowUp. |
| [Task Conflict, 2022](https://aclanthology.org/2022.findings-emnlp.206/) | Học nhiều tác vụ GLUE và DecaNLP | So mô hình text-to-text và chia sẻ encoder qua điểm từng tác vụ và xung đột gradient | Khác ngành hàng chưa chắc là khác tác vụ. Cần đối chứng học riêng mới kết luận negative transfer. |
| [LoRA, 2021](https://arxiv.org/abs/2106.09685) | Thích nghi RoBERTa, DeBERTa và GPT trên NLU và sinh văn bản | Đóng băng trọng số, cập nhật hạng thấp, so điểm tác vụ và tham số huấn luyện | Số tham số giảm không tỷ lệ với VRAM. Đo riêng H3–H5. |
| [Active Learning for Imbalanced Sentiment Classification, 2012](https://aclanthology.org/D12-1013.pdf) | Phân cực nhị phân mất cân bằng ở bốn miền gồm sách và DVD | Hai bộ phân loại theo không gian con cùng chọn mẫu, so chất lượng theo ngân sách nhãn | Mẫu khó làm lệch phân bố. Pilot cân bằng ngành, về sau so chọn chủ động với ngẫu nhiên cùng số phút. |

## Điều cần giải thích khi bảo vệ
- Một review có nhiều cặp. Một sao chung không diễn tả việc khen mùi và chê độ bám. Vắng mặt khác trung lập.
- Dùng B0 để phát hiện mô hình chỉ đoán theo tần suất, B1 để kiểm tra từ khóa, B2 để kiểm tra n-gram, B3 để tách lợi ích biểu diễn, B4 để đo phần tăng khi thích nghi.
- Micro-F1 gộp số dự đoán đúng, thừa, thiếu. Macro-F1 cho mỗi lớp trọng số như nhau. Báo cáo cả support, độ bất định và lỗi theo ngành.
- Chia theo dòng sản phẩm để hạn chế ghi nhớ. Bằng chứng là đoạn do người đánh dấu. Trọng số attention chưa xác nhận nguyên nhân dự đoán.
- Kế thừa encoder, thuật toán và nguồn. Phần tự làm gồm kiểm kê, lọc trùng, taxonomy, công cụ, thiết kế kiểm chứng và phân tích. Lợi ích của category conditioning, bằng chứng và học chung còn là giả thuyết cho giai đoạn sau. Chưa tuyên bố tính mới.
