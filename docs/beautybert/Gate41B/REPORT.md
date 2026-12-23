# BeautyBERT · Kiểm chứng lại Gate 4.1

**GO cho pilot Lazada trên ba ngành. Kiểm tra liên sàn vẫn INCONCLUSIVE.** Ứng viên khóa trước khi gán nhãn đạt 80,52% F1 cặp trên 85 đánh giá Lazada hợp lệ. Trên 60 đánh giá Tiki, ứng viên đã khóa ở đợt trước đạt 75,44%. Hai lần kiểm tra dùng hai phiên bản khác nhau. Giữ cả hai kết quả, chưa mở P17.

[Quyết định Lazada](return_gate.json) · [Quyết định Tiki](gate.json) · [Độ nhạy](sensitivity.json) · [Lộ trình và cách tái lập](ROADMAP.md)

## Tiêu chí gốc và kết quả

Ứng viên **full_language** dùng PhoBERT đóng băng, điểm ngữ cảnh và đoạn bằng chứng, bộ xác nhận từng cặp và quy tắc ngôn ngữ. Mỗi cách chia phát triển dùng lại cùng 299 đánh giá do chủ dự án duyệt, 60 dòng sản phẩm, 520 cặp tham chiếu. Hai lần chia sử dụng seed 42 và 137, mỗi lần ba phần ngoài và ba phần con theo dòng sản phẩm. Có thêm 60 đánh giá do người duyệt chỉ dùng phía học. Không có nhãn mới do con người kiểm chứng trong đợt này.

| Chỉ số (%) | Ngưỡng | [Phát triển 42](return_dev.json) | [Phát triển 137](return_dev.json) | [Lazada mới](return_holdout.json) |
|---|---:|---:|---:|---:|
| F1 cặp khía cạnh – cảm xúc | 80 | 81,91 | 81,41 | **80,52** |
| Macro-F1 khía cạnh | 78 | 85,42 | 86,18 | 87,63 |
| Macro-F1 cảm xúc khi biết khía cạnh | 65 | 71,69 | 68,44 | 79,01 |
| F1 cặp tiêu cực | 60 | 62,61 | 62,50 | 66,67 |
| F1 cặp trung lập | 50 | 55,38 | 51,52 | 66,67 |
| F1 cặp ngành thấp nhất | 68 | 78,66 | 78,48 | 76,36 |

Toàn bộ 18 phép đối chiếu đạt mốc đã khóa. Ở lần chia 137, trung lập của [bản trước](../Gate41/REPORT.md) là 49,23%. Cải thiện chính là vượt sàn lớp hiếm. F1 cặp trên tập phát triển hầu như giữ nguyên so với 81,85% và 81,43% của bản trước.

## Cách đọc 80,52%

[Chọn 90 câu](return_split.json), mỗi ngành 30 câu thuộc các dòng chưa dùng. Sau khi khóa dự đoán, AI đọc và [gán nhãn](return_tags.json) theo sổ tay, loại 5 câu nhiễu hoặc lạc đề. Cả 5 câu đều không có dự đoán cặp. Trong 85 câu được chấm có 58 câu thuộc bộ khía cạnh, 12 câu dịch vụ và 15 câu không đủ thông tin. Chấp nhận nhận xét khác ngôn ngữ nếu còn diễn giải được. Tác dụng nằm ngoài taxonomy như diệt chấy được giữ là không có cặp khi không có nhận xét nào khác thuộc bộ nhãn.

- 93 cặp đúng, 16 cặp thừa, 29 cặp bỏ sót. Precision đạt 85,32%, recall đạt 76,23%. F1 bằng 186 / 231. Có 52/85 câu khớp trọn vẹn, gồm 23 câu không có cặp.
- Tìm được 82/101 cặp tích cực, 3/5 tiêu cực và 8/16 trung lập. Nếu giữ nguyên các khía cạnh đã tìm được rồi đổi tất cả thành tích cực, F1 cặp giảm còn 71,62%. [Đối soát bằng tập hợp](return_audit.json).
- F1 cặp đạt 82,54% trên 28 câu da mặt, 81,42% trên 28 câu son và 76,36% trên 29 câu tóc. Đáng chú ý có 7 cặp bao bì bị bỏ qua, 6 cặp cảm giác bị bỏ qua và 5 cặp cảm giác thừa.
- Macro khía cạnh tính trên 12 khía cạnh có nhãn tham chiếu. Tính cả khía cạnh chỉ được mô hình dự đoán thì còn 80,89% trên 13 khía cạnh. Macro cảm xúc dùng cực tính điểm cao nhất khi biết khía cạnh thật. Chỉ số cặp đánh giá cả phát hiện và phân loại, cho phép nhiều cảm xúc.

## Tiki và quá trình chọn mô hình

