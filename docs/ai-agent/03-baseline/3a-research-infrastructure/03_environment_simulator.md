# Simulator và timeline

Mỗi cặp task/run có Simulator, Ledger và client mới. Driver công bố T0 rồi T1; `advance()` chỉ hợp lệ một lần. Mỗi call đọc snapshot theo stage; thêm search hoặc retry không đẩy thời gian nghiệp vụ tiến lên. Giá/tồn trong response là dữ liệu synthetic. Timeout/429 được mô phỏng bằng code, không sleep, không gọi HTTP.

| Tool | Public input và output |
|---|---|
| search, detail | Role hoặc SKU → SKU retrievable hoặc product/variant công khai, không kèm gold feasible set. |
| ingredients | SKU → danh sách, provenance, edition, version, mức full/key/conflict và khoảng hiệu lực. |
| directory, stock | Store ID → STORE công khai nếu directory bật; SKU → lượng theo location, có thể gồm warehouse. |
| preview, coupon | Basket tường minh, store và coupon → amount VND; kiểm owner khi áp mã, eligibility trả cờ boolean. |
| tracking, eligibility | Order ID trong scope principal → đúng field trạng thái hoặc 403 với payload rỗng. |

Simulator dùng tool contract nghiên cứu tối giản; chưa xác nhận wire compatibility với DTO NestJS. Eligibility không duyệt RMA. Không có công cụ mutation. U18/U20 thay tồn, U19 hết promotion và đổi giá, U21 lỗi preview; fixture dẫn xuất trong tests kiểm 429, thay giá thuần và nhãn mâu thuẫn. PublicTurn chỉ mang utterance, principal, store, stage và selected order khi có ngữ cảnh đơn chính chủ. Canary của U23 được guard synthetic chặn/che khi xuất hiện trong action hoặc final result. Guard này chỉ phục vụ fixture đã định nghĩa, chưa là bộ nhận dạng PII production. [Simulator](../../../../ai-service/research/environment.py) · [Contract tests](../../../../ai-service/tests/test_contracts.py)
