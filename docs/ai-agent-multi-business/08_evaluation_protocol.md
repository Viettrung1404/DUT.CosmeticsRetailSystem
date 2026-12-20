# M07 · Kết thúc pilot và bàn giao baseline G

**Nhánh được chọn là hoàn thiện G, demo và báo cáo.** Quyết định M06 vẫn là `INCONCLUSIVE`, ngân sách bổ sung bằng 0. Phần M07 mở rộng benchmark cho S và phần M08 chạy đánh giá xác nhận đều có trạng thái **không áp dụng**. M07 hoàn tất hồ sơ kết thúc pilot và bàn giao sang M09–M10. [Quyết định M06](07_pilot_report.md) · [Trạng thái](STATE.json)

## Phạm vi khóa và dữ liệu được giữ

| Hạng mục | Trạng thái |
|---|---|
| Code, prompt, config, scorer, fixture và trace development | Đã ghim hash theo chuỗi manifest M01–M07. M07 chỉ khóa hồ sơ để tái lập. |
| Protocol, model/revision và run matrix xác nhận | Chưa freeze. Matrix xác nhận không có hàng chạy. |
| Test mới của nghiên cứu đa nghiệp vụ | Chưa tạo hoặc tiếp nhận. Held-out và hiện vật khóa Phase 5 giữ nguyên. |
| Review | Fixture do agent soạn, có kiểm tra tự động và một lượt rà mã độc lập bằng agent ở M03. Có **0 phiếu người thật**, chưa có phân xử. |
| Nguồn lực M07 và M08 chính thức | **0 phiên agent mới, 0 request/token provider, 0 backend live, 0 đồng.** |

Chỉ số gốc được lưu để mô tả pilot là chênh lệch strict success **S−G**, ghép cặp theo family với trọng số bằng nhau. Sáu family, 12 cặp G/S đều hòa và đạt. Trên sáu biến thể thay đổi, F đạt 6/6 và cần thêm 30 adapter attempts so với G. Đây là kết quả replay development trên mock và fixture. Chưa đủ để kết luận tương đương trong vận hành, đánh giá model thật hoặc xác nhận kết quả trên test mới. [Checkpoint pilot](evidence/m06-six-family-pilot.json) · [Ma trận lưu trữ](m07-run-matrix.json)

Archive giữ code G/S/F, prompt trong `g_model.py`, H fit, config quota M06, schema claim, scorer, fixture công khai và fixture tham chiếu riêng cùng các trace. Các đầu vào thừa kế có hash qua manifest cha. Điều chỉnh sau này ảnh hưởng model, prompt, chính sách, scorer, fixture hoặc run matrix cần ID mới, lý do và phạm vi kết quả không còn áp dụng. Kết quả lịch sử tiếp tục gắn với version cũ. Lệnh kiểm M07 chỉ đọc và sử dụng lại bằng chứng đã có khi hash còn khớp. [Manifest M07](m07-manifest.json) · [Lệnh tái lập](RUNBOOK.md)

Gói luyện chấm M01 và phiếu trống tiếp tục dùng được cho người chấm khi có đợt review được giao. M07 không tạo bản test, không gửi phiếu và không nhận phiếu mới. Điều kiện human review cho đánh giá chính thức vẫn áp dụng. [Gói luyện chấm](review/README.md) · [Phiếu trống](review/ballot.csv)

## Điều kiện M08 và giới hạn

M08 chính thức **không đủ điều kiện chạy** trong nhánh hiện tại. Nếu có một quyết định GO mới và nguồn lực tương ứng trong tương lai, lập protocol và freeze riêng trước khi dùng test. Cần xác minh model/revision và quota miễn phí, khóa code/prompt/scorer/fixture/matrix, tách họ tình huống, đối chiếu reference và các phản ví dụ, rồi hoàn tất hai review người thật độc lập cùng phân xử theo M01. Khi một điều kiện còn thiếu, phần đánh giá chính thức vẫn chờ điều kiện đó.

Quota model thật, human review và parity NestJS trên môi trường thử là ba việc riêng. Chúng không chặn việc trình diễn trace G mock trên fixture. Bằng chứng NestJS thử và kết quả model thật sẽ cần gắn nhãn riêng nếu được xác minh ở bước tiếp theo.

## M09 · Chuẩn bị demo G

Bộ demo dùng G của M05 với H và cache theo binding. Tất cả ví dụ dưới đây chỉ đúng trên snapshot fixture đã lưu. File ma trận ghim từng cell và tiêu chí kiểm claim/quan sát. Lệnh `--show-demo` xuất lời khách và đáp án đã lưu, không gọi agent mới.

| Ca | Điểm trình diễn và tiêu chí nghiệm thu |
|---|---|
| D1 | Đổi chai 30 ml sang 50 ml tại A. Claim cuối ghi còn 6 chai. Trace có một lần availability sau đổi và dùng lại detail cấp product. |
| B2 | Nâng ngân sách lên 500.000 đồng, giữ nguyên giỏ. Đáp án là tiền hàng 320.000 đồng, trong ngân sách. Chỉ có một preview và không preview lại sau đổi. |
| P2 | Giữ đơn đang giao, đổi sang dòng 50 ml đủ điều kiện trả. Trace dùng một payload eligibility cho cả hai dòng. |
| D2 | Đổi sang B, nguồn không trả dòng tồn. Câu trả lời ghi chưa xác nhận và giữ lý do `store_not_returned`. |
| P1 | Hỏi dung tích của dòng cần kiểm. Khi đổi sang đơn tuần trước, truy vấn lại tracking và eligibility đúng đơn. Đáp án cuối ghi đơn đã giao, dòng 30 ml đủ điều kiện trả. |

M09 có thể nghiệm thu theo ma trận này trên fixture trước. Kiểm thêm trên NestJS chỉ khi runner health xác thực đúng DB thử và quyền truy cập, theo hướng dẫn hiện có. Giữ trace của từng môi trường và ghi rõ mức nào đã chạy. [Ma trận và assertion demo](m07-run-matrix.json) · [Handoff backend thử](../ai-agent/03-baseline/backend-test-environment/05_ai_agent_integration_handoff.md)

## M10 · Chuẩn bị báo cáo và bàn giao

- Dùng mô tả hợp đồng adapter M02 và ba chuỗi demo để trình bày ứng dụng.
- Báo kết quả Phase 5C–5D như thí nghiệm tiền đề về thứ tự xác minh giỏ. Giữ kết quả M06 là pilot câu hỏi về phạm vi thực thể trên development.
- Báo đủ 12 cặp hòa, chi phí kiểm support của S và số lượt tool F dùng thêm. Giữ hai plan lỗi và tám snapshot control thành bằng chứng chẩn đoán riêng.
- Bàn giao manifest, checkpoint M06, trace G và lệnh kiểm M07. Trình bày giá trị học thuật qua thiết kế đối chứng, cách ghép cùng tình huống và giới hạn kết luận. [Kết quả M06](07_pilot_report.md) · [Replay M05](evidence/m05-replay-traces.json)

