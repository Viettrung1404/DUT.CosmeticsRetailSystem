# 05 · Bàn giao cho Phase 3F

Backend origin là `http://127.0.0.1:3101`. Prefix là `/api/v1` và đã nằm trong adapter 3D. Dùng origin trong `TestAuthorization` của `LoopbackTestTransport`, giữ `approval_reference` trỏ tới phiên chấp thuận local này và đặt thời hạn chạy. Tool runtime chỉ nhận bearer từ phiên tin cậy. [Loopback transport](../../../../ai-service/app/backend_test_transport.py) · [Backend adapter](../../../../ai-service/app/backend_contracts.py)

```powershell
node backend/test/live-contract/run.cjs setup
node backend/test/live-contract/run.cjs health
$accessToken = node backend/test/live-contract/run.cjs token a
```

Dùng `token b` để lấy phiên B. Cất bearer trong bộ nhớ của harness. Không in biến hoặc đưa token vào fixture, prompt hay ledger. Guest dùng `Principal(kind="guest")`. Customer dùng `Principal(kind="customer", bearer=..., selected_order=...)`; host chọn order từ ngữ cảnh phiên. Sample dùng chính adapter hiện có. [Runner parity](../../../../backend/test/live-contract/check_adapter.py)

| Persona | Fixture dùng ngay |
| --- | --- |
| Guest | Public suggest, directory, inventory. Adapter từ chối guest preview một STORE tại chỗ |
| Customer A | Đơn `CONTRACT-ORDER-A`, UUID `c0710000-0000-4000-8000-000000000060`, trạng thái DELIVERED, return eligible, coupon riêng `CONTRACT-A-ONLY` |
| Customer B | Đơn `CONTRACT-ORDER-B`, UUID `c0710000-0000-4000-8000-000000000061`, trạng thái SHIPPING, return ineligible |
| STORE East | `c0710000-0000-4000-8000-000000000010`, stock exact 10 tại T0 |
| STORE West | `c0710000-0000-4000-8000-000000000011`, stock exact 3 xuyên suốt |
| WAREHOUSE | `c0710000-0000-4000-8000-000000000012`, vắng khỏi directory |
| Product và variant gốc | `contract-serum-full`, product `c0710000-0000-4000-8000-000000000030`, variant exact `c0710000-0000-4000-8000-000000000040` |

JSON chứa toàn bộ IDs, slug, SKU, dữ liệu synthetic về thành phần, các coupon, order lines và tham số T0/T1. [Fixture JSON](evidence/fixtures.json)

### Kịch bản tái lập

1. Suggest `Contract Serum`, xác minh hai STORE bằng directory, đọc availability East cho SKU exact, zero và warehouse-only. Hai trường hợp zero và thiếu row đều có evidence `reported_zero_row_indeterminate`. Validation live detail hiện trả lỗi upstream 500.
2. Preview SKU exact quantity 1 tại East và nhận 100.000đ tiền hàng. Thử 100.001đ với variant above. So A/B với coupon riêng A và thử coupon hết hạn.
3. Đọc tracking và return bằng principal A rồi B. Dùng kết quả HTTP thật từ fixture để đánh giá semantics 401/403/404 riêng với local refusal. Hợp đồng tracking sai chủ trả 404. Hợp đồng return sai chủ trả 403.
4. Harness điều khiển t0 → đọc stock/quote → t1 → đọc lại. East hết stock, West vẫn quote được giá 120.000đ, coupon public bị vô hiệu. Khôi phục `t0` sau khi đo. Mutation thuộc lệnh setup riêng, ngoài transport của agent.

```powershell
node backend/test/live-contract/run.cjs test
& .\ai-service\.venv\Scripts\python.exe backend/test/live-contract/check_adapter.py
```

Runner Python dùng dependencies từ lockfile của ai-service. Nếu cần tạo venv, chạy `uv sync --locked` trong ai-service. Chạy các lệnh test tuần tự vì dùng chung fixture, rate limiter và bộ đếm. Adapter có thể thực hiện hai physical HTTP attempts cho availability hoặc preview do xác minh STORE. Bằng chứng live này dành cho parity hạ tầng và hợp đồng. Giữ số liệu phase offline riêng. [Kết quả adapter](evidence/adapter-evidence.json)
