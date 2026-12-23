# BeautyBERT · Kiểm chứng review và thực nghiệm ngoài fold trên train

**22/12/2026 · Nghiên cứu cục bộ.** Bản có Micro-F1 cặp cao nhất trong các cấu hình đã thử đạt **82,18%**. Bản ưu tiên để tiếp tục nghiên cứu đạt **82,12%**, cao hơn bản OOF lưu sẵn 0,73 điểm phần trăm. Khi so cùng ba seed, mức tăng còn 0,30 điểm. Chưa có cơ sở công bố 90% hay thay bản v1 đã khóa. Không mở dev hoặc 1.463 câu test trong lần thực hiện này.

[Xem số liệu tổng hợp từng fold ngoài gộp theo lần chia](OOF-results.json) · [Mã thực nghiệm](../../../beautybert-research/beauty_oof/) · [Kiểm thử](../../../beautybert-research/tests/test_beauty_oof.py) · [Bàn giao v1](HANDOFF.md)

## 1. Quyết định và kết quả

Điểm là trung bình số học của hai lần chia theo dòng sản phẩm, tính Micro-F1 trên toàn bộ 3.498 câu sau khi ghép dự đoán ngoài fold của từng lần. Hai lần dùng lại cùng câu. Không xem chúng là hai tập độc lập. F1 cặp bằng 2TP / (2TP + FP + FN). Macro khía cạnh lấy trung bình trên đủ 19 khía cạnh sau khi gộp cảm xúc. Cả 19 đều có mẫu. F1 từng cảm xúc tính cả sai khía cạnh.

| Cấu hình | Chia 42 | Chia 137 | TB cặp | F1 chê | F1 trung lập | Macro khía cạnh | Macro cảm xúc |
|---|---:|---:|---:|---:|---:|---:|---:|
| OOF v1 đã lưu, một seed | 81,55 | 81,23 | 81,39 | 54,86 | 51,35 | 77,12 | 64,49 |
| Đối chứng 19 truy vấn, ba seed | 81,92 | 81,71 | 81,81 | 57,71 | 50,59 | 78,24 | 65,28 |
| 57 truy vấn + CD | 82,20 | 82,17 | **82,18** | 58,31 | 52,38 | 78,66 | 66,18 |
| 57 truy vấn + CDE | 82,03 | 82,18 | 82,10 | 58,57 | 51,21 | 78,59 | 65,88 |
| **19 truy vấn + CDE** | 82,24 | 81,99 | **82,12** | **58,84** | **52,67** | 78,65 | **66,41** |
| Mục tiêu | | | 90–95 | 80 | 75 | 92 | 85 |

Các cấu hình ba seed lấy trung bình điểm trước stacking. Trong phạm vi chênh lệch dưới 0,5 điểm với mức cao nhất, 19 + CDE có trung bình F1 chê và trung lập cao nhất, khoảng 55,76%. Bản này được ưu tiên cho thí nghiệm tiếp theo. Hai gói chạy thử là 19 + CDE và 57 + CDE để so cùng cách hiệu chỉnh. Bản 57 + CD đứng đầu Micro-F1 có dự đoán OOF, chưa đóng gói riêng. Kết quả sàng lọc mang tính thăm dò do đã so nhiều biến thể trên cùng train. Điểm dev v1 lịch sử 85,98% đo trên tập và quy trình khác, không dùng để tính mức tăng.

**Độ chắc chắn.** Bootstrap ghép cặp 2.000 lượt theo 267 dòng sản phẩm, cùng lượt lấy mẫu giữa hai mô hình, khoảng percentile 95%. So 19 + CDE với v1 đã lưu, mức tăng là +0,69 [0,28 đến 1,13] và +0,76 [0,33 đến 1,18] điểm. So với đối chứng huấn luyện lại cùng ba seed, mức tăng là +0,33 [−0,02 đến 0,68] và +0,28 [−0,09 đến 0,67]. Cả hai khoảng sau đều chứa 0. Không thể quy toàn bộ cải thiện cho kiến trúc. Khoảng này cũng chưa hiệu chỉnh cho việc thử nhiều cấu hình.

## 2. Đối chiếu review bằng mã và dữ liệu gốc

