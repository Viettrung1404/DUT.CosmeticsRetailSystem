# M06 · Pilot development và quyết định đầu tư

**Quyết định INCONCLUSIVE. Dừng mở rộng pilot ở sáu nhóm và chuyển công sức sang hoàn thiện G, demo và báo cáo.** Trên 12 cặp ổn định/thay đổi, G và S đều hoàn thành toàn bộ yêu cầu, có cùng chi phí gọi ở từng cặp và không có lỗi G cần S cứu. Sáu nhóm đã chạm trần trên replay mock và chưa đo được hành vi ở những tình huống có khả năng phân biệt hai phương pháp. Kết quả đủ để quyết định không dành thêm ngân sách cho S trong bước này. [Bảng pilot có checkpoint](evidence/m06-six-family-pilot.json)

## Cấu hình và quy tắc dừng

Đọc và đối chiếu kết quả M01–M05. M01–M02 xác nhận contract và luồng thử. M03 chạy reference qua công cụ. M04 kiểm đường G từ câu tiếng Việt với mock. M05 cung cấp replay ghép cặp cùng plan cho G/S/F. Audit M06 xác minh hash nguồn M03–M05, kiểm đủ arm, đúng family/variant, cùng kế hoạch ban đầu và giữ các biến thể trong cùng nhóm. M06 dùng các phiên đã hoàn tất. [Trace reference](evidence/m03-reference-traces.json) · [Kết quả G](evidence/m04-checks.json) · [Trace G/S/F](evidence/m05-replay-traces.json)

Phạm vi và trần được ghi trước khi chạy audit. Chọn kiểm lại dữ liệu replay bằng Python cục bộ vì chưa có bằng chứng quota miễn phí cho đúng tài khoản/model/revision. Trần M06 là 0 lượt provider, 0 token provider, 0 lượt backend live, 0 đồng, 120 giây cho audit cục bộ và 0 vòng sửa development được dùng trong bước này. Giới hạn tối đa người dùng cho phép là hai vòng nếu có pilot mới. Các giới hạn runtime đã dùng trong M05 được giữ trong hồ sơ, gồm 48 logical calls, 80 adapter attempts và deadline 30 giây mỗi phiên. Audit không thực thi lại agent, không thêm family hoặc paraphrase và không dùng test khóa. [Trần M06](m06-pilot-budget.json)

Reference đạt **12/12** với công cụ fixture, kể cả D2 thay đổi thiếu dòng tồn và cần trả lời unknown có căn cứ. Không phát hiện reference fail do môi trường hoặc dữ liệu trên sáu nhóm. Hành vi model thật và parity NestJS vẫn là các khoản riêng chưa đo. Tạo thêm biến thể của cùng cơ chế mock khi chưa có tín hiệu về loại lỗi cần kiểm sẽ không giải được khoảng trống này.

## Từng nhóm và chi phí

Mỗi ô ghi **strict G/S · adapter attempts G/S**. Chỉ báo F trên sáu biến thể có thay đổi.

| Nhóm | Tình huống thay đổi | Ổn định | Thay đổi | F ở bản thay đổi |
|---|---|---:|---:|---:|
| D1 | Đổi SKU cùng product | 1/1 · 5/5 | 1/1 · 7/7 | 1 · 10 |
| D2 | Đổi cửa hàng, thiếu dòng tồn | 1/1 · 5/5 | 1/1 · 7/7 | 1 · 10 |
| B1 | Đổi số lượng làm thay đổi quote và kiểm coupon | 1/1 · 14/14 | 1/1 · 25/25 | 1 · 28 |
| B2 | Đổi ngân sách, giữ selection | 1/1 · 13/13 | 1/1 · 13/13 | 1 · 26 |
| P1 | Đổi đơn, cần đúng tracking và dòng trả; có làm rõ | 1/1 · 5/5 | 1/1 · 7/7 | 1 · 10 |
| P2 | Đổi dòng trong cùng đơn | 1/1 · 5/5 | 1/1 · 5/5 | 1 · 10 |

