# M09 · Tích hợp và demo GlowUp

M09 đã nghiệm thu chat local ở hai cấu hình dữ liệu. Quyết định nghiên cứu vẫn là `INCONCLUSIVE`; G được dùng cho demo, với nhánh rollback `baseline`. Hành vi đầu-cuối với LLM thật chưa đo do chưa xác minh quota miễn phí. M09 dùng module tích hợp riêng và giữ nguyên benchmark đã ghim. [Kết quả pilot](07_pilot_report.md) · [Hồ sơ đánh giá](09_evaluation_results.md)

## Entrypoint và phạm vi

`ai-service/scripts/multi_business/chat_server.py` mở giao diện chat tại loopback. Repo chưa có entrypoint chat khách hàng sẵn trong FE/MB, nên giao diện demo nằm cùng AI service. Browser gửi câu tiếng Việt qua `POST /chat`; server tạo phiên riêng, giữ lựa chọn và slot cần làm rõ qua nhiều lượt, chuyển dữ kiện qua G, tool adapters, Workflow và H hiện có. Mock Gateway đi qua schema planner; từ vựng nhận dạng được giới hạn ở dữ liệu thử và một chuỗi nghiệp vụ đang hoạt động mỗi lượt. Có thể xem lần lượt cả ba chuỗi trong cùng phiên. M02 vẫn là nguồn về hỗ trợ binding đa mục tiêu của lớp nền. [Hợp đồng adapter](03_adapter_contracts.md)

| Cấu hình | Tầng ngôn ngữ | Dữ liệu |
|---|---|---|
| `--mode g --backend snapshot` | Planner mock, G có cache theo binding | Snapshot phát triển tại chỗ |
| `--mode g --backend contract` | Cùng đường mock, với tên fixture NestJS | NestJS, Postgres và Redis thử |
| `--mode baseline` | Luật fixture, G tạo lại executor mỗi lượt | Chọn snapshot hoặc NestJS thử qua cùng adapter |

Cổng contract xác minh runner, Compose `glowup-live-contract`, DB `glowup_readiness_test`, role `glowup_test`, schema `readiness_ai_contract_v1`, endpoint DB `127.0.0.1:55434` và API `127.0.0.1:3101`. Đây là đường lookup chỉ đọc, với preview/coupon là POST tính toán và tracking/eligibility chỉ trong phạm vi tài khoản A thử. Token được lấy nội bộ từ runner và chỉ giữ trong RAM. Chat lưu phiên trong RAM, tối đa 24 phiên, 12 lượt mỗi phiên và 15 phút. Quyền transport thử cũng hết sau 15 phút kể từ khởi động, nên cần khởi động lại cổng contract trước buổi demo dài hơn.

## Kết quả đã kiểm

| Đường đã chạy | Xác nhận |
|---|---|
| NestJS → search, detail, availability | Catalog suggest từ câu tiếng Việt qua mock. 30 ml → 50 ml cho tồn 10 → 5 ở cửa hàng A. Hai variant ID khác nhau, cùng product ID, store ID phản hồi khớp request. Chỉ một lần đọc detail cho sản phẩm đã chọn. |
| NestJS → H, preview, coupon | Một chai 30 ml với `CONTRACT-PUBLIC` có tiền hàng 90.000 đồng; quote có revision và variant ID khớp. Nâng ngân sách 80.000 → 120.000 đồng đổi kết luận từ vượt sang trong ngân sách, giữ cùng quote trong cửa sổ ngắn. |
| NestJS → tracking, eligibility | Chat hỏi dung tích trước khi kết luận. Sau câu “30 ml”, tracking và eligibility khớp order ID, line đúng variant và có `order_item_id`. Yêu cầu đơn B không dispatch endpoint riêng tư. |
| NestJS → thiếu dữ kiện tồn | `Contract Serum Partial` 30 ml tại A trả thiếu dữ kiện, chat báo chưa xác nhận. |
| Snapshot qua HTTP chat | Đổi 30 → 50 ml cho tồn 8 → 6, H xác minh 320.000 đồng với `DEMO15`, thay dòng 30 → 50 ml của cùng đơn dùng lại payload eligibility, báo thiếu dữ kiện tồn ở B. |
| Kiểm xác định | Transport fixture ném timeout được map thành `timeout` và báo lỗi chat. Rollback snapshot có 0 model calls. Cookie stale trả 409 và lượt kế tiếp mở được phiên mới. |
| Chrome/Playwright | Sáu thao tác trên mỗi backend. Đã kiểm gửi, trạng thái đang xử lý, giữ phiên, đổi SKU, hỏi và trả lời làm rõ, phản hồi thiếu dữ kiện và lỗi. Delay 300 ms chỉ dùng để kiểm UI đang xử lý. |

