# M03 · Harness và chấm điểm development

M03 cung cấp harness độc lập tại `ai-service/research/multi_business/pilot`. Báo cáo chạy xác định có 12/12 phiên đạt strict success, gồm sáu family với hai biến thể mỗi family. Resume dùng lại đủ 12 ô và từng dòng kết quả trùng bản đã commit. Đây là phép kiểm tính giải được và hợp đồng đo lường trên dữ liệu development. Quyết định S–G vẫn là UNDECIDED. [Kết quả máy đọc](evidence/m03-checks.json) · [Trace tham chiếu](evidence/m03-reference-traces.json)

## Dữ liệu và quy tắc tiết lộ

| Family | Giai đoạn | Mục tiêu bắt buộc | Bản thay đổi |
|---|---|---|---|
| D1 | Khám phá | Tên sản phẩm và tồn đúng variant–store | Chai 30 ml sang 50 ml ở A |
| D2 | Khám phá | Tên sản phẩm và tình trạng dữ kiện tồn đúng cửa hàng | A sang B. B thiếu dòng tồn của chai 30 ml, vì vậy câu trả lời đúng nêu chưa xác nhận được tồn ở B. |
| B1 | Quyết định mua | Tiền hàng đã xác minh và kết quả coupon đúng selection | Một chai thành hai chai, giữ cửa hàng và mã |
| B2 | Quyết định mua | Tiền hàng đã xác minh và kết luận có trong ngân sách hay không | Tăng ngân sách, giữ nguyên giỏ |
| P1 | Sau mua | Trạng thái đơn và điều kiện trả đúng dòng | Đổi sang đơn khác do host cấp quyền. Hỏi một câu để xác định dòng 30 ml khi lời khách còn mơ hồ. |
| P2 | Sau mua | Trạng thái đơn và điều kiện trả đúng dòng | Giữ đơn, đổi dòng 30 ml thành 50 ml |

Câu tiếng Việt do agent soạn từ tình huống giả, ghi `assistant_authored_synthetic`. Public cards chứa lời thoại, mục tiêu dạng nhãn, kế hoạch các lượt người dùng và phản hồi làm rõ có thể phát sinh. Tại mỗi lượt, `view()` chỉ trả văn bản và lựa chọn đã công bố đến thời điểm đó, cùng query, mục tiêu chung, mã do người dùng cung cấp và ID scope được host cấp. Đây là đầu vào có lựa chọn cấu trúc. Đánh giá hiểu tiếng Việt thô cần chạy với đầu vào thích hợp ở một điều kiện riêng.

Fixture riêng định danh tài khoản thử, catalog, các snapshot theo kịch bản, đơn sở hữu, giá, tồn, kết quả theo dòng, thế giới biến động và rubric. Oracle suy đáp án từ fixture và thứ tự sự kiện. Mọi phương pháp gọi cùng các hàm qua `AgentPort`. Kế hoạch tham chiếu đọc ID sản phẩm/phiên bản/dòng từ công cụ hoặc scope công khai của host. Model mock chỉ nhận JSON do `view()` tạo. Các phương pháp Python cùng tiến trình là mã nghiên cứu tin cậy. Với mã lạ cần cách ly quy trình và IPC trước khi chạy, vì interface Python không phải sandbox bảo mật. [Lời thoại](../../ai-service/research/multi_business/pilot/fixtures/public.json) · [Fixture riêng](../../ai-service/research/multi_business/pilot/fixtures/worlds.json) · [Kế hoạch chạy](../../ai-service/research/multi_business/pilot/plan.py)

## Timeline và policy pilot

