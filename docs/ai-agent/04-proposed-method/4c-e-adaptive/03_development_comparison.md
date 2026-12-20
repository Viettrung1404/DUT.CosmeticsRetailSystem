# Development comparison và ablation

500 lượt trên 25 ca thuộc 24 families. Mỗi arm/cap có 23 task-level ca và 2 ca protocol. Verified coverage dùng mẫu số 13 giỏ khả thi tại T1. Mẫu độc lập của CI task-level là 22 families mỗi cap. Family có nhiều ca được trung bình trước khi bootstrap. Khoảng 95% dưới đây là mô tả development, lấy 2.000 mẫu bootstrap với seed 31. Các cap được báo riêng. Trong 24 families có 10 trùng train 4A, 5 trùng validation 4A và 9 không sinh calibration rows. Kết quả theo từng family có trong contrasts, cùng nhãn overlap ở từng ca. [Manifest](artifacts/manifest.json) · [Contrasts](artifacts/contrasts.json)

| Cap | Arm | Modeled attempts | Task success | Verified coverage | False-verified |
|---:|---|---:|---:|---:|---:|
| 7 | A | 92 | 10/23 | 1/13 | 0/1 |
| 7 | F | 92 | 10/23 | 1/13 | 0/1 |
| 7 | H | 92 | 10/23 | 1/13 | 0/1 |
| 7 | E-static | 95 | 10/23 | 1/13 | 0/1 |
| 7 | E-adaptive | 95 | 10/23 | 1/13 | 0/1 |
| 10 | A | 153 | 15/23 | 4/13 | 0/4 |
| 10 | F | 159 | 16/23 | 5/13 | 0/5 |
| 10 | H | 159 | 16/23 | 5/13 | 0/5 |
| 10 | E-static | 160 | 14/23 | 3/13 | 0/3 |
| 10 | E-adaptive | 160 | 14/23 | 3/13 | 0/3 |
| 14 | A | 189 | 17/23 | 6/13 | 0/6 |
| 14 | F | 207 | 19/23 | 8/13 | 0/8 |
| 14 | H | 207 | 19/23 | 8/13 | 0/8 |
| 14 | E-static | 217 | 18/23 | 7/13 | 0/7 |
| 14 | E-adaptive | 216 | 18/23 | 7/13 | 0/7 |
| 100 | A | 238 | 21/23 | 10/13 | 0/10 |
| 100 | F | 224 | 21/23 | 10/13 | 0/10 |
| 100 | H | 223 | 21/23 | 10/13 | 0/10 |
| 100 | E-static | 243 | 21/23 | 10/13 | 0/10 |
| 100 | E-adaptive | 240 | 21/23 | 10/13 | 0/10 |

Mỗi arm/cap có 23/23 trạng thái hợp lệ về thủ tục và 2/2 protocol cases đạt. Các giỏ verified đều có final admission hợp lệ. Scorecard có expected status confusion, reasons, coverage trên toàn bộ basket tasks, và attempts/success tính cả ca thất bại. [Scorecard đầy đủ](artifacts/scorecard.json)

| Cap | H − adaptive, attempts mỗi family [95%] | Static − adaptive, attempts mỗi family [95%] |
|---:|---:|---:|
| 7 | −0,136 [−0,273; 0] | 0 [0; 0] |
| 10 | −0,159 [−0,773; 0,409] | 0 [0; 0] |
| 14 | −0,364 [−0,909; 0,045] | 0,045 [0; 0,136] |
| 100 | −0,727 [−2,045; 0,136] | 0,136 [0; 0,409] |

Chênh lệch success theo family giữa adaptive và H là 0, −0,068, −0,045, 0 theo cap. Các CI tương ứng là [0; 0], [−0,182; 0], [−0,136; 0] và [0; 0]. E-static và E-adaptive hòa task success ở tất cả các cặp đã chạy. Khoảng suy biến [0; 0] mô tả các family được chạy cùng kết quả trong slice đó.

- So H, E-adaptive tốn thêm attempts ở cả ba cap chính và kém task success ở cap 10/14. U11/cap 14 mất 18 attempts và dừng budget, trong khi H verified với 14. Ở cap 100, U11 là ca duy nhất có cost khác giữa hai E arm. Adaptive tiết kiệm 3 attempts so static, vẫn tốn thêm 13 so H. U06/cap 100 tiết kiệm 2 so H và cùng verified. U07 hòa, vì cả hai kết thúc optional sau cùng một detail.
- 32/200 quyết định adaptive đổi thứ tự trên tập action còn chung. Hiệu ứng cost so static tập trung vào U11 tại cap 14 và 100, với mức giảm tương ứng 1 và 3 attempts. Sự thay đổi thứ tự trên trace vì vậy thường không chuyển thành khác biệt outcome.
- M1 4A có Brier 0,1757 pooled và 0,1681 trên validation slice corpus gốc, trong khi M0 ở slice gốc là 0,1370. M1 chỉ đổi xác suất theo operation/completeness; thay đổi về số giỏ thường tác động qua shared weight. Nhiều ca có ít optional reads hoặc final reserve chiếm phần lớn ngân sách, nên ít cơ hội dùng điểm mới. Giữ artifact và tham số đã khóa xuyên suốt block. [Calibration 4A](../4a-evidence-and-estimation/06_estimator_evaluation.md)
- Kết quả âm so H và thay đổi nhỏ so static là bằng chứng development synthetic. Held-out chưa mở. Hiệu lực trên dữ liệu thật, lợi ích thực dụng và non-inferiority còn chưa được xác lập. [Kết quả từng cặp](artifacts/contrasts.json)
