# BeautyBERT · Bằng chứng theo đoạn và dữ liệu đối lập

**Kết quả chính.** Kết hợp bộ xác minh với cấu hình 19 truy vấn đã nâng Micro-F1 cặp ngoài fold từ **82,12% lên 82,75%**. Nhãn mới giúp nhánh chọn có chủ đích vượt nhánh ngẫu nhiên, nhưng chưa vượt cấu hình dùng 4.088 câu cũ. Gói chạy thử vì thế giữ dữ liệu cũ và thêm bộ xác minh. Chưa đạt mục tiêu 90%. Đây là kết quả thăm dò trên train. Bản khóa v1, dev và 1.463 câu test được giữ nguyên.

[Bảng số liệu](SPAN-results.json) · [Kết quả vòng trước](OOF-REVIEW.md) · [Mã nguồn](../../../beautybert-research/beauty_span/) · [Kiểm thử](../../../beautybert-research/tests/test_beauty_span.py)

## 1. So sánh công bằng

Chấm 3.498 câu gốc, gồm 5.692 cặp thuộc 19 khía cạnh và 3 cảm xúc, trên hai lần chia ba fold theo dòng sản phẩm (42, 137). Mọi hàng bổ sung chỉ được dùng ở phần học sau khi loại dòng của phần đánh giá ngoài, phần đánh giá trong và phần dừng sớm tương ứng. Giữ cố định điểm TF-IDF ngoài fold trước đây. Huấn luyện lại mạng và đếm lại cụm từ trên từng tập mở rộng. Ước lượng này chỉ phản ánh thay đổi ở các nhánh đó. Bước chọn 590 câu trước đây từng sử dụng toàn train, một hạn chế chung cho các cấu hình.

Điểm mỗi lần chia được tính trên toàn bộ dự đoán ngoài fold, mỗi câu xuất hiện một lần. Các số trung bình dùng hai lần chia trên cùng tập câu. Ba seed mạng là 42, 137, 2026. Đã xác minh lại từng ô dự đoán của đối chứng cũ và tính lại các chỉ số từ ma trận lưu riêng. Không gộp số câu hai lần chia thành hai mẫu độc lập.

| Dữ liệu và biến thể | Chia 42 | Chia 137 | TB cặp | Chê | Trung lập | Macro khía cạnh | Macro cảm xúc |
|---|---:|---:|---:|---:|---:|---:|---:|
| 4.088 câu, 19 + CDE cũ | 82,24 | 81,99 | 82,12 | 58,84 | 52,67 | 78,65 | 66,41 |
| 4.088 câu, chỉ dùng điểm xác minh | 82,05 | 81,39 | 81,72 | 57,58 | 53,81 | 79,70 | 66,27 |
| **4.088 câu, kết hợp hai điểm** | **82,93** | 82,57 | **82,75** | 59,98 | **54,02** | 79,95 | **67,40** |
| Thêm 47 câu đối lập, kết hợp | 82,82 | **82,58** | 82,70 | **60,70** | 52,63 | **80,75** | 67,22 |
| Thêm 47 câu ngẫu nhiên, kết hợp | 82,67 | 82,04 | 82,36 | 58,42 | 53,71 | 80,25 | 66,70 |

Bootstrap ghép cặp theo dòng sản phẩm, 2.000 lượt, khoảng 95% theo percentile. So với 19 + CDE trên cùng dữ liệu, mức tăng là **+0,69 [0,36 đến 1,00]** và **+0,58 [0,21 đến 0,97]** điểm phần trăm. So nhánh đối lập với nhánh ngẫu nhiên, mức tăng là +0,15 [−0,26 đến 0,58] và +0,54 [0,15 đến 0,93]. So nhánh đối lập với 4.088 câu đã có bộ xác minh, mức chênh là −0,11 [−0,52 đến 0,28] và +0,01 [−0,42 đến 0,45]. Các khoảng chưa điều chỉnh cho việc đã thử nhiều cấu hình.

Nhánh chính giảm dự đoán sai trên cả hai lần chia. Với chia 42, FP giảm 1.086 xuống 948 nhưng FN tăng 958 lên 988. Với chia 137, FP giảm 1.017 xuống 967 và FN giảm 1.031 xuống 1.010. Hiệu quả tập trung vào giảm báo sai. Trên Tiki, F1 mới là 76,61% và 76,88%, thấp hơn Lazada 84,36% và 83,84%. Các câu không trùng vế với fold học đạt 79,14% và 78,91%. Các câu ít nhất hai cảm xúc đạt 73,05% và 72,26%.

