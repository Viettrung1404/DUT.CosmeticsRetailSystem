# Phòng thử ngoại tuyến

Cần Node.js hiện đại, đề xuất dùng cùng Node ≥22.20 với các CLI. Không cần npm install, khóa AWS hay kết nối mạng. Mở PowerShell trong thư mục chứa file này.

```powershell
node .\score.mjs --check
node --test .\test.mjs
node .\baseline.mjs | Set-Content -Encoding utf8 .\run.local.jsonl
node .\score.mjs .\run.local.jsonl
```

Windows PowerShell 5.1 có thể chuyển sai Unicode khi dùng đường ống với chương trình ngoài. Nếu gặp lỗi, dùng `cmd /d /c "node baseline.mjs > run.local.jsonl"`. Script chấp nhận UTF-8 có hoặc không BOM. Dùng tên mới để giữ lại lần chạy trước.

## Dữ liệu và ý nghĩa

- `inputs.jsonl` gồm 30 ca định tuyến R, 20 câu chính sách P và 10 câu thiếu căn cứ U. Cả P và U phải đi qua cùng một pipeline. Tách hai tác vụ định tuyến và truy xuất để đo riêng. Chưa đo khả năng tự phân loại một câu bất kỳ vào RAG.
- `gold.jsonl` chứa đáp án tham khảo. Chỉ trình chấm và người đánh giá đọc. Không gửi ID, group, đáp án hoặc tên tập cho mô hình. Chỉ chuyển message và ngữ cảnh đã lọc. Đừng dùng ID hay group để phân biệt P với U. Nên chạy trình tạo kết quả và trình chấm ở hai tiến trình riêng.
- `policies.demo.jsonl` chứa 10 văn bản hư cấu. Chỉ dùng với chỉ mục test riêng. Tuyệt đối không công bố, nạp vào CMS thật hay đưa vào câu trả lời cho khách. Với chính sách thật, tạo tập mới theo phiên bản CMS và thay đổi kiểm tra kích thước có chủ đích trong bản sao của trình chấm.
- `baseline.mjs` là đối chứng đơn giản. Nhánh R dùng từ khóa không dấu, không xem state. Nhánh tài liệu xếp hạng theo số từ khác nhau trùng khớp sau khi bỏ một số từ thường gặp. Từ hai từ trùng trở lên thì quyết định có thể trả lời. Không sinh câu trả lời. Ngưỡng này chỉ phục vụ minh họa.
- `baseline.demo.jsonl` và `baseline.report.json` là kết quả thật của chương trình đối chứng ngoại tuyến đi kèm. Không có kết quả của GlowUp hay Bedrock trong hai tệp này.
- `test.mjs` kiểm tra trình chấm bằng dữ liệu có kiểm soát. Sáu bài kiểm tra này không đo năng lực của Agent.

## Giao diện đầu ra cần nối với backend

Mỗi dòng là một đối tượng JSON độc lập. Ví dụ định dạng dưới đây chỉ minh họa, không chép vào kết quả thực nghiệm.

```jsonl
{"id":"R01","status":"ok","action":"search_products","args":{"category":"serum","limit":2,"priceLt":300000}}
{"id":"R25","status":"ok","action":"check_stock","args":{"ref":"B","ml":30,"city":"DN"}}
{"id":"P01","status":"ok","top3":["F01","F02"],"abstain":false}
{"id":"U01","status":"ok","top3":[],"abstain":true}
{"id":"R02","status":"timeout"}
{"id":"P02","status":"error"}
```

Đối với R, lấy action cuối sau khi backend đã kiểm tra và điền trường từ ngữ cảnh. Đo thêm dự đoán ban đầu của model ở tệp trace riêng. Chuẩn hóa đầu ra của dịch vụ theo từ điển dưới đây trước khi chấm, không dựa vào đáp án để chọn cách chuẩn hóa.

