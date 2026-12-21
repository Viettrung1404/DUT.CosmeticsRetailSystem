# Phase 04 · Hợp nhất RRF

**PASS cho replay development.** Backend truy xuất song song bằng Promise.all. Replay dùng đầu vào cố định. Đã kiểm tra hai lần cho từng tổ hợp trên 100 câu dev, thứ tự giống nhau và không trùng ID. Chưa đo lại độ trễ trên hạ tầng đích.

[Đợt đầu](original-sweep.json) chỉ có đủ nhãn cho 7/36 cấu hình M3 và 5/36 cấu hình M5. [13 nhãn bổ sung](supplement.json) do AI chấm riêng, chưa có người duyệt. Không sửa bộ Phase 02. [Đợt bổ sung](sweep.json) có đủ Top 10 của 36/36 cấu hình mỗi phương pháp. Tính lại cả mặc định trên cùng pool mở rộng.

| Phương pháp | Mặc định k=60, K=50, 1:1 | NDCG@10 cao nhất | k | K | Từ khóa / vector |
|---|---:|---:|---:|---:|---:|
| M3 | 0,7879 | 0,7952 | 60 | 100 | 1 / 2 |
| M5 | 0,9182 | 0,9265 | 30 | 100 | 1 / 2 |

Đây là kết quả thăm dò trên dev. Giữ mặc định vì chưa xác minh mức tăng trên tập giữ lại và độ trễ khi tăng số ứng viên. Trọng số khác 1:1 chỉ thử trong replay. Thử thêm Top 5, 10 và 20 của reranker riêng. Top 20 thiếu điểm cho 95 câu M4 và 61 câu M6 nên để trống.

```powershell
$d = 'search-research/runs/budget-dev-v1/adjudicated-v1'
$p = 'docs/intelligent-product-search/phases/phase-04'
node search-research/sweep.cjs $d
node search-research/sweep.cjs $d $p "$p/supplement.json"
```
