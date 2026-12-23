# Bàn giao BeautyBERT v1

**Đã chọn và khóa v3-phrase_global trên 494 câu dev. Dừng tại đây.** Giữ kín 1.463 câu test. Chỉ đánh giá một lần khi người dùng cho phép ở giai đoạn cuối. Không đổi ngưỡng theo dev hoặc test, không tạo Gate mới, không sửa pilot hoặc hệ thống bán hàng. Nghiên cứu cục bộ phi thương mại.

[Báo cáo](REPORT.md) · [Phương pháp](METHOD.md) · [Benchmark](BENCHMARK.md) · [Số liệu](metrics.json) · [Trạng thái gốc](STATE.json) · [Nhật ký từng lô](ledger.jsonl)

## Chạy trên máy nghiên cứu

```powershell
Set-Location 'D:\VS_Code\DUT\PBL6\beautybert-research'
$py = '.venv/Scripts/python.exe'
$env:PYTHONIOENCODING = 'utf-8'
$env:HF_HUB_OFFLINE = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& $py -m beauty.infer skin "Kem thấm nhanh, thơm nhưng gây kích ứng"
& $py -m pytest -q tests/test_beauty.py tests/test_corpus.py
```

Nhóm đầu vào gồm skin, hair, makeup, body, fragrance. Đoạn bằng chứng dùng vị trí trên chuỗi NFC đã cắt khoảng trắng đầu và cuối. Trường conflicting_evidence chỉ cảnh báo khi nhãn khen và chê cùng khía cạnh có đoạn giao nhau. CLI giữ nguyên các cặp mô hình trả về.

## Tệp riêng trên máy

- `data/corpus-v1/current` giữ bản gốc. [RUNBOOK](RUNBOOK.md) và [STATE](STATE.json) dừng ở RECONCILE. Đã hết hàng đợi train và dev. Không gửi lại phiếu.
- `data/beauty-v1/lock.json` xác định bản dùng cho nghiên cứu. `base.jsonl` gồm 3.498 câu đã chuẩn hóa và đối chiếu. `train1.jsonl`, `train2.jsonl`, `train3.jsonl` lần lượt có 3.694, 3.889, 4.088 câu. Mỗi tệp đã chứa toàn bộ các bản trước. `dev.jsonl` có 494 câu. Không nối các tệp với nhau. Hai tệp trung gian `train.jsonl` và `freeze.json` nếu còn là lần xuất trước khi sửa lỗi áp dụng 8 quyết định, không dùng để học.
- `overlay.jsonl`, `blind.jsonl`, `diff.jsonl`, `decisions.jsonl`, `audit.json` và `*.progress.json` lưu các lần bổ sung, đọc lại và đối chiếu. Quyết định áp dụng dựa trên thứ tự cố định của tệp bất đồng của phiên bản này.
- `experiments/beauty-v1/shortlist.json` lưu danh sách trước khi chấm dev. `selected.json` xác định gói `v3-phrase_global` với config, ngưỡng, stack.joblib, thư mục phobert và ba tệp seed*.pt. Giữ đủ ba checkpoint. Mô hình phụ thuộc mã nguồn, thư viện và cấu hình taxonomy trong dự án.
- `python -m beauty.publish` tổng hợp lại báo cáo từ dự đoán đã lưu. `python -m beauty.final` đọc kết quả đã khóa nếu tồn tại. Không xóa tệp đang dùng. Muốn tái lập phải dùng bản sao độc lập và cùng dữ liệu riêng. Trình tự đã chạy là beauty.features, beauty.data scope, beauty.data blind, beauty.freeze, beauty.screen, beauty.cv 0, rồi beauty.acquire, beauty.data wave và beauty.cv cho từng đợt 1–3. Bước beauty.data nhận đường dẫn phiếu đúng theo thứ tự ID sau tên lô. Sau cùng chạy beauty.augment 0 1 2 3, beauty.final và beauty.publish. Giữ nguyên những mục đã khóa khi tiếp tục.

## Mốc lịch sử trước khi gán dev

- Kho sau sàng lọc có 12.731 ứng viên từ Lazada và Tiki. 9.798 câu học, 1.470 phát triển và 1.463 kiểm tra. 2.583 câu thuộc nhóm dòng kiểm tra cũ đã cách ly. Dữ liệu chi tiết chỉ ở trên máy, dùng cho nghiên cứu phi thương mại.
- Từ mốc 928 câu, AI đã đọc thêm 2.691 câu trong 16 lô, giữ 2.570 và loại 121. Tổng cộng có 3.498/3.500 câu học theo ngữ cảnh, gồm 338 câu từng được người dùng duyệt và 3.160 câu AI gán. Có 2.675 câu về sản phẩm, 498 câu dịch vụ, 325 câu thiếu thông tin và 6.493 đoạn bằng chứng.
- Da mặt, tóc, cơ thể và hương thơm đạt 700 câu mỗi nhóm. Đã xét đủ 737 ID train nhóm son, giữ 698 và loại 39. Thiếu 2 câu do hết nguồn. Không nhân bản, lấy đề xuất của luật hoặc chuyển câu từ tập khác để bù. Tổng số câu loại trong readings là 123, gồm 15 da mặt, 39 son, 16 tóc, 23 cơ thể và 30 hương thơm.
- Còn 1.996 câu chỉ có đề xuất từng phần. Luật khớp toàn bộ ở 57/150 câu kiểm tra luật. Không dùng các đề xuất làm nhãn hoàn chỉnh. 760 câu ngữ cảnh cũ chỉ có phạm vi taxonomy 0.1, cần rà bổ sung hoặc che các nhãn mới khi tính loss.
- Lệnh `& $py -m pytest -q tests/test_corpus.py` hiện đạt 4/5. Tại dòng 57, `test_private_snapshot` yêu cầu mọi nhóm đủ 700 câu, nên thất bại khi nhóm son hết nguồn ở 698. Đã giữ nguyên kiểm thử. Đối chiếu riêng xác nhận mọi nhóm đạt số nhỏ hơn giữa 700 và số ứng viên train còn lại sau loại. Cả 16 phiếu mới khớp readings và nhật ký, các tệp current khớp STATE và mã băm test khớp kiểm kê ban đầu.
- Sau gán tập học, hoàn thiện 500 câu phát triển và kiểm tra lặp ẩn nhãn khoảng 10%. Đối chiếu chất lượng trước khi huấn luyện, chọn một phiên bản trên tập phát triển rồi chấm cuối một lần. Test chỉ có hai dòng son và ba dòng tóc, cần nêu hạn chế khi bảo vệ. Cùng AI tự kiểm tra không tương đương người đánh giá độc lập.

[Kết quả cuối pilot](../Gate5/REPORT.md) ghi F1 cặp 84,29% trên Lazada và 79,75% trên Tiki, còn yếu ở trung lập và lời chê. Đây là lý do chuyển sang đầu tư dữ liệu. [Lộ trình Corpus](README.md) thay cho các đề xuất P21–P23 trong báo cáo đó.