## 2. Dữ liệu mới

- Chọn văn bản train thật dài 12–180 ký tự, lọc ID đã xử lý, câu trùng sau chuẩn hóa, vế trùng từ bốn từ, liên kết và dấu hiệu thông tin liên hệ. Không lấy thêm son. Việc chọn mới dựa trên văn bản và metadata, không dùng điểm hay nhãn mô hình.
- Trong mỗi dòng, ưu tiên một nhận xét có từ về trải nghiệm và dấu hiệu như phủ định, tương phản hoặc cường độ. Ghép với một nhận xét ngẫu nhiên còn lại cùng dòng, nhóm, sàn. Đây là đối chứng ngẫu nhiên có điều kiện. Không phải mọi câu ưu tiên đều chứa hai ý đối lập.
- AI đọc 96 câu theo thứ tự trộn với nhánh và dự đoán bị ẩn. Bốn lô 24 câu đều đã lưu tiến độ. Loại một câu không rõ nghĩa và không đưa câu ghép cùng nó vào thí nghiệm. Mỗi nhánh còn 47 câu, 47 dòng, 30 Tiki và 17 Lazada. Mỗi nhánh có 29 da mặt, 8 nước hoa, 7 tóc, 3 cơ thể. Hai nhánh không trùng ID.
- Nhánh đối lập có 52 cặp tích cực, 11 tiêu cực, 5 trung lập, 75 đoạn. Nhánh ngẫu nhiên có 34, 3, 2 cặp và 40 đoạn. Chênh lệch số cặp là một phần tác dụng của cách chọn theo ngân sách câu. Nhãn do AI gán và kiểm tra cấu trúc, chưa có người xác nhận độc lập.
- Sau lọc dòng và dừng sớm, mỗi mạng ngoài chỉ dùng thêm 23–32 câu mỗi nhánh. Một seed sàng lọc cho điểm kết hợp 81,97% trên bộ cũ, 82,31% khi thêm câu đối lập, 81,99% khi thêm ngẫu nhiên và 81,88% khi thêm cả 94 câu. Nhánh 4.182 câu chỉ dùng cho phép thử một seed. Hai nhánh 4.135 câu được chạy tiếp đủ ba seed. Toàn vòng có 168 lượt huấn luyện mạng mới cùng 72 kết quả mạng đối chứng cũ.
- Phiếu gốc, nhãn, tiến độ và ma trận nằm trong thư mục riêng `experiments/beauty-span-v3`, được Git bỏ qua. Không ghi vào ledger hoặc STATE của corpus v1.

## 3. Cách bộ xác minh hoạt động

Mạng sinh tối đa hai vùng mỗi cặp. Giữ các vùng có đỉnh token hoặc điểm mạng, TF-IDF hay cụm từ đủ mạnh theo tiêu chí cố định trong `verifier.proposals`. Mỗi vùng được mô tả bằng điểm mạng, cực cạnh tranh, thứ hạng, đặc trưng bên trong, bên trái và bên phải vùng. Logistic Regression học phân biệt vùng hợp lệ với sai cực, sai khía cạnh hoặc không đủ bằng chứng. Mục tiêu dương đòi hỏi đúng cặp và F1 giao ký tự với một đoạn chuẩn từ 0,35 trở lên. Mục tiêu chỉ được tạo từ phần học. Mỗi cặp nhận điểm cao nhất của các vùng còn lại, hoặc 0 nếu không có vùng.

Dự đoán kết hợp lấy trung bình 50/50 giữa điểm 19 + CDE và điểm xác minh. Ngưỡng chung được chọn từ dự đoán ngoài fold trong phần học. Tầng xác minh dùng lại đặc trưng nền OOF, không huấn luyện lại mạng bên dưới cho từng lần khớp Logistic Regression. Không sử dụng nhãn đánh giá ngoài để khớp mô hình, ngưỡng hoặc biên.

Bộ học biên xét các vị trí cách mỗi đầu đoạn tối đa ba token bề mặt, giới hạn bởi dấu ngắt và liên từ. Chỉ học từ các vùng dương. Nếu hai đầu đề xuất đảo thứ tự, giữ biên cũ. Mỗi cặp trả nhiều nhất một đoạn. Chồng lấp cảm xúc được cảnh báo, không tự xóa cực.

