# So sánh development

400 lượt ghép cặp trên 25 ca thuộc 24 families. Mỗi arm/cap có 23 ca task-level, 13 ca giỏ khả thi theo oracle T1, và 2 ca protocol. Mọi arm có cùng slots, C, world/fault schedule và acquisition T0. T0 tính 31 modeled attempts ở cap 7, 32 ở cap 10/14/100 cho từng arm. Block dùng M1 đã fit trong 4A. Manifest liệt kê 10 families trùng train, 5 trùng validation 4A và raw gắn nhãn từng family. Các cap và biến thể cùng họ là phép đo lặp. [Manifest](artifacts/manifest.json) · [Raw trace](artifacts/runs.jsonl.gz)

| Cap | Arm | Task success | Verified coverage | False-verified | Sim. attempts | Attempts / success |
|---:|---|---:|---:|---:|---:|---:|
| 7 | A | 10/23 | 1/13 | 0/1 | 92 | 9,20 |
| 7 | F | 10/23 | 1/13 | 0/1 | 92 | 9,20 |
| 7 | H | 10/23 | 1/13 | 0/1 | 92 | 9,20 |
| 7 | E-static | 10/23 | 1/13 | 0/1 | 95 | 9,50 |
| 10 | A | 15/23 | 4/13 | 0/4 | 153 | 10,20 |
| 10 | F | 16/23 | 5/13 | 0/5 | 159 | 9,94 |
| 10 | H | 16/23 | 5/13 | 0/5 | 159 | 9,94 |
| 10 | E-static | 14/23 | 3/13 | 0/3 | 160 | 11,43 |
| 14 | A | 17/23 | 6/13 | 0/6 | 189 | 11,12 |
| 14 | F | 19/23 | 8/13 | 0/8 | 207 | 10,89 |
| 14 | H | 19/23 | 8/13 | 0/8 | 207 | 10,89 |
| 14 | E-static | 18/23 | 7/13 | 0/7 | 217 | 12,06 |
| 100 | A | 21/23 | 10/13 | 0/10 | 238 | 11,33 |
| 100 | F | 21/23 | 10/13 | 0/10 | 224 | 10,67 |
| 100 | H | 21/23 | 10/13 | 0/10 | 223 | 10,62 |
| 100 | E-static | 21/23 | 10/13 | 0/10 | 243 | 11,57 |

Mọi arm ở từng cap đạt procedural validity 23/23 và protocol compliance 2/2. Giỏ verified đều qua final admission và được oracle xác nhận. Cost tính trên mọi task đủ điều kiện, gồm ca thất bại; protocol có accounting riêng trong raw. Scorecard ghi logical calls, status match/confusion, coverage toàn nhóm giỏ và trên ca khả thi, causes, runtime thuật toán p50/p95, retries, caches, attempts/tokens. Null biểu thị mẫu số 0. Lượt chạy có 0 late fallback được đưa vào danh sách, 0 được chọn và 0 action thiếu estimate. Fallback có regression test bằng action tổng hợp ngoài universe. [Scorecard](artifacts/scorecard.json)

## Các cặp với H

| Cap | E-static rẻ hơn / hòa / đắt hơn (25 ca) | Chênh task success |
|---:|---:|---:|
| 7 | 0 / 22 / 3 | 0 |
| 10 | 3 / 18 / 4 | −2 |
| 14 | 1 / 21 / 3 | −1 |
| 100 | 1 / 21 / 3 | 0 |

- Tốt hơn ở U06/cap 100. Hai arm đều verified và đạt goal. E-static tốn 20 attempts, H tốn 22. Trace có 3 preview T1 ở E-static và 4 ở H. Shared ingredient evidence loại giỏ, làm bớt một preview.
- Kém hơn ở U11/cap 14. H verified với 14 attempts. E-static thực hiện 19 attempts, gồm thêm hai preview T1 và một detail, rồi dừng vì reserve. Ở cap 100 cả hai verified, với 30 attempts cho E-static và 14 cho H.
- Hòa ở U07/cap 7. Cùng verified với 9 attempts và cùng chuỗi đọc T0/T1. U21/cap 14 cùng dừng unavailable khi nguồn preview lỗi, trong khi E-static còn đọc thêm hai stock trước khi dừng.
- U04 và U11/cap 10 cho thấy một ca tốn ít hơn có thể đi kèm trượt task. E-static dừng budget ở cả hai, H verified.

Kết quả development này chưa ủng hộ việc chọn E-static thay H. Việc A/F/H dùng lịch probe cũ và E-static xếp hạng các probe trong frontier là phần khác biệt của policy. So sánh E-static với E-adaptive ở 4C mới cô lập tác động cập nhật điểm. Dữ liệu synthetic, family overlap và số ca hạn chế hiệu lực suy rộng. [Cặp per-case](artifacts/paired-h-e-static.json) · [Raw trace và thứ tự](artifacts/runs.jsonl.gz)
