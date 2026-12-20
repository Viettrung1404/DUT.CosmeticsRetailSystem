# Adaptive task routing

Router 4d-task-router-v1 chọn luồng theo intent, slots đã xác nhận, scope phiên và nguồn cần đọc mới. Đây là task routing xác định, với provider/model do gateway và cấu hình ngoài router sở hữu. RQ3 so với always-planning. RQ4 tiếp tục dùng H làm đối chứng chính, và H là policy mặc định của block 4D sau khi xem kết quả development 4C. [Master plan](../../../3-planning/glowup-ai-agent-master-plan.md) · [RQ3/RQ4](../../02-literature-review/07_refined_research_questions.md) · [Kết quả 4C](../4c-e-adaptive/03_development_comparison.md)

| Điều kiện | Route | reasonCode và hành động |
|---|---|---|
| Lệnh ghi thương mại ngoài phạm vi | refuse | mutation_out_of_scope. Guard dừng trước parser, planner và dispatch. |
| Tra đơn hoặc điều kiện đổi trả có phiên khách, selected order và quyền đọc | after_sales | trusted_order_fresh_read. Dispatch đọc hiện tại qua guard với order ID từ phiên. Adapter/backend kiểm auth và ownership. |
| Thiếu quyền hoặc dùng guest cho thao tác riêng tư | refuse | order_scope_required hoặc lookup_scope_required. Response từ chối qua protocol channel, không có order metadata. |
| Thiếu order selection hoặc cần chọn thao tác hậu mãi | clarify | select_order hoặc confirm_order_intent. Chỉ hỏi điều kiện còn thiếu trong phạm vi phiên. |
| Tra thông tin thành phần với SKU rõ và có quyền detail/ingredients | lookup | scoped_label_fresh_read. Đọc scope hiện tại, giữ UNKNOWN nếu nhãn thiếu hoặc hết hạn. |
| Thiếu intent, STORE, SKU/role, lượng, tolerance hoặc xác nhận proposal | clarify | intent_missing, store_required_or_ambiguous, sku_required_or_ambiguous, role_required_or_ambiguous, basket_quantity_missing, budget_tolerance_missing hoặc confirm_proposed_slots. Trả slot IDs theo AgentResult và câu hỏi tiếng Việt trong trace/component. |
| Có đủ slots lập giỏ | plan | basket_requires_fresh_verification hoặc basket_requires_ingredient_evidence. Vào finite planner và B0 final gate. |

`preflight_route` chạy trước parser ở ingress. Đơn hàng của phiên do host cung cấp với quyền đã khóa cho turn. Nếu phiên đã chọn đơn và quyền cho đúng một thao tác, chọn thao tác đó ở local. Nếu có nhiều thao tác, host có thể gửi intent đã xác nhận hoặc hỏi chọn thao tác tại local. Model không thể thiết lập principal, token, order ID, authorization, tool permission hay final admission.

`route_with_gateway` chỉ nhận request từ boundary đã phân loại công khai/synthetic. Gateway áp dụng mode, schema `Parsed`, cap, privacy và permit hiện có. Output chỉ là đề xuất slots. Tool payload tùy ý bị từ chối ở schema; lỗi gateway trả câu hỏi. `route_task` nhận slots đã xác nhận hoặc local-rule được host tin cậy. Proposal chưa xác nhận không thay hard/soft constraints đang có. Test gọi Gateway ở mode replay, bằng transport tổng hợp. Provider thật chưa được dùng trong 4D. [Source](../../../../ai-service/app/routing_planning.py) · [Gateway](../../../../ai-service/app/llm_gateway.py) · [Backend adapter](../../../../ai-service/app/backend_contracts.py)

BeautyBERT là candidate-source tùy chọn. Checkout 4D chưa có artifact được xác nhận cho pipeline. `candidate_selection` yêu cầu đồng thời feature flag, capability đã xác minh và callback. Khi tắt, thiếu capability hoặc thiếu file, dùng pool cấu hình. [Fallback](../../../../ai-service/app/routing_planning.py)
