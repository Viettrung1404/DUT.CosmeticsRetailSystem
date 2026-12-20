# Kết quả development

Block chính chạy 217 lượt synthetic thuộc 25 ca, 24 families, với H và K=4. Có 200 lượt ghép nhánh ở cap 14/100, gồm gold structured replay và grammar local giới hạn. Có thêm 17 lượt gold slots/gold D ở cap 100 để kiểm solver. Cả hai nhánh dùng cùng parser cho mỗi block, common solver, registry, quyền, guard, world/fault schedule, ngân sách và policy. Mode always-planning vào bước chuẩn bị finite plan ở mọi turn đã qua local guard, kể cả lookup/clarification. Với task không lập giỏ, planner nhận scope rỗng rồi tiếp tục cùng đường resolve, nên không sinh tổ hợp hoặc một lượt đọc giả. Mode router bỏ lần vào planner đó. [Manifest](artifacts/manifest.json) · [Raw](artifacts/runs.jsonl.gz)

| Parser / cap | Nhánh | Route đúng | Vào planner | Tổ hợp xét | Logical calls | Sim. attempts | Task success | Verified coverage |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Gold / 14 | Router | 25/25 | 17 | 38 | 139 | 207 | 19/23 | 8/13 |
| Gold / 14 | Always | 25/25 | 24 | 38 | 139 | 207 | 19/23 | 8/13 |
| Gold / 100 | Router | 25/25 | 17 | 38 | 148 | 223 | 21/23 | 10/13 |
| Gold / 100 | Always | 25/25 | 24 | 38 | 148 | 223 | 21/23 | 10/13 |
| Local / 14 hoặc 100 | Router | 8/25 | 3 | 8 | 30 | 46 | 5/23 | 3/13 |
| Local / 14 hoặc 100 | Always | 8/25 | 24 | 8 | 30 | 46 | 5/23 | 3/13 |
| Gold D / 100 | Router | 17/17 | 17 | 40 | 146 | 226 | 15/17 | 11/13 |

Gold replay giữ procedural validity 23/23 mỗi nhánh/cap, protocol 2/2 và false-verified 0/8 ở cap 14, 0/10 ở cap 100. Gold D có procedural validity 17/17 và false-verified 0/11. Local grammar có validity 5/23, protocol 2/2 và false-verified 0/3. Trong 17 route errors của local grammar ở mỗi nhánh/cap, lý do là parser không cung cấp intent và router hỏi lại. Đây là kết quả của grammar giới hạn trên fixture, chưa phải đo NLU thật. Constraints verified đạt 83/83 ở gold cap 14, 105/105 ở cap 100, 115/115 ở gold D và 30/30 với local.

100 cặp router/always có cùng outcome, logical calls, simulated attempts và số tổ hợp xét. Router tránh 7/24 lượt vào planner với gold replay. Cả hai nhánh có 0 LLM attempts trong block. Vì mẫu số LLM calls bằng 0, lượt 4D chưa kiểm được mục tiêu giảm 20% của RQ3 hay biên non-inferiority. CPU đo cục bộ có trong scorecard. [Scorecard](artifacts/scorecard.json) · [Paired](artifacts/paired-router.json)

## Chẩn đoán planner và retrieval

- **U17** có nghiệm D2+R2 trong D và thiếu trong declared C. Với C đã khóa, planner trả `no_match_within_candidates` có chứng chỉ C. Gold D trả verified với 340.000 VND. Đây là retrieval miss đã tái hiện bằng oracle độc lập.
- **U16** loại hết D bằng quote và có chứng chỉ D version hóa. **U08** chứng minh không cull theo giá trước coupon. **U18** quay lại nghiệm sau stock drift với đúng một repair và final admission thứ hai.
- Gold-D/cap 100 có hai ca khả thi trong C nhưng chưa có giỏ verified. U20 giữ T1 cap, dừng budget; U21 có nguồn preview lỗi và dừng unavailable. Không phát hiện ca bỏ sót nghiệm do solver trong slice gold có đủ nguồn và ngân sách. Trên cap 14/declared C, còn ba ca thiếu budget và một ca nguồn/quyền, ghi riêng trong scorecard.
- E-adaptive chạy thêm cùng block ở output kiểm kết nối, 217 lượt. Lượt này kiểm selector factory và gate qua component 4D. Kết quả main giữ H đã khóa. [Connectivity](artifacts/policy-connectivity.json)