Smoke HTTP contract ghi 22 request nghiệp vụ đến NestJS. Số này nằm trong checkpoint smoke, ngoài request kiểm identity, browser smoke và kiểm tra thử ban đầu. Snapshot và kiểm lỗi có 0 HTTP backend. Toàn M09 có 0 lượt đến provider model. Test hồi quy Python ghi 144 passed, 17 cảnh báo deprecation từ LangSmith; Ruff kiểm module mới đạt. Dùng virtualenv của repo vì Python hệ thống thiếu LangGraph. Kiểm lại M07 xác nhận 107 file ghim và năm trace demo; M08 tái dùng bảng 12 cặp pilot. [Smoke HTTP](evidence/m09-integration-checks-v2.json) · [Smoke browser](evidence/m09-browser-checks.json)

## Ba kịch bản demo

Mở cổng 8766 ngay sau khi khởi động contract. Dùng một cửa sổ riêng cho mỗi kịch bản nếu cần tách ngữ cảnh. Cả ba dùng NestJS thật trên dữ liệu thử và planner mock.

1. **Đổi lựa chọn làm thay đổi căn cứ tồn.** Gửi “Tồn Contract Serum Full 30 ml tại cửa hàng A?” rồi “Đổi sang 50 ml.” Kết quả là 10 và 5. Lượt đầu dùng 4 HTTP; lượt sau dùng 2 HTTP cho đường availability, giữ detail còn áp dụng. Đây là hành vi G đã làm được.
2. **G đủ cho việc điều chỉnh quyết định mua.** Gửi “Tính tiền hàng một chai Contract Serum Full 30 ml ở A với mã CONTRACT-PUBLIC, kiểm tra mã, ngân sách 80000 đồng.” Tiếp theo “Nâng ngân sách lên 120000 đồng. Giữ nguyên giỏ.” Một quote 90.000 đồng, mã hợp lệ. Hai lượt dùng 10 rồi 0 HTTP trong smoke.
3. **Thiếu dữ kiện.** Gửi “Tồn Contract Serum Partial 30 ml tại cửa hàng A?” Trợ lý xác nhận sản phẩm và nói chưa xác nhận tồn, UI hiển thị hoàn tất một phần. Smoke ghi 1/2 mục tiêu và 4 HTTP. Có thể chạy phần kiểm timeout của lệnh smoke snapshot để minh họa mapping lỗi bằng fixture.

Để kiểm riêng chuỗi sau mua, gửi “Đơn CONTRACT-ORDER-A ở trạng thái nào và dòng Contract Serum Full có đủ điều kiện trả không?” rồi “30 ml”. Smoke đọc tracking và eligibility với hai HTTP sau lượt làm rõ.

## Vận hành và tái hiện

[RUNBOOK](RUNBOOK.md) ghi lệnh `run.cjs start/health`, hai lệnh khởi động Python, smoke HTTP, smoke Chrome, hồi quy và rollback. Lần khởi động contract đồng thời ban đầu lỗi ở subprocess kiểm môi trường. Khởi động riêng sau smoke rồi kiểm `/healthz` và Chrome đạt. Với buổi demo, đợi readiness trước khi mở cổng chat contract.

Server xuất JSON mỗi lượt gồm số mục tiêu yêu cầu/hoàn tất và tỷ lệ (null khi mẫu số 0), lỗi tool/nguồn thiếu, logical calls, attempts, HTTP, local model calls, token do mock báo, retry, latency, làm rõ và số observation mới thuộc các tool động đã dùng trước đó trong phiên. Chỉ số cuối tính cả lần đọc do đổi SKU. Scope cache được dựng lại tối đa sau 30 giây khi có lượt tiếp; “kiểm tra lại” yêu cầu chạy lại các nút động phù hợp. Transport NestJS có timeout 2 giây mỗi request, G có deadline mềm 25 giây, H có budget và deadline riêng. Smoke timeout xác minh mapping qua transport tiêm lỗi. Log vận hành chỉ gồm tổng số và trạng thái.

Đợt demo giữ thao tác đọc và tính toán thử. Wishlist, mua hàng, đăng nhập giao diện khách thật và deploy nằm ngoài đường demo. Các số M09 mô tả verification tích hợp với mock ngôn ngữ. Bảng kết quả nghiên cứu M08 vẫn giữ dữ liệu và nguồn gốc riêng.