Nguồn bổ sung là [Vietnamese E-commerce Suspicious Reviews Dataset v1](https://www.kaggle.com/datasets/farmingfree/vietnamese-e-commerce-suspicious-reviews-dataset), CC BY-NC-SA 4.0 theo [metadata](https://www.kaggle.com/api/v1/datasets/view/farmingfree/vietnamese-e-commerce-suspicious-reviews-dataset). Ghi công P. M. Tuan và D. N. T. Trinh, *Data Collection and Preprocessing for Suspicious Review Detection on E-Commerce Platforms*, UIT, VNU-HCM, 2024. Dùng văn bản và mã sản phẩm cho quy trình, không dùng số sao, danh tính hoặc nhãn nghi vấn của bên cung cấp để dự đoán. Chưa xác minh tính chân thật từng đánh giá. Nguồn gốc Lazada của trucmtnguyen, phiên bản và giới hạn sử dụng được ghi tại [hồ sơ nguồn](../data-audit/README.md). Chỉ dùng cho nghiên cứu cục bộ phi thương mại.

1. [Lọc Tiki](split.json) còn 2.251 câu của 37 dòng. AI gán [150 câu học](train.json), bỏ 1 câu lạc đề. 149 câu còn lại có 161/51/46 cặp tích cực, tiêu cực và trung lập. Thử nhánh ghép dữ liệu với 270 câu phụ cũ, nhánh chỉ học Tiki và nhánh kết hợp. Giữ nguyên mô hình cũ làm đối chứng.
2. [80 câu bổ sung](verify.json) từ các dòng phía học, gồm da và son, dùng cho phát triển và lựa chọn. Có thể trùng dòng với phần học. AI đã đọc các câu này khi viết quy tắc, nên đây là dữ liệu phát triển. Biến thể guard đạt 81,08% trên 80 câu nhưng chỉ được 49,28% trung lập ở cách chia 137, bị loại theo [giao thức](VERIFY.md). Biến thể polarity đạt 82,15% và 81,42% F1 cặp trên hai cách chia. [Khóa dự đoán](frozen.json) trước khi gán 60 câu.
3. [Tiki, 60 câu từ 12 dòng](holdout.json) có F1 cặp 75,44%, khía cạnh 75,29%, cảm xúc 50,29%, tiêu cực 40%, trung lập 40%, ngành thấp nhất 66,67%. Tìm đúng 3/10 cặp chê và 2/7 cặp trung lập. Kết quả đối chứng precision là 72,57%, từ vựng 66,09%. Cả sáu chỉ số của ứng viên thấp hơn yêu cầu. Giữ nguyên [kết luận](gate.json), không điều chỉnh dự đoán hoặc chấm lại để lựa chọn.
4. Sau khi thấy Tiki chưa đạt, đặt [câu hỏi chuyển ngược](RETURN.md) về nguồn Lazada. Thêm 80 câu phát triển vào huấn luyện cùng 149 câu Tiki. Nhánh phụ lớn có 499 câu gồm 60 câu người duyệt, 210 câu AI Lazada và 229 câu AI Tiki. Không huấn luyện trên bất kỳ lô mù nào. Thử hỗ trợ tiếng Việt không dấu, phủ định và thay đổi có hướng. Chọn full_language bằng hai cách chia phát triển rồi [khóa dự đoán](return_frozen.json) trước khi đọc 90 câu mới. Đây là phép kiểm chứng bổ sung sau một lần thất bại, chưa chứng minh rằng một cấu hình đạt ở cả hai sàn.

**Tổng cộng AI đọc 380 câu trong đợt này**, 374 bản gán dùng được, gồm 229 câu học cuối cùng, 60 câu kiểm tra Tiki và 85 câu kiểm tra Lazada. Không thêm thời gian gán nhãn của chủ dự án. Cùng AI xây dựng quy tắc và gán nhãn mù, có thể thiên lệch ngay cả khi đã ẩn điểm mô hình.

## Đối chứng trên cùng 85 câu Lazada

| Phương pháp | F1 cặp (%) |
|---|---:|
| Từ vựng có kiểm tra đoạn | 78,07 |
| Stacking PhoBERT Gate 3T | 77,19 |
| precision Gate 4.1 cũ | 78,57 |
| joint, thêm 149 câu Tiki | 79,30 |
| full, thêm 229 câu Tiki | 78,76 |
| polarity, biến thể đã chọn cho Tiki | 81,03 |
| **full_language, ứng viên đã khóa cho Lazada** | **80,52** |

Giữ kết quả chính 80,52%. Thêm dữ liệu riêng lẻ không tạo cải thiện đều. Hỗ trợ ngôn ngữ giúp full tăng 1,76 điểm trên lô này. Chưa xác định được lợi ích riêng của PhoBERT hay của 80 câu bổ sung. Điểm 81,03% của polarity là kết quả phụ, biến thể này vẫn chưa đạt trên Tiki.

## Độ chắc chắn và quyết định đầu tư

Bootstrap theo dòng sản phẩm, 2.000 lượt seed 42, cho khoảng 95% của F1 cặp là 78,89–84,80% và 78,61–84,06% trên phát triển. Lazada mới đạt 76,51–84,82% và Tiki đạt 64,64–83,50%. Chênh lệch trên Lazada so với precision là +1,95 điểm, khoảng −0,38 đến +4,59 điểm. So với từ vựng là +2,45 điểm, khoảng −0,84 đến +5,24 điểm. Chỉ có 13 và 12 dòng, các khoảng chỉ có tính mô tả.

[Đối chiếu độc lập cả sáu công thức](sensitivity.json) cho cùng kết quả. Bỏ lần lượt từng dòng Lazada thì 11/13 lượt còn đủ 80% F1 cặp, 9/13 lượt còn đủ cả sáu mốc. Chỉ bốn dòng có nhãn chê. Điểm tiêu cực có thể giảm xuống 57,14%. Phân nhóm theo tên và mã listing không thể loại trừ hoàn toàn trùng công thức giữa các sàn. Mẫu tóc có cả sản phẩm gội chuyên biệt và bồ kết túi lọc. Không suy rộng sang các ngành mỹ phẩm khác.

**Khuyến nghị** giữ full_language làm ứng viên cho pilot Lazada và giữ polarity làm đối chứng. Nếu tiếp tục, ưu tiên kiểm chứng độc lập trên phản hồi tiêu cực và trung lập của nhiều dòng hơn, đặc biệt về cảm giác khi sử dụng và bao bì. Không dò ngưỡng theo hai lô mù. Chưa mở P17, chưa tích hợp bán hàng, chưa tạo gói mô hình triển khai. Không có cơ sở kết luận mô hình thắng trên toàn thị trường.
