# BeautyBERT v1 · Kết quả và giới hạn

**Đã khóa v3-phrase_global. Micro-F1 cặp trên dev đạt 85,98%, còn cách mốc 90% 4,02 điểm phần trăm.** Khoảng tin cậy bootstrap 95% theo 33 dòng sản phẩm là 84,14–87,76%. Chưa đánh giá 1.463 câu test. Không tiếp tục chọn mô hình sau kết quả này.

[Bảng thực nghiệm và đường học](BENCHMARK.md) · [Dữ liệu, kiến trúc và công thức](METHOD.md) · [Số liệu tổng hợp](metrics.json) · [Cách chạy và vị trí tệp](HANDOFF.md)

## Câu hỏi nghiên cứu

Khi đánh giá trên các dòng sản phẩm chưa dùng để học, liệu kết hợp PhoBERT, đoạn bằng chứng và tín hiệu từ vựng có giúp phát hiện đúng cả khía cạnh lẫn thái độ của khách hàng? Thực nghiệm bao phủ năm nhóm và 57 cặp hợp lệ trước khi áp mặt nạ riêng theo nhóm. Kết quả pilot trên ba nhóm và 42 cặp thuộc phạm vi khác, không dùng để suy ra mức tăng trực tiếp.

## Kết quả đã khóa

| Chỉ số | Mục tiêu | Dev | Thiếu so với mốc dưới |
|---|---:|---:|---:|
| Micro-F1 cặp | 90–95% | 85,98% | 4,02 điểm |
| Macro-F1 phát hiện khía cạnh | 92% | 67,34% | 24,66 điểm |
| Macro-F1 cảm xúc | 85% | 72,67% | 12,33 điểm |
| F1 tiêu cực | 80% | 70,37% | 9,63 điểm |
| F1 trung lập | 75% | 57,78% | 17,22 điểm |

Trên 494 câu dev có 655 cặp nhãn. Hệ thống dự đoán đúng 552, thừa 77 và bỏ sót 103. Precision bằng 552/629, recall bằng 552/655. Khen đạt F1 89,87% và chiếm 538/655 cặp. Tỷ lệ này giải thích vì sao cần theo dõi riêng lời chê và trung lập. Ví dụ giả định chỉ dự đoán đúng mọi lời khen và bỏ cả hai nhóm còn lại sẽ đạt 2×538/(538+655) = 90,19% Micro-F1 trên dev, nhưng F1 lời chê và trung lập đều bằng 0.

| Ứng viên | Kho học | CV trung bình | Dev | Chê trên dev | Trung lập trên dev |
|---|---:|---:|---:|---:|---:|
| v2-phrase_rules | 3.889 | 81,42% | 81,00% | 66,67% | 45,10% |
| v3-phrase_global | 4.088 | 81,39% | 85,98% | 70,37% | 57,78% |
| v1-phrase_global | 3.694 | 81,23% | 84,85% | 68,97% | 60,00% |

Chênh lệch dev giữa hai cấu hình cao nhất là 1,13 điểm, lớn hơn vùng ưu tiên 0,5 điểm. Theo tiêu chí đã định, v3 thắng dù v1 nhận diện trung lập tốt hơn. Điểm dev dùng chọn cấu hình nên chưa thể coi là ước lượng cuối trên dữ liệu mới.

## Thành phần nào giúp ích

- **Từ mô hình cơ sở đến mô hình kết hợp.** Trên cùng 3.498 câu và hai lần chia, TF-IDF + LR đạt 72,42%, PhoBERT đóng băng lấy trung bình token đạt 61,63%, attention theo khía cạnh đạt 76,63%. Mạng đa nhiệm ASL đạt 77,57%. Kết hợp ASL và LR với ngưỡng chung đạt 80,13%. Bổ sung cụm bằng chứng đưa kết quả lên 80,50%. Trên phạm vi tương thích, bản thích nghi Full Language đạt 77,82%, stacking ngưỡng chung đạt 78,82%. Xem giới hạn tái lập của Full Language trong [phương pháp](METHOD.md).
- **Dữ liệu.** Giữ nguyên cấu hình phrase_global và các fold gốc, Micro-F1 lần lượt đạt 80,50%, 81,23%, 81,20%, 81,39%. Thêm 590 câu giúp tăng 0,89 điểm. Riêng trung lập tăng 45,57% lên 51,35%. Câu Tiki tăng từ 733 lên 1.167. Không thấy mức tăng đều qua mọi đợt. Tỷ lệ câu về da mặt tăng từ 700/3.498 lên 1.111/4.088.
- **Chi phí kiến trúc.** Trong sàng lọc một fold, đa nhiệm chưa dùng đoạn đạt 79,22%, giám sát token đạt 80,39%, thêm căn chỉnh attention đạt 80,32%. Cùng kiến trúc căn chỉnh, focal đạt 80,27%, ASL đạt 80,83%. LoRA tốt nhất đạt 80,67% với rank 8 và tốc độ 0,0002. LoRA chỉ thử trên lớp 9 với BCE. Chưa xác định lợi ích của LoRA toàn bộ các lớp hay khi kết hợp ASL. Từng phép thử mất 48,7–74,4 giây, so với 5,6 giây cho BCE căn chỉnh trên đặc trưng lưu sẵn. Có tiến trình dùng chung GPU nên đây là thời gian quan sát.
- **Mô hình khóa.** Dùng đặc trưng PhoBERT đóng băng lớp 6 và 9, đa nhiệm ASL, giám sát token và attention, TF-IDF, cụm bằng chứng và stacking. Ngưỡng chung xấp xỉ 0,50. Không bật quy tắc kế thừa trong cấu hình này. Ba seed được huấn luyện lại 6 epoch mỗi seed. Cấu hình cuối là một tổ hợp, không lấy seed cao nhất.

