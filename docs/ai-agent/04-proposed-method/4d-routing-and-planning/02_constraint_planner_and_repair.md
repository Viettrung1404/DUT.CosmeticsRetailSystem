# Constraints và finite planner

## Chuẩn hóa và scope

Tái sử dụng `Parsed`, `HardConstraint`, `SoftConstraint`, `BudgetConstraint`, `Basket` và `AgentResult`. Chuẩn hóa identifier bằng NFC, trim và casefold để so với danh sách SKU, role và STORE công khai. Một spelling phải map đúng một ID. Giá, tolerance và quantity phải là số nguyên theo schema. Hard role/units/required SKU/avoid/coupon có nguồn từ slots đã xác nhận hoặc gold replay. Soft preference giữ riêng. `confirm_slots` chỉ merge fields do boundary xác nhận; proposal model không tự đổi điều kiện. Mức tiền chưa có chỉ là blocker khi user chọn ràng buộc cần bổ sung. APPROX thiếu tolerance cần hỏi trước khi lập giỏ.

| Operator | Phép kiểm giá whole-basket |
|---|---|
| LT | amount < budget |
| LE | amount ≤ budget |
| APPROX | abs(amount − budget) ≤ tolerance đã xác nhận |
| SOFT | chênh lệch là mục tiêu xếp hạng, không loại theo ngưỡng |

Quote dùng net merchandise VND, đúng basket, STORE, principal và coupon, với điểm bằng 0. Giá niêm yết không dùng để loại giỏ. U08 xác nhận giỏ coupon Z giá 350.000 VND đạt trần 360.000 VND dù giá fixture cùng giỏ không coupon cao hơn. Thiếu giá hoặc nhãn đúng scope cho UNKNOWN. Hard violation có chứng cứ thành VIOLATED. Key-INCI/nhãn một phần không chứng minh vắng chất. Chi tiết backend đã audit trả listed ingredients dạng partial_or_unknown. [Schema](../../../../ai-service/app/models.py) · [Adapter](../../../../ai-service/app/backend_contracts.py) · [Evidence state](../../../../ai-service/app/evidence_state.py)

## D, C và lời giải

`CandidatePool` nhận danh sách giỏ theo thứ tự retriever cấu hình. Lấy tối đa K giỏ. Block dùng K=4 giỏ toàn bộ. `prepare_plan` kiểm ID, store, unique basket identity và gắn coupon từ confirmed hard constraint. D là danh sách tổ hợp hữu hạn có `DomainDeclaration` do host cung cấp, với version, STORE và principal. D chỉ là miền đã khai báo trong scope đó. Evaluator giữ giá, tồn, nhãn, quyền sở hữu và snapshot ẩn. Với controlled gold pool, harness cấp cả D làm C qua cùng interface để kiểm solver.

B0 tái dùng enumeration và predicate check hiện có. Prune khi ràng buộc cấu trúc mâu thuẫn hoặc có witness đúng scope cho hard violation. Khi có soft objective, so lần lượt đơn vị đúng ưu tiên brand/SKU, độ gần ngân sách mềm, rồi quote thấp nhất nếu yêu cầu. Khi hòa, giữ thứ tự pool B0 gồm initial selection trước, rồi thứ tự lexical basket key sau ưu tiên SKU. Với ca không tối ưu mềm, solver có thể dừng ở giỏ khả thi đầu tiên sau gate. Trace ghi D nếu được khai báo, C, K, số đã xét, scope/provenance, trạng thái predicates, read trace và nguyên nhân dừng.

`no_match_within_candidates` cần chứng minh mọi giỏ trong C bị loại. `proven_infeasible_in_domain` cần C=D và declared domain version hợp lệ. Envelope trace gắn certificate với domain version và hash của scope, keys và constraints. Oracle độc lập đối chiếu witness trên từng key. Một C rỗng, UNKNOWN, fault hoặc hết budget dừng theo nguyên nhân tương ứng; chỉ đưa ra claim về miền đã kiểm. [Planner](../../../../ai-service/app/routing_planning.py) · [Solver B0](../../../../ai-service/app/deterministic.py) · [Oracle](../../../../ai-service/research/oracle.py)

## Verification và repair

`PlannerConfig.policy` hỗ trợ A/F/H/E-static/E-adaptive. Transport, ledger, source rules, TTL, final reserve và mandatory stock/preview đi qua executor chung. `Baseline.screen_repair(basket)` yêu cầu T1, final gate đã thất bại, basket thay thế nằm trong C và lượt repair chưa dùng. Hàm dùng stock read hiện có; VIOLATED loại giỏ, UNKNOWN không cấp lượt thay, SAT dùng một lượt repair và còn phải qua cùng final gate. Một lần sửa đã dùng chặn mọi lần sau. Solver vẫn giữ reserve callback hiện có. [Repair và final gate](../../../../ai-service/app/deterministic.py)

`TaskExecution.start(tick)` và `finish(tick)` là hai điểm vào cho host, được cấp read, begin_final, capacity và các callback ledger. `trace(result)` trả dữ liệu cùng scope/budget trước và sau. Host 4E sẽ quản lý phiên, confirmation/resume, stage transition và policy; simulator ở 4D chỉ dùng để chạy component. [Interface](../../../../ai-service/app/routing_planning.py)