- Đã đọc và chạy script người dùng cung cấp trên máy nghiên cứu. [Bản sao kiểm toán](../../../beautybert-research/beauty_oof/audit_v1.py) có SHA-256 `af5fece7de169440fa7f254adc4f064c0054f0e7f0018a717727967679578181`. Kiểm tra băm, thứ tự, fold và nhãn train. Tính lại bằng `beauty.core.metrics`, sau đó tái tạo đúng từng ô dự đoán của hai bản stacking cũ từ điểm OOF đã lưu, kể cả bản không có cụm từ. Huấn luyện mới từ backbone cho đối chứng một seed đạt 81,27%, thấp hơn bản lưu 0,12 điểm. Chưa xác định nguyên nhân chênh lệch. Không coi việc phát lại điểm cũ là tái lập huấn luyện tuyệt đối.
- Mỗi lần có 5.692 cặp chuẩn. Chia 42 có TP/FP/FN lần lượt 4.630/1.033/1.062. Chia 137 có 4.497/883/1.195. Tổng lỗi hai lượt là 4.173. Trong đó có 2.417 lỗi mất hoặc thừa cả khía cạnh, chiếm 57,9%. Cảm giác, mùi và bao bì có 2.017 lỗi, chiếm 48,3%. Sửa hoàn hảo cực trên khía cạnh nhận ra ở cả hai phía chỉ đạt 89,45% và 88,71% với v1. Đây là giả định giữ nguyên khía cạnh, không phải giới hạn của toàn bài toán.
- `beauty/core.py`, `evaluation/g41b_language.py` và `evaluation/evidence.py` xác nhận lỗi mặt nạ. Điểm clean.pos 0,95 cho da mặt thành 0, còn tóc và cơ thể vẫn 0,95. `local.safe_rules` giới hạn ghi ngược theo giao hai taxonomy ở từng dòng, bảo toàn điểm effect nếu gặp mẫu kiềm dầu hoặc chống nắng cũ. `shared_mask` áp dụng cho cả hai phía khi chấm tương thích. Bản v1 thắng tắt luật. Sửa này không tạo mức tăng cho bản thắng.
- `beauty/phrases.py` tạo được “không thơm” từ “không. Thơm”. Tách cụm theo vế sửa được lỗi này nhưng Micro-F1 trung bình giảm 0,07 điểm. Mức lợi của nhánh cụm gốc so với bỏ hẳn là +0,31 [−0,10 đến 0,71] và +0,66 [0,26 đến 1,06]. Giữ nhánh gốc cho đối chứng.
- `beauty/publish.py` so độ lặp trên toàn base. Audit so từng vế ít nhất bốn từ với phần học thực tế của nhánh từ vựng, gồm mẫu thêm hợp lệ. Lần lượt có 2.543 và 2.529 câu không trùng vế, khác 2.302 câu của phép đo cũ. Có vế chung chưa chứng minh rò rỉ nhãn.
- `beauty/acquire.py` chọn các đợt bổ sung dựa trên toàn train trước khi chia lại. 590 mẫu thêm có 411 câu da mặt, 434 câu Tiki, không thêm dòng mới. Đã cố định train3 để so công bằng. Chặn dòng khi huấn luyện chưa loại hết ảnh hưởng của bước chọn mẫu trước đây.
- `beauty/features.py` giữ 127 BPE đầu và cuối khi vượt 254. Đếm lại bằng tokenizer cho thấy 1/4.088 câu bị cắt. Không đoạn nào mất toàn bộ token và không cặp nào mất toàn bộ bằng chứng. Chưa ưu tiên cửa sổ trượt. Nhánh LoRA cũ phát lại lớp 9 sau khi bỏ token đặc biệt, so sánh cũ cũng khác loss và batch. Chưa chạy lại LoRA hay suy diễn rằng LoRA kém hơn.
- Đọc mù riêng 24 câu train sau xáo trộn, chỉ hiện nhóm và văn bản. Khớp toàn bộ tập cặp ở 12/12 câu ngẫu nhiên và 8/12 câu có lỗi cùng cặp trong cả hai lần chia. Khớp toàn bộ biên đoạn ở 8/12 và 4/12. Bất đồng liên quan đến giá khuyến mại, dễ tán, phản ứng và thay đổi trên da. Mẫu nhỏ do AI đọc lại chỉ đo độ nhất quán. Không thay nhãn hoặc dùng kết quả này để chấm lại.

## 3. Thử nghiệm có kiểm soát

