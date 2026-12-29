# Tiếp tục BeautyBERT trên Windows

**Phiên đã đóng theo yêu cầu người duyệt.** Xem [P06](annotation/P06-close.md) trước các bước lịch sử bên dưới. Không khởi động lại lượt mù hoặc tạo thêm nhãn. Studio hiện chỉ cho xem tổng kết và xuất dữ liệu cục bộ. Tiến trình theo dõi cũ đã dừng. Lệnh `python -m scripts.advance` trong môi trường dự án chỉ chạy thăm dò trên phiên khớp chính xác hồ sơ đóng và thoát tại STOP. Không xóa hồ sơ để mở lại phiên.

Đọc STATE.json, ROADMAP.md, DECISIONS.md trước. Chạy từ thư mục gốc GlowUp trong PowerShell.

```powershell
Set-Location beautybert-research
$py = '.\.venv\Scripts\python.exe'
& $py scripts/progress.py check
Get-NetTCPConnection -LocalPort 4196 -State Listen -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -match 'scripts\.advance|annotation/server\.py' } | Select-Object ProcessId,CommandLine
```

Nếu Studio đang chạy, dùng lại http://127.0.0.1:4196/ . Nếu chưa có, chạy lệnh dưới, giữ phiên hoạt động.

```powershell
& .\.venv\Scripts\python.exe annotation/server.py
```

Từ một terminal khác cùng thư mục, chỉ khi chưa có tiến trình theo dõi, chạy:

```powershell
& .\.venv\Scripts\python.exe -m scripts.advance --watch
```

- Tiến trình đọc snapshot cục bộ mỗi 10 giây. Khi đủ lượt kiểm tra mù hoặc hết phiên 6, kiểm tra Gate 2. Đạt thì chạy B0–B4 và báo cáo, chưa đạt thì ghi BLOCKED. Tự dừng tại P09. Bỏ --watch để kiểm tra một lần. Không chạy nhiều watcher. Không cần gửi file cho Codex.
- Tệp data/session.json lưu nguyên tử gồm bản nháp, thời gian, phản hồi và nhãn. Chỉ dùng một tab. Nếu rớt kết nối, tải lại và xác nhận số câu, thời gian. Không thay file bằng bản trống. Khi kết thúc phiên sớm, số phút thừa không cộng dồn. Nếu chạm giới hạn lúc đang sửa, kiểm tra lại bản nháp ở phiên tiếp theo.
- Xử lý sai khác bằng việc so checksum và xác định nguyên nhân, không sửa hash để hợp thức hóa. scripts/progress.py resume dựng lại STATE và ROADMAP từ ledger khi bị ngắt lúc ghi. Sau mỗi mốc thủ công, dùng scripts/progress.py Pxx STATUS DECISION "ghi chú" đường-dẫn-bằng-chứng tính từ docs/beautybert. Dùng dấu trừ cho quyết định chưa đánh giá. Dùng tên tệp mới khi cần thay đổi phương pháp.
- Không đưa dữ liệu thật vào test. Dùng annotation/server.py --qa ở cổng 4197 riêng. Chạy kiểm thử bằng `.venv\Scripts\python.exe -m pytest -q tests`. Có cảnh báo biểu thức chính quy của PyVi khi import lần đầu.

## Tái lập trên bản sao sạch
Chỉ dùng khi thiếu môi trường hoặc đầu vào. Giữ nguyên bộ dữ liệu và phiên gốc. Cần uv, Python 3.10, driver NVIDIA tương thích và mạng để tải đầu vào công khai lần đầu.

```powershell
uv venv --python 3.10 .venv
uv pip install -r requirements.lock --extra-index-url https://download.pytorch.org/whl/cu124 --index-strategy unsafe-best-match
$py = '.\.venv\Scripts\python.exe'
& $py scripts/fetch.py
& $py scripts/audit.py
& $py scripts/select_pool.py
& $py scripts/progress.py check
```

- Chạy training/hardware.py để đo lại có chủ đích, kết quả mới mang timestamp. Không so throughput tổng thể với số đo chỉ có forward.
- scripts/catalog.cjs đọc đúng ba bảng danh mục qua Prisma. Chạy trên bản sao riêng để so snapshot vì thời điểm và DB có thể đổi. Không kết nối DB để gán nhãn.
- Không đưa raw data, nhãn, đầu ra từng nhận xét, checkpoint, token hoặc .env vào repo. Các tệp theo dõi công khai chỉ có số tổng hợp. Không dùng nguồn có giới hạn nghiên cứu trong sản phẩm thương mại.
