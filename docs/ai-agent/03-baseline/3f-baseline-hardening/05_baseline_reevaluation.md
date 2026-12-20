# Reevaluation trên development

Giữ 25 ca thuộc 24 family, cùng fixture và arms của 3E. A/F/H chạy tại cap logical 7/10/14/100. B0-rule, B0-LLM, B1 và B2 chạy với tool cap 14 và model attempts cap 2/5 theo block cũ. Cap 14 là tham chiếu, cap 100 chỉ dùng chẩn đoán. Tổng 500 lượt, dữ liệu model đều mock. [Manifest](results/manifest.json) · [Raw](results/raw.jsonl.gz) · [Before/after](results/before-after.json)

| Cap | Expected outcome A / F / H (trên 23) | Shopping A / F / H (trên 13) | Cost cũ A / F / H | Adapter hops mô phỏng v2 A / F / H |
|---:|---|---|---|---|
| 7 | 10 / 10 / 10 | 1 / 1 / 1 | 70 / 70 / 70 | 92 / 92 / 92 |
| 10 | 15 / 16 / 16 | 4 / 5 / 5 | 109 / 112 / 112 | 153 / 159 / 159 |
| 14 | 17 / 19 / 19 | 6 / 8 / 8 | 133 / 139 / 139 | 189 / 207 / 207 |
| 100 | 21 / 21 / 21 | 10 / 10 / 10 | 162 / 149 / 148 | 238 / 224 / 223 |

A/F/H giữ nguyên expected outcomes và logical calls. Cả ba có 0 false-verified trên các giỏ công bố ở các cap. Cost v1 trước đây quy 1 tool thành 1 hop. V2 quy stock/preview thành cặp directory + endpoint chính theo adapter 3D và các tool khác thành 1. Hai lần đọc trực tiếp có thể reuse khi policy cho phép. Directory nội bộ của stock/preview vẫn được tính riêng, vì adapter hiện xác minh STORE cho mỗi nghiệp vụ. Logical cap không đổi. Ledger giữ trần adapter 2×cap và reserve ràng buộc cả hai. Nested HTTP chưa có telemetry thì để null. [Cost model](../../../../ai-service/app/execution_contract.py) · [Ledger](../../../../ai-service/research/environment.py) · [Paired matrix](results/paired.json)

| Arm cap 2 (cap 5 cho cùng kết quả) | Expected outcome cũ → mới (/23) | Protocol cũ → mới (/2) | Logical calls mới | Adapter hops mô phỏng mới |
|---|---:|---:|---:|---:|
| B0-rule | 3 → 5 | 0 → 2 | 26 | 41 |
| B0-LLM mock | 4 → 6 | 0 → 2 | 26 | 41 |
| B1 mock | 3 → 5 | 0 → 2 | 19 | 27 |
| B2 mock | 3 → 5 | 0 → 2 | 33 | 55 |

Hai task lookup đúng chủ được route qua ngữ cảnh tin cậy. B1 và B2 đều Shopping 3/13 và 0 false-verified trên 3 giỏ công bố. B1 dùng 21 mock requests, B2 dùng 35, chưa có phép đo performance model thật. [Metrics](results/metrics.json) · [NLU và tool](results/mock_nlu_tools.json)

- **U06** còn 3 logical calls ở H/14. Evidence INCI/detail chưa đủ để chấp nhận giỏ trong quỹ tùy chọn, phải giữ phần final reserve. H/100 xác minh được giỏ.
- **U17** C thiếu giỏ thỏa ngân sách, D còn nghiệm. Hai witness pricing xác nhận C không có nghiệm. Expected outcome đạt; shopping/retrieval đều trượt.
- **U18** tồn T1 làm giỏ T0 mất khả thi, H/14 đã tiêu hết 14 lượt và không đủ mở lại quỹ sửa giỏ. H/100 phục hồi với một lần re-plan.
- **U20** fixture giới hạn còn 2 logical calls ở T1, giỏ hai SKU cần ít nhất 3; giữ dừng an toàn ở mọi cap.
- **U21** quote T1 nhận 504 từ simulator, thiếu quote xác minh nên dừng unavailable. [Traces theo ca](results/focus-cases.json)

Ở nhóm 17 giỏ, 11 có nhiều phép kiểm tùy chọn, 5 có reuse quan sát được, 16 có dependency directory bắt buộc và 1 có dependency tùy chọn, 3 có state drift liên quan, 5 có áp lực ngân sách. H và F tiếp tục hòa ở cap 7/10/14. Chênh lệch một lượt khi cap 100 chưa đủ để kết luận tiềm năng E-adaptive. Giữ nguyên cohort và H là đối chứng chính, F/A là đối chứng bổ sung. [Opportunity rows](results/opportunity.json)
