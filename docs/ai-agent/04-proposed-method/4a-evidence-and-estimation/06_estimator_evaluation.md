# Đánh giá trên validation development

Train có 6.234 action rows từ 32 families, 1.677 dương (26,9%). Validation có 2.685 rows từ 15 families, 699 dương (26,0%). Tổng 17 ca gốc và 36 ca mở rộng có action rows. 5.954 trong 8.919 rows đến từ generator bổ sung. Một family có thể sinh nhiều reads và nhiều pre-states.

| Model | Brier | Log loss | Avg. precision | Precision @0,5 | Recall @0,5 | Brier theo family | ns/inference | Bytes compact |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| M0 | 0,1926 | 0,5736 | 0,2603 | N/A | 0,0000 | 0,1797 | 181 | 26 |
| M1 | 0,1757 | 0,5317 | 0,4208 | 0,4910 | 0,5451 | 0,1756 | 1.112 | 417 |
| M2 | 0,1681 | 0,5132 | 0,5158 | 0,6088 | 0,4363 | 0,1622 | 15.143 | 1.902 |

Suy luận đo một lượt trên 2.685 Features đã parse bằng Python 3.14.2 trong checkout Windows. Compact bytes đo payload JSON riêng của mỗi phương pháp. Artifact tích hợp JSON có 2.671 bytes. Evaluation JSON cung cấp calibration curve theo bin rộng 0,1, với n, mean predicted và observed frequency. Average precision dùng tổng precision theo mức tăng recall ở mỗi ngưỡng xác suất, gộp các giá trị hòa.

| Nhóm | Rows | Dương | Brier M0 | Brier M1 | Brier M2 |
|---|---:|---:|---:|---:|---:|
| Directory | 227 | 27 | 0,1273 | 0,1046 | 0,1076 |
| Detail | 658 | 104 | 0,1454 | 0,1347 | 0,1307 |
| Ingredients | 187 | 46 | 0,1860 | 0,1860 | 0,1905 |
| Preview | 776 | 381 | 0,2992 | 0,2647 | 0,2427 |
| Stock | 837 | 141 | 0,1502 | 0,1423 | 0,1397 |
| UNKNOWN ≥ 50% | 2.510 | 613 | 0,1852 | 0,1658 | 0,1593 |
| UNKNOWN < 50% | 175 | 86 | 0,2994 | 0,3173 | 0,2943 |
| Corpus gốc | 701 | 98 | 0,1370 | 0,1681 | 0,1433 |
| Corpus bổ sung | 1.984 | 601 | 0,2123 | 0,1783 | 0,1768 |

M2 giảm Brier pooled khoảng 0,0076 so M1 và cải thiện family-macro. M2 có hệ số lớn nhất theo trị tuyệt đối ở preview (+1,179, bỏ intercept), stock (−0,527) và detail (−0,490) sau encoding. Các hệ số có tương quan do operation, cost và observation coverage cùng thay đổi, nên chỉ dùng để mô tả model. M0 có Brier thấp nhất trên 701 rows của corpus gốc. M2 giảm recall ở ngưỡng 0,5 so M1 và Brier của ingredients tăng nhẹ.

M1 là default đề xuất cho nghiên cứu tiếp theo vì nhỏ, dễ giải thích và ít linh hoạt hơn trên 15 validation families. Giữ M0 làm statistical control và M2 làm phương án sensitivity đã fit. Validation này không đo distribution khách hàng hoặc policy-level cost, shopping success, superiority hay non-inferiority. [Evaluation, curves và breakdown](artifacts/evaluation.json) · [Coefficients](artifacts/model.json)
