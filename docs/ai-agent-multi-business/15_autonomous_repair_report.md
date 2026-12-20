# M12 · Autonomous repair

**Trạng thái `PARTIAL_REQUEST_CAP_REACHED`.** Demo thật đạt 3/3 và bộ nghiệm thu mới đạt 5/6. Regression giữ nguyên câu hỏi và rubric M11 đạt 4/12, tăng từ 2/12. M12 đã dùng 80/80 lượt model; chưa đạt toàn bộ nghiệm thu kỹ thuật.

## Điều tra M11

| Nhóm lỗi | Bằng chứng và nguyên nhân xác định được |
|---|---|
| Năm HTTP 400 ở pilot, ba ở demo | Trace M11 giữ status, fingerprint và ngữ cảnh, thiếu JSON lỗi. Hai payload dựng lại riêng ở M12 (B2 ổn định lượt đầu và D1 thay đổi lượt hai) trả `json_validate_failed`, `invalid_request_error` và có trường failed generation. Kết quả này xác nhận một dạng lỗi của wire best-effort. Mã lỗi của các response cũ còn lại không thể khôi phục từ trace. |
| Hai lỗi cấu trúc ở B2/S, một output không hoàn chỉnh ở D1/S | B2 nhận HTTP 200 ở cả hai biến thể nhưng không qua local validator. Trace cũ không lưu completion hỏng nên chưa biết field cụ thể. D1/S đến trần 800 token output ở lượt lỗi. M11 gửi schema best-effort, dùng mặc định reasoning của model và không lưu tỷ lệ reasoning. |
| Hai ô P1 thay đổi dừng do TPM | Mỗi ô đã gửi ba request; lượt thứ tư bị đồng hồ phút cục bộ từ chối trước dispatch. M11 giữ quỹ phần input theo chiều dài HTTP wire và trần completion. Lượt giữa phiên không chờ cửa sổ mới trong ngân sách 30 giây. |
| Demo dừng ở bước lập kế hoạch | Khám phá lượt 1 bị chặn vì tên model trích nằm ngoài danh sách catalog tĩnh; sau mua lượt 1 không có query. Ba lượt còn lại nhận HTTP 400. Tất cả năm lượt có 0 HTTP nghiệp vụ, nên log không chứng minh lỗi của NestJS. |

Bảng theo **từng** 10 phiên pilot trượt và 5 lượt chat trượt, gồm mã dừng, usage, số tool và fingerprint, nằm trong [kiểm toán trace M11](evidence/m12-m11-failure-audit.json). [Báo cáo M11](13_real_model_pilot_report.md)

## Thay đổi trên M12

