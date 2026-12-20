# API, response và tool mapping

## Interface

Host tạo `Session(owner, conversation, context)` từ phiên đã xác thực và `TaskInput` với slots/candidates đã kiểm. `AgentRuntime.start(session, request_id, task, reader)` và `resume(session, request_id, run, previous, challenge, plan_hash, answers, reader)` cung cấp Python integration boundary. `reader(ledger)` phải khớp store, principal, selected order, allowed tools, candidate keys và chính ledger của run. Runtime có thể cung cấp gateway đã được cấu hình và kiểm permit. Rule, replay và live adapter tách bằng các port. HTTP wrapper production còn ngoài phạm vi 4E.

| Status | Ý nghĩa trong response |
|---|---|
| verified | Lookup được đọc đúng scope hoặc giỏ đã qua final gate. Quantity, quote và ingredient scope có evidence links tương ứng. |
| needs_input | Thiếu một quyết định, trả câu hỏi, các field unresolved, và challenge/plan hash trong cửa sổ resume. |
| no_match_within_candidates | Toàn bộ C đã bị loại bằng scope chứng minh trong certificate. |
| proven_infeasible_in_domain | D đã khai báo đầy đủ, certificate kiểm các key và scope/version hash. |
| insufficient_evidence | Chưa đủ bằng chứng, sai scope hoặc quyền đọc bị từ chối. Từ chối ownership 403 được biểu diễn bằng reasonCode và không có order metadata. |
| budget_exhausted | Deadline/cap hoặc final reserve không đủ cho công việc đang cần. |
| unavailable | Dependency hoặc lifecycle không phục vụ được, gồm nguồn timeout/429 và request replay bị từ chối. |

RuntimeReply kèm reasonCode, scope C/D/K và proof binding, unresolved, cumulative budgetUsed và evidence links. Evidence ID gắn run trace ID và request ID, có basket hash, scope phiên, STORE, SKU, quantity, market/edition khi có, thời điểm agent quan sát và timestamp/version từ nguồn khi có. Các chứng chỉ quote dẫn evidence theo từng basket key. Audit được giữ qua callback trong tiến trình, endpoint tra cứu evidence theo ID chưa được triển khai.

## Registry và backend bridge

| Runtime operation | Backend contract / giới hạn |
|---|---|
| directory | STORE lookup theo ID, chặn warehouse/mismatch |
| detail | Public product detail theo product+slug do host bind, kiểm variant/SKU |
| stock | Availability của product/variant tại đúng STORE. Thiếu dòng hoặc zero chưa phân biệt nguyên nhân về UNKNOWN |
| preview | Customer-scoped preview với exact variant quantities, STORE/coupon, usePoints=0, dùng net merchandise VND |
| ingredients | Wire payload hiện chỉ có listed ingredients product-level. Bridge giữ UNKNOWN cho scoped formula |
| tracking / eligibility | Chỉ order từ phiên đã xác thực. Adapter kiểm echoed order ID. Backend giữ authority về owner |
| search / coupon validate | Adapter có contract riêng. C do host đưa vào 4E; coupon nằm trong whole-basket preview |

Backend bridge dùng adapter đã có, các UUID/path được xác định trong code. LLM chỉ trả schema slots từ public projection và phải xác nhận ở host. Nó không nhận quyền dispatch, URL, token, order ID, tool result hoặc chỉ dẫn lẫn trong tên catalog. 4E không có endpoint đặt đơn, thanh toán, sửa giỏ hoặc duyệt đổi trả. [API models](../../../../ai-service/app/agent_runtime.py) · [Backend bridge](../../../../ai-service/app/backend_reads.py) · [Adapter](../../../../ai-service/app/backend_contracts.py)