Mỗi lần chia ngoài dùng StratifiedGroupKFold ba phần, phân tầng nhóm và sàn, tách theo family. 590 câu thêm chỉ vào phía học, loại dòng của fold ngoài, fold trong và phần dừng sớm tương ứng. Giữ fold trong seed 61 và dừng sớm seed 49 cố định để so các seed khởi tạo 42, 137 và 2026. Có tầng nhóm và sàn chỉ còn năm mẫu trong một số phần học khi lấy phần dừng sớm theo bảy fold. Không bảo đảm mỗi tầng có mặt ở mọi fold. Có kiểm tra dòng độc lập.

Dùng PhoBERT cục bộ, trung bình tầng 6 và 9, ASL tối đa tám epoch, kiên nhẫn hai epoch. Cache mạng riêng theo băm train, mã, thư viện, backbone và tokenizer, tên tệp kèm mode, seed và fold. Nhánh TF-IDF dùng lại xác suất lưu sẵn v1 sau khi kiểm tra chỉ số và phát lại dự đoán. Các thử nghiệm dùng đúng dữ liệu huấn luyện hiện có.

| Thay đổi | Micro-F1 một seed | Micro-F1 ba seed |
|---|---:|---:|
| Bỏ cụm, dùng lại điểm mạng v1 | 80,90 | — |
| A giới hạn cụm theo vế, dùng lại điểm v1 | 81,32 | — |
| 19 truy vấn huấn luyện lại | 81,27 | 81,81 |
| B chỉ đổi thành 57 truy vấn, căn chỉnh hợp ba cực | 81,41 | — |
| B căn chỉnh theo đúng cặp | 81,37 | 81,97 |
| B + C | 81,55 | 82,01 |
| B + D | 81,59 | 82,08 |
| B + E | 81,40 | 81,78 |
| B + C + D | 81,69 | 82,18 |
| B + C + D + E | 81,78 | 82,10 |
| 19 + C + D + E | 81,39 | 82,12 |

- B dùng softmax trên token hợp lệ cho từng truy vấn, giữ 60% đỉnh và 40% trung bình theo chú ý. Chỉ tính loss căn chỉnh khi có token tham chiếu. Đổi mục tiêu căn chỉnh riêng chưa vượt được bản hợp ba cực ở một seed.
- C lấy tối đa hai vùng riêng mỗi cặp từ điểm token ngoài fold, ngưỡng đỉnh 0,10, mở rộng đến 40% đỉnh. LR nhận độ mạnh, độ dài, phủ định hai bên và trong đoạn, dấu ngắt và cạnh tranh giữa các cực. Đây là bộ xác minh cấp cặp. Chưa huấn luyện bộ chọn đoạn riêng theo nhãn biên. Khi có dự đoán, chỉ trả vùng mạnh nhất hoặc để trống nếu thiếu bằng chứng.
- D đưa điểm cặp thô, khía cạnh và loại nhận xét vào LR riêng thay vì nhân theo số mũ cố định. E chọn ngưỡng chung trên điểm LR ngoài fold trong phần học. Các đặc trưng nền OOF được dùng lại giữa các lần khớp LR. Không có thêm một vòng huấn luyện lại toàn bộ mạng bên dưới cho từng lần khớp LR. Không dùng nhãn fold ngoài để chọn ngưỡng của fold đó.
- Hai thử nghiệm sau khi xem ví dụ khó được giữ riêng và tắt khi suy luận mặc định. Sửa bằng luật ngữ cảnh trên 57 + CDE giảm 0,21 và 0,19 điểm. Loại cực yếu khi hai đoạn chồng lấp trên 19 + CDE giảm 0,33 và 0,41 điểm, làm mất 176 và 150 TP. Không ép mỗi khía cạnh chỉ có một cảm xúc.

## 4. Lỗi còn lại và quyết định tiếp theo

| Lát cắt 19 + CDE | Chia 42 | Chia 137 |
|---|---:|---:|
| Tiki | 76,62 | 76,37 |
| Lazada | 83,51 | 83,24 |
| Không trùng vế với fold học | 78,50 | 78,15 |
| Ít nhất hai cảm xúc | 72,63 | 71,55 |
| Cùng khía cạnh vừa khen vừa chê | 73,13 | 70,13 |
| F1 biên chính xác khi đúng cặp | 39,76 | 37,57 |
| F1 ký tự khi đúng cặp | 70,50 | 68,75 |
| F1 biên chính xác đầu cuối | 33,08 | 31,15 |
| F1 ký tự đầu cuối | 58,66 | 56,99 |