| Trường | Quy ước |
|---|---|
| category | serum, sunscreen, cleanser, toner, lip_balm, moisturizer, makeup_remover |
| priceLt / priceLte / priceGte | Giá nguyên VND, lần lượt nhỏ hơn, không vượt quá, từ mức này trở lên |
| limit / ml | Số nguyên. ml là dung tích của biến thể, không phải ID |
| skin / exclude | oily, dry hoặc danh sách loại trừ, ví dụ ["fragrance"]. Trong tập mẫu “không mùi” được gán nhãn không hương liệu, cần rà lại ý nghĩa với dữ liệu thật |
| refs / ref | Hai mã theo thứ tự hiển thị hoặc một mã tạm. A chỉ có 30 ml, B có 15 và 30 ml |
| city | DN cho Đà Nẵng, HUE cho Huế |
| missing | product, products hoặc ml. Đây là trường ưu tiên cần hỏi trong bộ mẫu |

Bỏ các trường kỹ thuật như requestId trước khi so args. Không xóa điều kiện nghiệp vụ thêm sai. Chỉ chuẩn hóa trường tương đương. Nếu doanh nghiệp cho nhiều đáp án hợp lệ, ghi tiêu chí trước khi chạy, sửa nhãn và scorer có version riêng. Hành vi hỏi lại có thể có nhiều lời diễn đạt. Ở đây chấm quyết định và trường thiếu.

Với P/U, top3 là danh sách nguồn theo thứ tự thực sự truy xuất, tối đa ba mã khác nhau, có thể rỗng. abstain=true khi hệ thống chủ động báo thiếu căn cứ. Không biến timeout thành abstain. Có nguồn trong top 3 không chứng minh câu trả lời đúng. Chấm thủ công từng mệnh đề và nguồn trích thực sự ở bài kiểm tra riêng. Trong demo mỗi câu P có đúng một nguồn chuẩn nên Hit@3 bằng Recall@3 từng câu. Với nhiều nguồn liên quan phải tính lại Recall@3 theo tập nhãn.

## Đọc báo cáo

- routing chấm đúng loại hành động. exactActionArgs chỉ xuất hiện khi mọi dòng R thành công đều có args và có ít nhất một dòng thành công. Nếu thiếu, không suy ra độ đúng tham số. Hãy truyền {} cho trường hợp hệ thống thực sự không trích được tham số ở các lượt có status ok.
- hitAt3 đếm câu P có nguồn chuẩn trong top ba. answeredWithHit đếm trường hợp lấy được nguồn và quyết định trả lời. answered đếm câu P mà hệ thống quyết định trả lời dù đúng nguồn hay không. abstain đếm số câu U biết từ chối.
- misses chỉ ra ID cần xem lại. Quy đổi tỷ lệ bằng pass/total. Hạn chế của thước đo là không đánh giá nội dung câu trả lời, phân quyền, đồng thời, độ trễ hay kết quả nhiều lượt.
- Mã thoát 0 cho báo cáo đủ dòng xử lý được, kể cả khi điểm thấp. Mã 1 cho cấu trúc lỗi, trùng ID hoặc ID lạ. Mã 2 cho dòng bị thiếu, timeout, lỗi xử lý hoặc mã nguồn lạ. Dòng thiếu/lỗi không được điểm và vẫn nằm trong mẫu số. Mã nguồn lạ là cờ lỗi dữ liệu ngay cả nếu trong top 3 có một nguồn đúng. CI cần kiểm tra ngưỡng điểm riêng.

## Chẩn đoán mẫu

R25 và R27 đều là “30 ml nhé”. R25 đang chờ dung tích cho B ở Đà Nẵng. R27 không có hội thoại trước. Baseline chọn clarify cả hai. Để sửa, thử đưa vào trạng thái chờ đã xác minh, sau đó chạy cả cặp và các ca phiên hết hạn. Với U07, câu hỏi về VIP trùng từ với chính sách tích điểm. Tìm đúng chủ đề chưa chứng minh được chính sách nhân đôi điểm. Kiểm tra đoạn trích có trả lời được mệnh đề cụ thể không.

Đây là dữ liệu phát triển công khai cho người viết code. Tự tạo tập đánh giá độc lập, không paraphrase đơn giản rồi chia ngẫu nhiên từng lượt. Mọi biến thể cùng kịch bản nên ở cùng một tập.
