# Bổ sung nhãn hiếm · Đợt kiểm duyệt 60 câu

[Mở Studio riêng](http://127.0.0.1:4198/) · [Lộ trình](ROADMAP.md) · [Quy tắc gốc](../annotation/GUIDE.md) · [Tiến độ kiểm duyệt](live.json)

## Cách duyệt

1. Bấm **Bắt đầu 10 câu đầu**. Đọc cả câu trước khi xem gợi ý. Bấm A khi tất cả thẻ, kể cả các ý ngầm, đã đúng và đủ. Không xác nhận đồng loạt.
2. Đổi khía cạnh hoặc cực tính ngay trên thẻ. Bôi đen để thêm ý, bấm Thay đoạn để chỉnh bằng chứng, × để xóa ý thừa. F cho câu khó, S để bỏ qua nếu có thông tin cá nhân, Z hoàn tác. Tạm dừng khi nghỉ.
3. Studio nghỉ ở câu 10 và 30. Sau 60 câu, nghỉ một lúc rồi chọn **Chuyển sang kiểm tra mù** để tự gán lại tối đa 6 câu, hai câu hợp lệ mỗi ngành. Đây là lượt lặp cùng người, không phải người kiểm tra thứ hai. Giới hạn đề xuất là 30 phút chủ động cho cả đợt mới, kể cả lượt lặp. Không dùng thời gian của pilot cũ.
4. Mô hình có thể gợi ý sai. Nếu sửa quá nhiều sau 10 câu, tạm dừng để chẩn đoán. Khi hết thời gian, chỉ dùng câu đã lưu. Không gửi JSONL qua chat.

**Các trường hợp dễ nhầm**

| Ví dụ tự tạo | Cách xử lý |
|---|---|
| “Chất gel trong, thoa lên một lát là thấm” | Kết cấu mô tả trung lập, thẩm thấu nhanh tích cực nếu thể hiện thuận lợi |
| “Không bị khô môi mà trôi sau bữa ăn” | Cảm giác tích cực kèm phủ định, độ bám tiêu cực nếu có ý chê |
| “Chưa gội nên không biết có khô tóc không” | Chưa có trải nghiệm, không gán khô tóc trung lập |
| “Chai còn nguyên, hộp giao hàng bị móp” | Phân biệt vỏ sản phẩm và kiện vận chuyển |
| “Lúc đầu thơm, về sau hắc” | Hai bằng chứng riêng cho mùi với hai cực tính |
| “Tóc mình vốn hay rụng” | Mô tả tình trạng ban đầu, chưa có đánh giá tác dụng của dầu gội |

## Kết quả chuẩn bị

- [R1](audit.json) phát hiện 35 câu son, 19 da mặt, 8 tóc trong 62 câu bất đồng đã xác định. Có 48 câu chứa từ phủ định hoặc tương phản, 24 câu có khác biệt cực tính trên khía cạnh chung với quy trình P13. Hai nhánh cùng dự đoán thêm cặp ở 34 câu và cùng bỏ sót ở 34 câu, các nhóm có giao nhau. Đây là tín hiệu cần xem xét. Không sửa nhãn cũ hoặc đưa câu cũ vào đợt mới.
- [R2](split.json) chọn một listing mỗi dòng dựa vào tên trên [nguồn nghiên cứu Lazada](../data-audit/README.md). Loại 60 sản phẩm pilot, đối chiếu cả câu khó đã loại ở P06. Chia theo sản phẩm với seed 42 trước khi chấm mô hình. Dành riêng 334 bình luận của 18 sản phẩm, gồm 112 da mặt, 108 son và 114 tóc. Không bảo đảm tuyệt đối tách công thức hoặc đại diện thị trường. Lọc 22–280 ký tự, dấu hiệu thông tin cá nhân và văn bản gần trùng ở mức 0,90 theo SequenceMatcher sau chuẩn hóa. Lọc tự động vẫn có thể bỏ sót thông tin cá nhân.
- [R3](batch.json) có 1.402 câu phát triển từ 81 sản phẩm mới. 916 câu qua sàng lọc từ khóa và được chấm bằng bản P10 cùng nhánh từ vựng. Chọn có chủ đích từ thứ hạng, xét ngữ cảnh, loại bớt mẫu lặp và đa dạng sản phẩm. 49/60 câu có bất đồng giữa hai nhánh ở cùng ngưỡng sàng lọc. Lô có 35 sản phẩm, tối đa 3 câu mỗi sản phẩm. Codex soạn gợi ý theo câu với 171 đoạn, gồm 92 tích cực, 41 tiêu cực và 38 trung lập. Ba câu chỉ có gợi ý loại câu. Chưa tính bất kỳ gợi ý nào là nhãn đã duyệt. Các đoạn có thể trùng cặp trong một câu.
- Kiểm tra trên Chrome Codex ở cổng 4199 bằng mẫu giả, sửa sau emoji, hoàn tác, tải lại bản nháp, xuất JSONL, ẩn gợi ý. Đã dừng máy chủ thử. Cổng 4198 kiểm tra ở trạng thái dừng. Cổng 4196 và bản gốc không bị sửa. 32 kiểm thử đạt. Đã kiểm tra kỹ thuật nối một câu giả trong bộ nhớ, không lưu kết quả mô hình từ câu giả.

## Đánh giá đã định trước

Sau khi hoàn tất hoặc hết thời gian, Studio tự chạy phân tích khi tiến trình còn hoạt động. Tính riêng chỉ số kiểm tra lặp nếu đủ lượt dùng được, không suy rộng sang toàn bộ dữ liệu. Đối chiếu trước và sau bổ sung bằng cùng cấu hình **context** của P13 (F1 gốc 72,61%), chọn trước vì quan tâm ngữ cảnh phủ định. Dùng sáu đối chứng từ vựng cố định với ngưỡng chung, gồm lex_attention (69,44%). Lấy nhánh từ vựng có F1 cao nhất để so sánh. Không so mức tăng với điểm của quy trình chọn cấu hình khác.

Chỉ thêm nhãn người duyệt hợp lệ vào phía huấn luyện từng fold ngoài và fold trong. Giữ nguyên 299 câu được chấm, chọn lại ngưỡng bằng dự đoán chéo trong train. Loại tất cả lượt lặp, bỏ qua, khó và nháp. Ghi riêng hiệu suất thu cặp hiếm và các chỉ số cùng khoảng bootstrap theo nhóm sản phẩm. Đây là phép so sánh phát triển có phụ thuộc gián tiếp vì P10 đã học 299 câu khi chọn lô bổ sung. Không dùng để tuyên bố hiệu quả trên sản phẩm chưa gặp. Kho dự trữ chỉ chờ một nghiên cứu độc lập về sau. Không tự mở P14.

## Tiếp tục khi khởi động lại

Chạy trong PowerShell từ gốc dự án nếu cổng 4198 chưa hoạt động.

```powershell
Set-Location beautybert-research
$env:HF_HUB_OFFLINE = '1'
$env:PYTHONIOENCODING = 'utf-8'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& .\.venv\Scripts\python.exe -m annotation.round2
```

Tệp phiên và gợi ý nằm trong data/round2, bị loại khỏi Git. Không tạo lại batch khi có phiên. Kiểm tra STATE.json và ledger.jsonl. Nếu R5 bị gián đoạn, xem data/round2/run_error.log nếu có rồi khởi động lại Studio một lần. Bằng chứng được lưu tại quality.json, results.json và gate.json khi hoàn thành tương ứng. Điều kiện và lịch sử cũ nằm trong [Gate 3](../Gate3/REPORT.md).
