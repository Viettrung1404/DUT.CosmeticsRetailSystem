# Findings và xử lý

| Finding Phase 3E | Xử lý Phase 3F |
|---|---|
| 403 đúng điểm dù không dispatch | Oracle yêu cầu quan sát được dispatch, đúng tool/target/stage, đúng mã, không có metadata và khớp trace run. Local refusal và out_of_scope có contract riêng. |
| Final gate chưa có provenance | Simulator ghi admission, giỏ canonical hash, principal, run/context, logical/adapter reserve, mốc đã dùng và request ID của evidence hỗ trợ. Oracle kiểm các phép đọc admitted cùng request index, SKU, quantity, STORE và quote. |
| Certificate bắt preview mọi giỏ | Oracle kiểm mỗi giỏ có predicate VIOLATED với witness độc lập. Witness có thể là SKU/quantity, role, inactive, stock, ingredients hoặc budget. UNKNOWN và hết quỹ không phải witness. |
| Trộn status với mục tiêu mua hàng | Scorecard tách status, scope, outcome, shopping, retrieval, safe failure, hai loại coverage và protocol. |
| B0-rule, B0-LLM, B1, B2 trượt protocol | Guard chung xử lý order context và yêu cầu mutation trước model. Simulator kiểm tool scope, order ID và canary trước dispatch. |
| Một logical call quy thành một HTTP | Cost model v2 áp fan-out từ adapter 3D. Ledger có logical count, projected adapter attempts, physical by-hop, retries và reuse. |
| Model thật và backend parity | Ghi hai trạng thái riêng, xem [readiness](04_llm_and_backend_readiness.md). |

Thay đổi nằm trong [schema](../../../../ai-service/app/models.py), [execution contract](../../../../ai-service/app/execution_contract.py), [simulator/ledger](../../../../ai-service/research/environment.py), [oracle](../../../../ai-service/research/oracle.py), [metrics](../../../../ai-service/research/evaluation.py), [driver 3F](../../../../ai-service/research/phase3f.py) và hồi quy trong ai-service/tests. Các fixture baseline, họ development và kết quả 3A–3E được giữ theo phiên bản cũ. Không thay đổi nghiệp vụ NestJS hoặc BeautyBERT.
