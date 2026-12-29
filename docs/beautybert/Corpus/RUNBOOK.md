# Tiếp tục gán nhãn v1

**Cập nhật sau gán nhãn.** Hai hàng đợi đã hết. Khi `next=RECONCILE`, không chạy `--show` hoặc `--submit`. Các bước dưới đây được giữ để kiểm toán. Dùng [bàn giao](HANDOFF.md) cho bộ nhãn bổ sung và thực nghiệm. STATE cùng ledger chỉ theo dõi kho gốc. Bản bổ sung có tệp tiến độ và mã băm riêng tại `data/beauty-v1`.

Đọc [hồ sơ](README.md), [STATE](STATE.json) và [nhật ký](ledger.jsonl). Đang làm dữ liệu. Không tiếp tục tối ưu trên hai lô Gate 5. AI thực hiện gán nhãn, không yêu cầu người dùng gán lại. Tiến độ được cập nhật mỗi khi chạy công cụ. Không có tiến trình tự chạy sau khi đóng phiên.

## Chạy trên máy nghiên cứu

Từ thư mục dự án trong PowerShell, dùng môi trường Python riêng đã có từ pilot.

```powershell
Set-Location beautybert-research
$py = '.venv/Scripts/python.exe'
$env:PYTHONIOENCODING = 'utf-8'
$env:HF_HUB_OFFLINE = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '4'
& $py -m scripts.corpus_progress
& $py -m scripts.corpus_progress --show 30
```

Lệnh đầu kiểm tra mã băm, xác minh từng bản ghi mới và cập nhật các tệp dẫn xuất trong data/corpus-v1/current. Lệnh sau hiển thị ID, nhóm, vế câu theo thứ tự. Không hiện gợi ý. Ghi phiếu mới trong data/corpus-v1, mỗi dòng bắt đầu bằng ID rồi một khoảng trắng và mã nhãn. Gọi lệnh sau khi có phiếu, thay tên bằng đúng tên phiếu vừa tạo.

```powershell
& $py -m scripts.corpus_progress --submit data/corpus-v1/next.txt
& $py -m pytest -q tests/test_corpus.py
```

Công cụ chỉ nhận đúng các ID kế tiếp, từ chối trùng lặp, tự chuyển từ học sang phát triển khi xong. Câu x được thay bằng câu chưa chọn cùng nhóm nếu còn. Nếu hết nguồn, ghi mức thiếu. Không xuất câu kiểm tra qua công cụ này. Không xóa phiếu đã ghi. Chạy lại lệnh không tham số để khôi phục từ readings sau gián đoạn. Chỉ dùng tệp current khi mã băm trùng STATE.

## Quy ước

Dùng [sổ tay pilot](../annotation/GUIDE.md) và [quy tắc tình huống khó](../Gate3S/GUIDE.md). [Danh sách khía cạnh v1](../../../beautybert-research/configs/corpus-taxonomy.json) định nghĩa khía cạnh hợp lệ theo nhóm.

| Mã | Khía cạnh |
|---|---|
| p, s, b, f, r | Giá, mùi, bao bì sản phẩm, cảm giác, phản ứng |
| a, d, e, c | Thấm, ẩm, thay đổi trên da, làm sạch |
| o, u, z | Kiềm dầu, nhận xét về chống nắng, lớp hoàn thiện gồm nâng tông hoặc vệt trắng |
| k, t, y | Màu son, độ bám son, khả năng thoa |
| h, l | Da đầu và gàu, gãy rụng hoặc mọc tóc |
| w, j | Lưu hương theo thời gian, độ lan tỏa theo khoảng cách |

Sau mã khía cạnh ghi + khen, - chê hoặc 0 trung lập, rồi chỉ số vế bắt đầu từ 0. Thêm ~ khi ngầm. Có thể ghi dấu hai chấm và cụm con nguyên văn, thay khoảng trắng bằng dấu gạch dưới. Ví dụ tự tạo với “Kem thấm nhanh nhưng bết, có vệt trắng” dùng `a+0:thấm_nhanh f-0:bết z01:có_vệt_trắng` khi vế cuối thuần mô tả. Với câu chỉ dịch vụ ghi v, không có ý kiến cụ thể ghi n, nhiễu, không phải tiếng Việt, riêng tư hoặc không thể quyết định ghi x. Không tự biến thiếu ý kiến thành trung lập. Lưu hai đoạn riêng khi cùng khía cạnh có ý kiến trái nhau. Chỉ ghi cảm nhận chống nắng của người viết, không suy ra hiệu quả bảo vệ thực tế.

## Dùng dữ liệu đúng phạm vi

- current/context.jsonl là dữ liệu học có nhãn ngữ cảnh. tier phân biệt reviewed có người duyệt và ai_context do AI đọc. tags dùng Unicode code point sau NFC, đoạn nửa mở [start,end). kind là product, service hoặc none. schema 0.1 chỉ được giám sát trên các nhãn cũ của [taxonomy 0.1](../../../beautybert-research/configs/taxonomy.json). Các nhãn mới chưa được rà trên 760 câu cũ, phải bỏ khỏi loss khi chưa đọc lại. Hạn chế này đặc biệt quan trọng khi học kiềm dầu và chống nắng.
- current/partial.jsonl chỉ chứa đề xuất, quy tắc missing=unknown. Không dùng làm câu được gán đầy đủ. Một ID khi được đọc hoặc bị loại sẽ tự rời tệp này. current/dev.jsonl chỉ dành cho phát triển. Tệp test.jsonl giữ nguyên cho lần chấm cuối. archive.jsonl cách ly dữ liệu lịch sử. Không nối các tệp tổng với tệp dẫn xuất vì chúng trùng ID.
- Khi cần kiểm toán, dùng lần lượt `python -m corpus.build`, `python -m corpus.weak`, `python -m corpus.release` với Python của môi trường nghiên cứu, sau đó chạy lệnh tiến độ. Cần snapshot, cache và nhãn riêng của các đợt trước cùng audit.clauses và readings trên máy. Bộ mã nguồn và số liệu công khai riêng lẻ không tái tạo được nhãn AI. Lệnh build xác minh hai nguồn theo băm. Lệnh sources chỉ cần khi rà lại danh mục, không cần khi tiếp tục gán. Không ghi đè bản cũ nếu thay dữ liệu hay taxonomy.