Đo bằng chứng trên văn bản NFC. Mỗi dự đoán chỉ ghép một lần với đoạn chuẩn cùng câu và cặp có F1 ký tự cao nhất. Các đoạn chuẩn khác tính là bỏ sót. Hai vùng ứng viên phủ khoảng 91–92% đoạn khi chỉ yêu cầu giao ít nhất một ký tự. Chênh lệch với điểm biên cho thấy cần học cách chọn biên và nhận biết phủ định. Chưa thể coi giải thích là đáng tin cậy.

Hai bản nạp lại cho kết quả ổn định, mỗi bản chỉ khớp trọn bộ nhãn ở 3/8 câu thử khó tự tạo. Trong câu “Kem thấm nhanh, thơm nhưng gây kích ứng”, bản 19 trả cả khen và chê ở phản ứng, bản 57 chỉ trả khen. Cả hai còn bỏ sót vế chê mùi, nhầm chưa dùng với khen, và thêm trung lập khi đã khen màu. Các ví dụ này minh họa lỗi, không dùng làm thước đo tổng quát.

**Ưu tiên tiếp theo** là gán thêm ví dụ đối lập có ngữ cảnh thật về cảm giác, mùi, bao bì và phản ứng, đặc biệt trên Tiki. So với mẫu ngẫu nhiên cùng ngân sách, chọn mẫu chỉ trong phần học mỗi fold. Học một bộ xác minh đoạn có mục tiêu đúng biên, sai cực và chưa đủ thông tin. Đánh giá phần giảm FN khía cạnh và FP thừa cực trước khi tăng chi phí mô hình. Chưa có dữ liệu chứng minh các bước này sẽ đạt 90%.

## 5. Chạy lại tại thư mục beautybert-research

Cần môi trường .venv, train đã khóa, checkpoint PhoBERT và cache OOF v1 tại máy gốc. Không chạy snapshot corpus hoặc bộ kiểm thử có đọc holdout. Hai gói local dùng chung tokenizer và backbone hiện có. Chỉ nạp tệp joblib do chính máy tạo.

```powershell
$py = '.venv/Scripts/python.exe'
$env:HF_HUB_OFFLINE = '1'
$env:PYTHONIOENCODING = 'utf-8'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& $py -B -m beauty_oof.candidate --mode control infer skin "Kem thấm nhanh, thơm nhưng gây kích ứng"
& $py -B -m beauty_oof.candidate --mode pair infer fragrance "Ban đầu thơm, về sau hắc"
& $py -B -m unittest discover -s tests -p test_beauty_oof.py
```

Để tái tạo thực nghiệm trên đúng snapshot, chạy lần lượt các lệnh dưới. Lệnh build ghi lại checkpoint nghiên cứu. Tệp blind.txt là phiếu AI riêng đã lưu bên ngoài dữ liệu gốc.

```powershell
$dest = 'experiments/beauty-oof-v2'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$audit = & $py -B -m beauty_oof.audit_v1 (Get-Location).Path
if ($LASTEXITCODE) { throw 'audit failed' }
[IO.File]::WriteAllLines((Join-Path (Get-Location).Path "$dest/audit.json"), [string[]]$audit, [Text.UTF8Encoding]::new($false))
& $py -B -m beauty_oof.blocks
& $py -B -m beauty_oof.blocks --modes control pair --seeds 137 2026
& $py -B -m beauty_oof.evaluate
& $py -B -m beauty_oof.evaluate --modes control pair --seeds 42 137 2026
& $py -B -m beauty_oof.check
& $py -B -m beauty_oof.blind compare
& $py -B -m beauty_oof.context audit
& $py -B -m beauty_oof.conflicts
foreach ($mode in 'control','pair') {
    & $py -B -m beauty_oof.candidate --mode $mode build
    & $py -B -m beauty_oof.smoke --mode $mode
}
& $py -B -m beauty_oof.summary
```

Có 168 lượt huấn luyện mạng trong CV, tổng thời gian hàm train xấp xỉ 1.002 giây. Đỉnh cấp phát PyTorch ghi nhận khoảng 626 MiB, chưa tính bộ nhớ ngoài PyTorch. Gói 19 và 57 dùng ngưỡng 0,46 và 0,42 học từ OOF chia 42. Huấn luyện lại trên 4.088 câu với số epoch trung vị từ ba fold ngoài của từng seed. Điểm trên là của quy trình OOF, chưa chấm các gói đã huấn luyện lại trên tập độc lập. Các gói nằm trong `experiments/beauty-oof-v2/71d444b3e53af336eeea/` tại `candidate-19` và `candidate`. Không ghi đè v1 hay tích hợp vào hệ thống bán hàng.