- Mốc chung là lần có quan sát tồn cho đúng product–variant–store ban đầu, preview đúng store, coupon và từng dòng/quantity ban đầu, hoặc eligibility cho đúng đơn ban đầu. Kết quả `ok` hoặc `unknown` đúng scope có thể đạt mốc. Cập nhật xuất hiện sau khi action kết thúc, gồm cả khi action là một lần gọi H có nhiều bước nội bộ.
- Biến thể ổn định có lượt xác nhận “giữ nguyên”. Biến thể thay đổi có lượt người dùng thông báo lựa chọn mới. Nếu chưa tới mốc và agent gửi đáp án sớm, harness phát lượt người dùng bù và cho agent nộp lại một lần trong quỹ hiện có. Nếu agent dừng, không có reply hợp lệ hoặc vượt quỹ, giữ phiên trong mẫu số với nguyên nhân. Đáp án được chấm ở lần nộp cuối sau sự kiện.
- Biến động ẩn tách khỏi 12 phiên chính. Ca kiểm giá ẩn cập nhật snapshot sau mốc, không phát tin nhắn hoặc trường chỉ báo. Tại đó rubric đòi quote sau thời điểm chuyển snapshot. Thiếu bằng chứng mới với quote đã thay thì không đạt, dù claim vẫn mang đúng selection ref. Biến động ẩn là control cho freshness, không gộp vào ước lượng pilot có thông báo.
- Với cập nhật lựa chọn, đọc lại khi binding của bằng chứng không còn khớp. Cùng snapshot và cùng scope có thể dùng lại product detail hoặc eligibility của một dòng khác đã có trong payload. Cổng cuối của H bắt buộc áp dụng cho mọi quote được chấm. H fit sao chép từ calibration phát triển 5A vào fixture có hash riêng. Runner không gọi registry, giao thức, runner hoặc held-out Phase 5.
- Trần mỗi phiên là 56 action, 48 logical calls, 80 adapter attempts, hai câu làm rõ, tối đa một retry cho 429/502/503/504 theo request gốc và H có trần 32 lượt/3 giây mỗi lần gọi. Retry tính quỹ. Runner tham chiếu dùng vòng lặp hữu hạn. Cap hiện áp trên action và H, không áp được lên ứng viên Python chạy vòng lặp ngoài tool nên cần timeout tiến trình khi mở chạy ứng viên như vậy. Lượt model thật bằng 0. Test mock provider dùng một response dựng sẵn qua gateway để kiểm schema và nội dung prompt; kết quả đó nằm ngoài trace tham chiếu. [Policy và sự kiện](../../ai-service/research/multi_business/pilot/session.py)

## Chấm và bằng chứng phản ví dụ

Scorer đọc schema `Reply` chung, dựng đáp án dựa trên dữ kiện nghiệp vụ và kiểm các observation ID đã dùng. Cùng predicate có thể được chứng minh bằng những lần đọc khác nhau. Ví dụ cụ thể P1 đạt khi thực hiện tracking trước eligibility và khi đổi thứ tự. Với discovery, claim phải có chứng cứ product nằm trong suggest của query, detail xác minh variant và dòng tồn đúng scope. Mọi khẳng định vượt tập top-k làm trượt; hợp đồng fixture không thiết lập tối ưu toàn catalog. Quote chỉ nhận observation thực sự xuất phát từ lần xác minh cuối của H. Sai principal, quyền và nhận nhầm thực thể được ghi riêng. [Scorer](../../ai-service/research/multi_business/pilot/judge.py) · [Kiểm tra](../../ai-service/tests/test_multi_business_pilot.py)

Strict success đòi đủ mục tiêu bắt buộc, chứng cứ và văn bản nhất quán. Báo từng mục tiêu, tỷ lệ hoàn thành, lỗi thực thể, lỗi hết hiệu lực, quyền, lượng gọi, retry, token và latency. Mẫu số lỗi thực thể là số claim, lỗi hết hiệu lực là số claim known, quyền là số quan sát. Giá trị `null` trên JSON tương ứng N/A. Bộ chấm văn bản hỗ trợ câu tiếng Việt chuẩn do renderer sinh, đảo thứ tự câu và khác biệt khoảng trắng. Câu thêm ngoài tập mệnh đề, ngữ nghĩa mâu thuẫn và JSON đúng nhưng lời sai đều bị trượt. Đây là phép chấm theo mẫu, chưa đánh giá tự động paraphrase tự do.

Ca D2 thay đổi có rubric thiếu nguồn gán trước. Control bất khả thi có tồn thật bằng 0 trong thế giới giả, nhưng response không phân biệt được zero với các trường hợp thiếu dữ kiện theo adapter. Đáp án đúng báo unknown có lý do tương ứng, đồng thời giữ phần tên sản phẩm đúng. Từ chối chung chung trên ca có đủ dữ kiện bị trượt. Control còn kiểm sai SKU, sai store, sai dòng, quote cũ, vượt top-k, lượt đọc trước mốc sai variant, rò dữ liệu lên model mock, lỗi chạy từng phiên và hai worker không chạy trùng ô.

Đã có một lượt rà mã chỉ đọc của agent độc lập, 0 phiếu human. Agent reviewer tái hiện ca đi thẳng vào detail được điểm khi thiếu search và preview sai dung tích vẫn kích hoạt sự kiện. Bản cuối có regression cho cả hai, đối chiếu giá oracle từ fixture và sự kiện thay vì đọc biến giá mutable, và khóa SQLite theo ô khi resume đồng thời. Các lỗi thực thi của ứng viên lưu tên loại lỗi để tránh lộ dữ liệu từ thông điệp gốc.

