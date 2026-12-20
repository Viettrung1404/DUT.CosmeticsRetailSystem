# Phase 4D · Completion report

Đề xuất PASS cho component Adaptive Routing & Constraint Planning offline. Router trả route/reasonCode và câu hỏi tối thiểu. Planner xác thực C/D/K, giữ ranh giới hard/soft và gọi chung solver, verification, budget và repair. Bàn giao selector config cùng interface start/finish cho 4E. [Route table](01_route_table.md) · [Planner và repair](02_constraint_planner_and_repair.md)

- Block chính 217 lượt H. Gold-route đạt 25/25; hai nhánh hòa outcome và modeled cost trong 100 cặp. Router bỏ 7/24 lượt vào planner ở gold replay. Gold-pool kiểm được U17 là retrieval miss. Kết quả grammar local ghi rõ 17 route errors do intent thiếu.
- 188 pytest đạt trên Python 3.14.2, gồm 12 test 4D. Tests kiểm clarification/confirmation, private preflight và typed gateway replay, authorization, budget boundaries, coupon, tie, domain proof, partial/fault, scoped one-repair và dependency boundary. Ruff lint/format đạt; validator đọc 25 ca development.
- Replay H tái tạo 217 raw rows sau khi bỏ runtime đo cục bộ và paired JSON giống từng byte. Regression 4C tái tạo 500 lượt theo result, oracle, chuỗi dispatch, cost và selection trace. E-adaptive chạy đủ 217 lượt qua interface 4D. [Development results](03_development_results.md) · [JUnit](artifacts/tests.xml) · [Connectivity](artifacts/policy-connectivity.json)

## Lệnh đã chạy

Từ ai-service.

```powershell
uv run --offline --locked python -m research.phase4d
uv run --offline --locked python -m research.phase4d --output .runs/phase4d-replay
uv run --offline --locked python -m research.phase4d --policy E-adaptive --output .runs/phase4d-adaptive
uv run --offline --locked python -m research.phase4c --output .runs/phase4d-4c-regression
uv run --offline --locked pytest -q --junitxml .runs/phase4d-tests.xml
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked python -m research.runner --validate
```

4D dùng development simulator và transport replay của Gateway trong unit test. Số request thật tới LLM/backend và phí dịch vụ đều bằng 0. Gate B còn BLOCKED theo hồ sơ 3F với pilot Groq đạt 2/5 probe và product detail HTTP 500. Held-out vẫn niêm phong. Capability BeautyBERT chưa được xác nhận trong checkout; candidate pool cấu hình chạy được khi tắt. Kết quả 4D chưa xác nhận tiết kiệm LLM, chất lượng NLU thật hoặc hiệu quả end-to-end. [Manifest](artifacts/manifest.json) · [Readiness](../../03-baseline/3f-baseline-hardening/04_llm_and_backend_readiness.md)