## Phân tích lỗi và khả năng tổng quát hóa

| Phân nhóm dev | Câu | Micro-F1 | Diễn giải |
|---|---:|---:|---|
| Lazada | 269 | 86,98% | 22 dòng |
| Tiki | 225 | 84,26% | 11 dòng |
| Không trùng vế với train mở rộng | 359 | 83,79% | Thước đo quan trọng khi gặp cách viết mới |
| Có vế lặp | 135 | 90,21% | Cao hơn nhóm không lặp 6,42 điểm |
| Có phủ định | 148 | 82,95% | Xác định bằng danh sách từ, có thể thiếu biến thể |
| Dài từ 40 từ | 40 | 80,38% | F1 chê 36,36%, mẫu nhỏ |
| Nhiều cảm xúc | 57 | 77,27% | Tách vế và gán đúng chủ thể còn khó |
| Trái chiều cùng khía cạnh | 9 | 80,65% | Chưa đủ để kết luận ổn định |

**Điểm 90,21% chỉ thuộc nhóm có vế lặp.** Kiểm tra trên train với cách chia dòng, các câu không lặp vế trong train gốc chỉ đạt 76,02% và 75,43%. Sự chênh lệch còn phụ thuộc độ dài và phân bố nhãn. Chưa chứng minh được quan hệ nhân quả giữa lặp vế và F1.

- Bao bì thiếu 21 cặp, mùi thiếu 16 và dư 17, cảm giác dư 20. Có 4 cặp dự đoán thừa trên 100 câu dịch vụ và 4 trên 63 câu thiếu thông tin. Nên phân biệt bao bì sản phẩm với đóng gói khi giao, mô tả mùi với khen mùi, cảm giác dính với phản ứng ngứa.
- Độ tỏa hương tăng từ 12 lên 14 cặp học nhưng vẫn bỏ sót cả 4 cặp dev. Kiềm dầu tăng từ 29 lên 85 cặp học, F1 cặp dev đạt 73,33%. Chống nắng đạt 100% trên đúng một cặp dev. Hai khía cạnh thoa son và da đầu không có cặp thật trong dev. Macro khía cạnh vẫn tính đủ 19 nhãn với giá trị 0 khi mẫu số bằng 0. Trong bảng từng ngành, nhiều nhãn ngoài phạm vi ngành cũng nhận 0, nên ưu tiên đọc Micro-F1 và số mẫu.
- Dev son đạt 90,48% trên 12 câu thuộc một dòng. Dev tóc đạt 63,16% trên 16 câu cũng thuộc một dòng. Hai lần chia trên train cho son đạt 76,43% và 76,26%, tóc đạt 84,65% và 84,98%. Không suy rộng điểm của một dòng cho toàn ngành.
- Ví dụ tự tạo “Kem thấm nhanh, thơm nhưng gây kích ứng” nhận đúng thấm nhanh, mùi thơm, phản ứng tiêu cực và dự đoán thừa phản ứng tích cực. Hai đoạn bằng chứng phản ứng giao nhau. CLI liệt kê reaction trong conflicting_evidence, vẫn giữ nguyên điểm số. Vị trí bằng chứng chưa được đánh giá độc lập bằng F1 đoạn.

## Khả năng vận hành cục bộ

GTX 1650 4 GB, Python 3.10.7, PyTorch 2.6.0+cu124, Transformers 4.49.0, PyVi 0.1.1, NumPy 1.26.4, scikit-learn 1.7.2, joblib 1.6.0. Gói khoảng 536 MiB. Huấn luyện ba đầu dự đoán dùng đặc trưng lưu sẵn mất 7,90 / 8,75 / 8,65 giây, đỉnh bộ nhớ tensor PyTorch xấp xỉ 249 MiB. Tách từ và trích đặc trưng 494 câu dev mất 6,39 giây. Nạp và chạy phần kết hợp với đặc trưng có sẵn mất 1,03 giây, khoảng 481 câu/giây. Chạy riêng một câu từ lúc gọi hàm infer gồm nạp PhoBERT mất 6,18 giây, đỉnh 442 MiB. Số đo này chưa tính khởi động Python, bộ nhớ driver hoặc chi phí dịch vụ.

Mười kiểm thử corpus và pipeline đã qua. Mỗi đầu dự đoán được nạp lại và so trên 32 câu train. Gói hoàn chỉnh cho lại cùng nhãn, điểm trong sai số 10⁻⁶ và cùng bằng chứng trên dev khi nạp lại. Kiểm tra riêng CLI qua đường tách từ thật. Dữ liệu, mô hình và tệp dự đoán chỉ lưu cục bộ.

## Khi bảo vệ

Có thể trình bày theo trình tự sau. Đầu tiên dùng câu ví dụ để minh họa cả thành công và lỗi. Tiếp theo so sánh 72,42% của LR với 80,50% của tổ hợp trên cùng dữ liệu. Sau đó giữ mô hình cố định để cho thấy phần tăng thêm 0,89 điểm nhờ dữ liệu. Cuối cùng giải thích vì sao chỉ báo cáo 85,98% trên dev dù một nhóm đạt hơn 90%.

Kết luận có thể bảo vệ là mô hình kết hợp vượt đối chứng tuyến tính trong đánh giá chéo theo dòng ở corpus này. Nhãn AI tự kiểm tra, độ phủ thấp, thiên lệch nguồn và dùng dev để chọn mô hình giới hạn khả năng suy rộng. Nếu có nghiên cứu kế tiếp, ưu tiên bộ nhãn độc lập cho các vế chồng nhau và nhãn hiếm, thí nghiệm phân biệt phủ định theo đoạn, thêm dòng tóc và son. Giữ nguyên phiên bản hiện tại và tập test đã dành riêng.