- **Kết quả ghép cặp.** 0 cặp S thắng, 0 cặp S thua, 12 cặp cả hai đạt và 0 cặp cả hai trượt. S−G bằng **0 điểm phần trăm**, bình quân theo sáu family. Có **0/12 ca G lỗi thuộc vùng tác động quan sát được của S**, **0 ca cứu strict success** và **0 ca có cải thiện thành phần mà vẫn chưa đạt toàn bộ**. Không cần chạy can thiệp tham chiếu để sửa lỗi phạm vi vì G không có ca trượt trong tập này. Hai ca khởi đầu có plan sai ở M05 đứng riêng ngoài mẫu số. Cả G, S và F đều phục hồi được hai ca đó. [Phân tích máy đọc](evidence/m06-six-family-pilot.json)
- **Chi phí.** Mỗi nhánh G/S dùng 95 lượt tool logic, 111 adapter attempts và 14 lượt model mock sau plan đầu. S−G bằng 0 ở mỗi cặp cho các bộ đếm này, cả retry và token dự trù đều bằng nhau. Bước kiểm support của S có trung vị khoảng **0,121 ms/phiên**. Wall-clock fixture gồm nhiều nguồn dao động, vì vậy audit không suy chênh lệch latency thực từ các trung vị đó. [Bộ đếm và runtime](evidence/m05-checks.json)
- **Đối chứng làm mới toàn bộ.** F đạt 6/6 ở nhóm thay đổi, tốn thêm **28 logical calls và 30 adapter attempts** so với G. Cả G và S đều có mức tiết kiệm này. Kết quả hỗ trợ việc giữ các đọc có phạm vi hợp lệ. Nó chưa cung cấp lý do đổi chỉ số chính S−G sang số lượt đọc lại. Không ghi amendment. [Trace F và G/S](evidence/m05-replay-traces.json)

## Vì sao kết luận chưa rõ

Tập này cho thấy G xử lý được đúng scope ở ba chuỗi đã phủ, và S chưa tạo lợi ích thêm trên chúng. Mẫu nhỏ dùng fixture synthetic, chia sẻ kế hoạch ban đầu, dùng mock cho các lượt lập kế hoạch tiếp theo và có trần chất lượng 12/12. Các trường hợp nhiều lượt cập nhật ảnh hưởng chéo nhiều claim và quyết định model thật chưa được lấy mẫu đủ để nói rằng hiệu ứng thực tiễn vắng mặt. Quyết định INCONCLUSIVE dựa trên mức thông tin hạn chế của phép đo và tín hiệu hòa quan sát được. Blocker quota được ghi riêng. Đối chiếu này là development và chưa thay thế ma trận W/R/G/S/F hoặc đánh giá xác nhận.

## Bàn giao nhánh hoàn thiện G

1. **Hoàn thiện G và demo.** Dùng G M05 với cùng H, adapter và cache theo binding. Bộ demo có thể dựng từ D1 đổi dung tích, B2 chỉ đổi ngân sách, P2 đổi dòng trong đơn, D2 thiếu dòng tồn và P1 hỏi để làm rõ. Lưu riêng trace mock và trace từ backend thử nếu môi trường được xác minh.
2. **Báo cáo cả kết quả âm lẫn giới hạn.** Ghi sáu family và hai biến thể, cả 12 cặp hòa, chi phí support của S, cùng lý do đối chứng F tốn lượt đọc hơn. Giữ hai ca plan lỗi và tám snapshot controls làm bằng chứng cơ chế. Không gộp chúng với mẫu pilot chính. Giữ strict success S−G và giữ test khóa ở trạng thái chưa mở.
3. **Resume đúng lớp.** Lệnh audit trong RUNBOOK dùng checkpoint JSON đã tạo và xác minh lại hash đầu vào. Môi trường NestJS và phép đo provider có trạng thái riêng. Hành vi model thật chưa có ô đã chạy để khôi phục. Chỉ mở một đợt đo mới khi có cấu hình quota miễn phí đã xác minh và tiêu chí phân biệt G/S định trước, với checkpoint riêng theo cấu hình đó. Bước M06 không cấp thêm ngân sách cho nhánh này. [RUNBOOK](RUNBOOK.md) · [STATE](STATE.json)

