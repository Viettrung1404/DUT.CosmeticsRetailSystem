# Phase 4C · Completion report

Đề xuất PASS cho implementation E-adaptive offline. Selector chỉ cập nhật priority tại optional decision point bằng observation state mới. Estimator, scorer, solver, eligibility, authorization, ledger, final gate và repair vẫn dùng contract chung. H tiếp tục là comparator chính cho RQ4. E-static giữ rank S0 suốt task và được kiểm lại bằng archive. [Specification và handoff](01_policy_specification.md)

- Harness khóa SHA-256 artifact/schema/dataset và cấu hình 4B. Kiểm 100 cặp case/cap của hai E arm, gồm 63 cặp thực sự tạo S0 giống nhau về hash, rank và initial cost. Các cặp còn lại không đi tới selector ở cả hai arm.
- 400 lượt A/F/H/E-static khớp baseline archive 4B về result, score oracle, chuỗi stage/action/code/payload, cost và thứ tự rank của E-static. Ma trận đầy đủ 500 lượt replay khớp raw và scorecard khi bỏ timing. Contrast JSON giống từng byte và SHA-256 artifacts khớp manifest.
- 176 pytest đạt, gồm 5 test 4C kiểm changed ranking, S0 parity, artifact bất biến, fallback, stale/duplicate, reserve, final verification, partial/nguồn lỗi, replay và hidden-future poisoning. Ruff lint và format đạt. Validator xác nhận 25 development records.
- E-adaptive giảm 1 simulated attempt so E-static tại cap 14, giảm 3 ở cap 100, và hòa task success. So H, E-adaptive tốn thêm attempts ở cả ba cap chính và trượt thêm nhiệm vụ ở cap 10/14. Artifacts giữ cả ca thắng, thua, hòa và negative findings. [So sánh](03_development_comparison.md) · [JUnit](artifacts/tests.xml)

## Lệnh thực tế

Từ ai-service, Python 3.14.

```powershell
uv run --offline --locked python -m research.phase4c
uv run --offline --locked python -m research.phase4c --output .runs/phase4c-replay
uv run --offline --locked pytest -q --junitxml .runs/phase4c-tests.xml
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked python -m research.runner --validate
```

Lượt 4C ghi 0 backend HTTP, 0 LLM attempts, 0 token và 0 phí dịch vụ. Gate B vẫn BLOCKED theo readiness 3F, với hai vấn đề live đã ghi là pilot Groq GPT-OSS 20B đạt 2/5 probe và product detail HTTP 500. Điểm nối selector bàn giao cho routing/planning hoặc orchestration. Công việc 4C kết thúc ở policy, tests và kết quả offline. [Ablation manifest](artifacts/manifest.json) · [Trace và timing](02_trace_and_overhead.md) · [Readiness 3F](../../03-baseline/3f-baseline-hardening/04_llm_and_backend_readiness.md)
