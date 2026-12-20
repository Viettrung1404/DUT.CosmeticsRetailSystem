# Phase 4B · Completion report

Đề xuất PASS cho implementation E-static offline. Bảng rank khóa toàn task sau acquisition T0, bao gồm key đang chờ prerequisite. Eligibility, invalidation, candidate feasibility và actual cost được cập nhật qua executor; bảng rank giữ nguyên. Gate và repair chạy ở B0 chung. [Specification và bàn giao 4C](01_policy_specification.md)

- Sáu test 4B kiểm reproducibility cùng S0, selector không gọi estimator sau freeze, invalidation T0/T1, shared pruning làm option không còn cần, late action/tie-break, invalid estimate/cost, scope, reserve, final admission, partial evidence và ranh giới evaluator. Fixture U06 và các control là synthetic.
- Python 3.14 chạy 171 pytest đạt. Ruff lint và format đạt trên workspace Python. Dataset validator xác nhận 25 development records. Replay cùng config tái tạo đủ 400 raw rows sau khi bỏ runtime_ns thực đo. Hash artifact khớp manifest.
- Đối chiếu 300 lượt A/F/H với archive 4A cho cùng kết quả, dispatch stage/action/code/payload, logical calls, simulated attempts và oracle score. Archive 4A giữ nguyên.
- E-static tiêu tốn 95/160/217 simulated attempts ở cap 7/10/14, so H 92/159/207. Task success E-static lần lượt 10/14/18 trên 23, so H 10/16/19. Lưu cả ca thắng, thua và hòa. [Kết quả](02_development_comparison.md) · [JUnit](artifacts/tests.xml)

## Lệnh thực tế

Từ ai-service.

```powershell
uv run --offline --locked pytest -q --junitxml .runs/phase4b-tests.xml
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked python -m research.runner --validate
uv run --offline --locked python -m research.phase4b
uv run --offline --locked python -m research.phase4b --output .runs/phase4b-replay
```

Oracle và scorecard dùng phiên bản 4a-v1. H vẫn là comparator chính cho RQ4. Mọi kết quả 4B dùng development synthetic, 0 backend HTTP, 0 LLM attempts và 0 phí dịch vụ. Gate B vẫn BLOCKED theo bằng chứng 3F hiện tại, với Groq GPT-OSS 20B đạt 2/5 probe và product detail backend còn HTTP 500 trong lượt đã ghi. 4C có điểm nối để thay cơ chế priority qua selector factory; policy thích ứng chưa nằm trong 4B. [Manifest](artifacts/manifest.json) · [Readiness 3F](../../03-baseline/3f-baseline-hardening/04_llm_and_backend_readiness.md)
