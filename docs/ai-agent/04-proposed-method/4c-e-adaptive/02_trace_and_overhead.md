# Đọc trace và đo overhead

Mỗi adaptive decision ghi `pre_state_hash` từ observation state đã serialize, feature/model version, tất cả offered candidates, score thành phần, conditional support, action được chọn và reasonCode. Với action còn ở hai lượt liên tiếp, trace có `previous_score`, `S0_score`, số điểm đổi, và cờ `shared_order_changed`. Cờ chỉ xét thứ tự tương đối của các action xuất hiện ở cả hai lượt. Việc một action được mở prerequisite hoặc bị loại không tự tính là đảo thứ tự. Receipt ghi logical capacity, adapter attempts và final reserve trước/sau, observed evidence và code nguồn. Artifact lưu hash và score của S0 cho hai arm để audit parity. [Raw trace](artifacts/runs.jsonl.gz) · [Manifest](artifacts/manifest.json)

## Ví dụ synthetic kiểm cơ chế

| Ca | Bằng chứng quan sát | Ảnh hưởng đến quyết định |
|---|---|---|
| U06, cap 100 | E-adaptive đọc D1 ingredients ở T1. Response hợp lệ cho biết có chất cần tránh, làm hai giỏ rời frontier. | R1 ingredients vẫn eligible, nhưng shared basket count giảm 2 → 1. Xác suất M1 giữ nguyên, trọng số giảm và score đổi 0,33582 → 0,26866. Preview kế tiếp vượt R1 ingredients. E-static giữ điểm S0. Cả hai arm trả giỏ verified với 20 modeled attempts. |
| U07, cap 7 | Có hai offers trong lần chọn duy nhất. Detail R2 làm giỏ duy nhất đủ điều kiện final. | Hai arm cùng chọn detail và dừng phần optional sau một quyết định, cùng 9 modeled attempts. Rank wall-clock cục bộ của quyết định là 3,4 µs E-static và 73,2 µs E-adaptive ở lượt lưu. Một phép đo riêng lẻ không dùng để ước lượng latency sản xuất. |
| U21, cap 14 | Optional preview trả 504. | Receipt giữ code 504, charge attempt đã thực hiện, không lặp lại preview cùng key/tick. Sau hai stock checks, E-adaptive dừng unavailable. |
| Fallback control trong test | Bỏ conditional bucket stock khỏi bản sao in-memory của artifact. | Adaptive vẫn ước lượng bằng operation prior và ghi conditional support = 0. Control khác dùng late key hoặc xác suất NaN để xác nhận score 0. Artifact chính giữ nguyên. |

## Chi phí xếp hạng

| Cap | Quyết định adaptive | Đổi thứ tự trên tập còn chung | p50 E-static µs | p50 E-adaptive µs | p95 E-adaptive µs |
|---:|---:|---:|---:|---:|---:|
| 7 | 20 | 4 | 9,0 | 481,4 | 624,0 |
| 10 | 48 | 8 | 8,2 | 504,7 | 1.117,4 |
| 14 | 65 | 10 | 8,8 | 371,0 | 681,3 |
| 100 | 67 | 10 | 8,4 | 395,7 | 708,1 |

`decision_rank_ns` đo wall-clock trong tiến trình Python quanh phần xếp hạng. Adaptive gồm trích features, inference, dữ liệu giải thích cho từng offer và sort. Phép đo này không gồm hash/log sau sort hoặc dispatch. `algorithm_runtime_ns` và percentile thuật toán hiện có bao gồm executor và instrumentation, trừ thời gian simulator transport được runner đo riêng. `init_rank_ns` đo khởi tạo chung ở S0. Không quy đổi các số này thành network latency. 

Qua 200 adaptive decisions với 1.543 offers cộng dồn ở bốn cap, 1.543/1.543 offers có conditional bucket và 0/1.543 có support dưới 8 training rows. Không có late fallback, prior-only fallback hoặc invalid estimate trong matrix. Các offer lặp theo fixture/cap có tương quan. Số support cao trên synthetic không xác nhận calibration ngoài phân bố này. [Scorecard](artifacts/scorecard.json) · [Tests](../../../../ai-service/tests/test_phase4c.py)