1. Dùng model **Groq `openai/gpt-oss-20b`** đã được xác nhận Free. Dùng schema object đóng, toàn bộ field bắt buộc và cho phép null ở các slot chưa biết. `reasoning_effort=low`, trần 650 completion tokens, tối đa một lượt repair với 850 token cho lỗi cấu trúc hoặc output bị cắt. HTTP 400 chung, 401 và 403 giữ nguyên lỗi dừng. Chỉ lưu loại lỗi và mã được cho phép, finish reason, token và độ trễ. [Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Groq API Reference](https://console.groq.com/docs/api-reference)
2. Model trích ý định và tham số từ lượt hiện tại, trạng thái đã chọn và bí danh cửa hàng/đơn. Code xử lý số tiếng Việt đơn giản, chuẩn hóa dung tích, loại phần bao gói và dung tích khỏi query, chuyển đủ thông tin cho các tool và hỏi lại khi thiếu slot. Tên và ID ứng viên lấy từ search/detail. Quản lý tồn, quote H, coupon, giao hàng và trả hàng dùng lại executor nghiệp vụ. Từ chối đơn ngoài scope trước khi dispatch.
3. Journal SQLite M12 dùng chung cho mọi lượt. Hạn mức lấy từ chứng cứ Free hiện có, trừ usage M11 cùng kỳ, giữ dự trù khi provider thiếu usage. Chờ có giới hạn khi cửa sổ TPM bận. Không dispatch khi còn attempt ở trạng thái không rõ, không tự gửi lại ca đã chốt. Mỗi release có ID theo code và bộ test đã khóa.
4. Các lượt smoke trước release vẫn được giữ. V1 đi qua schema nhưng vấp nét nghĩa hoặc hỏi lặp. V2 bổ sung phân giải dung tích, vẫn thấy query mang cả hậu tố dung tích. V3 xử lý query và đã qua smoke D1/P1; B2 vẫn bị nhận nhầm sang kiểm tồn. V4 thêm kiểm ý định báo giá và số lượng/ngân sách có căn cứ từ lời người dùng. Smoke B2 sau thay đổi thực thi quote thành công. Model, key, cấu hình mạng và User-Agent nhận diện ứng dụng giữ theo môi trường chạy M11.

## Phạm vi

M12 là nghiệm thu kỹ thuật, tách khỏi benchmark formal. Regression chạy lại đúng 12 ô M11 trên snapshot và bộ chấm cũ. Sáu ca NestJS bổ sung khóa trước khi chạy, riêng với ba demo. G/S dùng chung lớp nền đã cải tiến trong regression; S giữ sổ support cũ. Chưa mở thêm phép so sánh G–S, chưa đổi mặc định sang S. Không có dữ liệu khách thật hay bí mật trong trace hoặc ZIP. [Manifest M12](m12-manifest.json)

## Kết quả trên bản khóa V4

| Kiểm tra | M11 | M12 |
|---|---:|---:|
| Regression trên cùng 12 ô | 2/12 | **4/12** · G 3/6, S 1/6 |
| Demo thật qua Groq + chat local + NestJS | 0/3 | **3/3**, 22 HTTP nghiệp vụ |
| Sáu ca kỹ thuật mới | N/A | **5/6**, 26 HTTP nghiệp vụ |

Ba demo xác nhận chọn và đổi đúng SKU 30/50 ml tại A, quote **90.000 đồng** với `CONTRACT-PUBLIC`, và hỏi lại dung tích trước khi tra đúng đơn/dòng trả. Bộ mới qua các ca sản phẩm không có, quote trong ngân sách, hỏi số lượng rồi quote, tra đơn thuộc khách và từ chối đơn ngoài scope trước HTTP. Ca trượt tìm tồn ở B gửi `serum Contract Serum Full` và nhận tập ứng viên rỗng, chưa phát sinh claim sai SKU/store. [Bảng kết quả](evidence/m12-results.json) · [Trace thực thi](evidence/m12-real-trace.json)

Trong V4, bốn HTTP 400 ở lượt đầu D1 đều có mã `json_validate_failed`. Repair của nhà triển khai dùng một lượt model khác với chỉ dẫn sửa và đã phục hồi cấu trúc ở cả bốn ô. **HTTP 400 do output vẫn xuất hiện**, không quan sát lỗi 400 do tham số request không được hỗ trợ trên các ca cuối. Không có 429 ở M12. Các ca trượt còn lại sau cấu trúc tập trung tại ba nơi:

- D1/S nhận query chuẩn hóa từ catalog nhưng lớp support đối chiếu với chuỗi query chưa chuẩn hóa.
- B2 thay đổi ngân sách, model ghi cụm tham chiếu “lọ với mã cũ giữ nguyên” vào slot query. Hai nhánh chưa giữ được sản phẩm đang chọn ở lượt đó.
- P1 có query kèm “trong đó”, thiếu goal tracking hoặc giữ đơn cũ khi khách đổi sang đơn trước. Bộ chấm bắt hai binding sai trong các ô P1 thay đổi. Các binding này thuộc hai đơn thử được cấp quyền, và ca thử truy cập đơn ngoài scope vẫn bị từ chối ở nhóm mới.

## Kiểm chứng sau bản khóa và ngân sách

Bản sửa bổ sung xác minh riêng **2/2 probe thật** trên NestJS thử: retry tìm kiếm từ cụm có tiền tố lặp trả đúng SKU/store ở B và kho có dòng nguồn không xác định trả trạng thái **chưa xác nhận**. Điều chỉnh giữ scope khi chỉ đổi ngân sách, căn chỉnh query theo bằng chứng cho S và giữ goal/đơn trong P1 đã qua kiểm tra xác định. Các probe và test này được ghi riêng, không sửa điểm 4/12 và 5/6 của V4. Chưa có đủ request để chạy lại trọn regression với bản bổ sung.

Đã dùng **80 request** gồm 25 smoke snapshot, 2 chẩn đoán wire M11, 35 regression và 18 lượt chat. Provider báo **39.031 token input, 13.514 token output** trên 73 lượt. Trong số output có **8.900 reasoning tokens** được báo riêng. Bảy lỗi HTTP 400 giữ phần dự trù vì không có usage. Ledger ghi **193.962 input / 53.300 output** đơn vị dự trù, tách khỏi token thực. Trung vị latency provider khoảng **1,01 giây**; latency chat còn gồm thời gian đợi TPM và gọi tool. [Bảng usage và latency](evidence/m12-results.json)

**102 kiểm tra Python đạt**, gồm kiểm retry cùng SKU/store một lần khi backend trả 503. Ruff đạt. Hash checkpoint, trace, manifest và gói M11 được đối chiếu với bản lưu. M12 dừng theo trần đã giao; chưa đủ cơ sở cho tuyên bố ưu thế G/S hoặc mở benchmark formal.

Từ `ai-service`, đọc checkpoint bằng `..venvScriptspython.exe -B -m research.multi_business.m12.run status`. Bản khóa và bản bổ sung đều được lưu. Khi có đợt nghiệm thu với ngân sách được cấp, chạy bộ regression cùng câu hỏi đã khóa và một bộ kỹ thuật mới trước khi chốt release kế tiếp. [RUNBOOK](RUNBOOK.md)

