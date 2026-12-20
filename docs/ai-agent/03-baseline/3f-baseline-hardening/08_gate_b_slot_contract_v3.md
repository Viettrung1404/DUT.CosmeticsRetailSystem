# 08 · Slot contract v3

Ngày 30/11/2026. Scorecard v2 vẫn ghi 4/5. HTTP 400 `json_validate_failed` của LE cho biết provider không trả JSON hợp lệ để chấm. Trace đó thiếu finish reason và usage, nên chưa đánh giá được LE và chưa có bằng chứng truncation ở cap 512. [Báo cáo v2](07_gate_b_remediation.md) · [Trace v2](results/gate-b-revised-pilot.json)

## Contract v3 và nhãn

Groq công bố hỗ trợ `strict: true` với GPT-OSS 20B. DTO v3 dùng object đóng, mọi property đều required, scalar chưa nêu nhận null, và hard.roles biểu diễn bằng dãy object `role`/ `quantity`. Tên vai trò và ánh xạ SKU lấy từ catalog development hiện có. Mapper đọc DTO và giữ vai trò, số lượng, toán tử ngân sách, tiền, SKU bắt buộc, ingredient/coupon và các trường preference. Mapper không nhận nhãn kỳ vọng. [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Slot DTO và mapper](../../../../ai-service/app/slot_wire.py)

| Probe | Nhãn development | Kiểm semantics v3 |
| --- | --- | --- |
| LT | U04-LT | Basket, STORE A, `rửa×1` và `dưỡng×1`, `LT 360.000 VND`, không có tổng units riêng, SKU cụ thể, coupon, ingredient exclusion hay preference |
| LE | U07 | Basket, STORE A, SKU R2 bắt buộc, 2 units, `rửa×2` theo ánh xạ R2 trong catalog, `LE 300.000 VND`, không có coupon, ingredient exclusion hay preference |

Hai câu nói không yêu cầu tối ưu giá. Nhãn development cũng để mặc định `minimize_price=false` ở domain. Wire v3 dùng null nếu người dùng chưa nêu preference, và audit kiểm cả giá trị wire lẫn giá trị domain để phát hiện preference được thêm. Description phục vụ hiển thị, nằm ngoài phần chấm. Store trong proposal là assertion của model và phải khớp store do host cung cấp trước khi mapper trả domain slots cho runtime. [Nhãn development](../../../../ai-service/research/datasets/development.json)

Dãy rỗng nghĩa là không có ràng buộc loại đó. Null collection nghĩa là chưa xác định và mapper trả lỗi thay vì biến nó thành dãy rỗng. Với scalar, null được giữ nếu domain hỗ trợ hoặc quy về biểu diễn sẵn có của domain, gồm target rỗng và không tối ưu giá. Round-trip so canonical domain semantics. Parser phát hiện member JSON lặp trước Pydantic trên đường gateway thực tế. Mapper từ chối role trùng sau so sánh tên không phân biệt hoa thường, và từ chối tổng quantity lệch với units khi cả hai có mặt. Scorecard tách raw/schema validity, mapper validity và semantic match.

## Tích hợp và kết quả offline

Theo xác nhận ownership từ chủ dự án, các điểm nối chỉ kích hoạt bằng `Capability.slot_contract="slot-wire-v3"`. Chế độ legacy giữ schema, prompt, serialization cấu hình và wire bodies v2. Phase 3C B0-LLM dùng trực tiếp slot DTO strict. B1/B2 opt-in dùng cùng DTO và mapper trong proposal/decision envelope best effort, chưa chạy live cho hai arm. App routing và AgentRuntime dùng cùng hàm parse khi bật v3. Runtime vẫn chỉ gửi SKU đã được xác thực công khai từ host và giữ bước xác nhận người dùng. [Phase 3C query](../../../../ai-service/research/llm_baselines.py) · [Runtime](../../../../ai-service/app/agent_runtime.py)

Ajv 2020-12 xác nhận cả hai golden budget hợp đúng schema của wire sẽ gửi và kiểm toàn bộ object đóng, required. Ba control lookup, stock và preview giữ chính xác các wire bytes v2. Replay offline xác nhận các response đã đạt tiếp tục hợp schema và khớp các assertion trước đó. Test cũng kiểm LT/LE, units, duplicate JSON ở gateway và đường AgentRuntime, duplicate role, role/units mâu thuẫn, null/empty, store sai scope và minimize price tự thêm. [Kiểm schema và hashes](results/gate-b-slot-v3-offline-schema-audit.json) · [Tests](../../../../ai-service/tests/test_slot_wire.py)

## Block live chuẩn bị

Model `openai/gpt-oss-20b`, 5 attempts, tổng reserve **17.202 token**, cap 512 output/request, 8.000 TPM, retry 0. Chỉ LT và LE dùng strict. Lookup, stock và preview giữ cấu hình v2. Pacing chia LT, LE và nhóm ba control thành ba cửa sổ quota riêng. Mỗi probe có wire/prompt/schema/config hash trong manifest. Permit v2 không bao phủ hai request strict mới. [Permit plan](results/gate-b-slot-v3-permit-plan.json) · [Wire bodies](results/gate-b-slot-v3-wire-bodies.json)