| Phiên bản trên bộ cũ | F1 biên đúng khi cặp đúng | F1 ký tự khi cặp đúng | F1 biên đầu cuối | F1 ký tự đầu cuối |
|---|---:|---:|---:|---:|
| Gốc, dùng đỉnh cao nhất | 38,67 | 69,63 | 32,11 | 57,82 |
| Kết hợp, dùng đỉnh cao nhất | 39,03 | 70,01 | 32,64 | 58,55 |
| Kết hợp, chọn vùng theo điểm xác minh | 39,09 | 70,05 | 32,69 | 58,58 |
| Kết hợp, chọn vùng và sửa biên | 43,45 | 70,45 | **36,34** | **58,92** |

Phần lớn mức tăng khớp biên đến từ học điểm đầu và cuối. Chấm theo offset Unicode NFC nửa mở, ghép một lần với đoạn cùng câu và cặp có F1 ký tự cao nhất. Các tham chiếu khác tính là bỏ sót. F1 biên còn thấp, nên xem đoạn trả về như gợi ý cần kiểm tra.

## 4. Gói chạy cục bộ và hạn chế

Gói `experiments/beauty-span-v3/candidate` bổ sung hai mô hình LR cho `candidate-19` của vòng trước, sử dụng chung PhoBERT, tokenizer, ba checkpoint mạng và bộ stacking đã có trên máy. Không di chuyển gói này riêng lẻ. Gói sử dụng 142.012 đề xuất ngoài fold của cách chia 42, trong đó có 5.729 vùng dương. Ngưỡng khi chạy cục bộ là 0,38. Điểm OOF bên trên đánh giá quy trình, chưa đánh giá gói đã khớp trên tập độc lập.

Nạp lại hai lần cho kết quả giống nhau. Đúng toàn bộ nhãn ở 4/8 câu thử khó tự tạo, trước đây 3/8. Đã nhận ra “Gây kích ứng” khi đứng riêng. Trong “Kem thấm nhanh, thơm nhưng gây kích ứng”, mô hình vẫn xuất hai cực phản ứng và cảnh báo `overlapping_opinions`. Còn sai ở mùi trái chiều, tình huống chưa biết có kích ứng và màu được khen nhưng gán thừa trung lập. Không lấy các câu thử này làm ước lượng hiệu năng chung.

Để tiến gần 90%, cần cải thiện khả năng phát hiện khía cạnh bị bỏ sót và các ý kiến nhiều cực. Dữ liệu mới chưa cho thấy lợi ích ổn định so với 4.088 câu. Lần thử tiếp theo nên tập trung vào ví dụ cùng chủ đề có và không có trải nghiệm thật, nhất là Tiki, cùng các đoạn chỉ khác ở phạm vi phủ định. Không dùng dev hoặc test để chọn mẫu.

## 5. Tái lập từ máy nghiên cứu

Các lệnh dùng môi trường và bộ nhớ đệm cục bộ của vòng trước. Chỉ nạp artifact đã tạo tại máy. Không tạo lại hàng đợi đã gán. Lệnh `build` ghi lại riêng gói nghiên cứu v3.

```powershell
Set-Location 'D:\VS_Code\DUT\PBL6\beautybert-research'
$py = '.venv/Scripts/python.exe'
$env:HF_HUB_OFFLINE = '1'
$env:PYTHONIOENCODING = 'utf-8'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& $py -B -m beauty_span.candidate infer skin "Kem thấm nhanh, thơm nhưng gây kích ứng"
& $py -B -m unittest discover -s tests -p test_beauty_span.py
& $py -B -m unittest discover -s tests -p test_beauty_oof.py
```

Để tính lại toàn bộ bảng khi đã có bốn lô và cache v2, chạy lần lượt các lệnh sau.

```powershell
& $py -B -m beauty_span.labels report
& $py -B -m beauty_span.train
& $py -B -m beauty_span.train --arms contrast random --seeds 137 2026
& $py -B -m beauty_span.inputs
& $py -B -m beauty_span.inputs --arms base contrast random --seeds 42 137 2026
& $py -B -m beauty_span.evaluate
& $py -B -m beauty_span.evaluate --arms base contrast random --seeds 42 137 2026
& $py -B -m beauty_span.candidate build
& $py -B -m beauty_span.candidate smoke
& $py -B -m beauty_span.summary
```

`SPAN-results.json` chứa các lần chia riêng. `screen` là lượt một seed, `ensemble` là ba seed. Các khóa `plain`, `verified`, `blend` lần lượt là bộ cũ, điểm xác minh riêng và điểm kết hợp. `first`, `ranked`, `refined` là ba cách lấy biên. `vs_plain`, `vs_base`, `vs_random` là chênh lệch điểm phần trăm ghép cặp. Không có văn bản train hay ID từng câu trong báo cáo.
