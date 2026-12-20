# Báo cáo hoàn tất Phase 3F

## Gate A · PASS cho nghiên cứu offline

- Oracle bác denial không dispatch, sai context/run và final claims thiếu admission, reserve hoặc evidence. Chứng chỉ C/D có witness cho từng giỏ. Stage, exact selection, principal và cost bindings được kiểm bởi evaluator độc lập.
- Các ca protocol đạt 2/2 qua guard ở toàn bộ arm. U17 giữ đúng expected outcome và scope nhưng không tính là mua hàng thành công. Verified coverage, valid verified coverage, shopping và retrieval đều có mẫu số rõ ràng.
- 500 lượt development được chạy lại và 147 test qua. A/F/H cùng solver, simulator, v2 oracle và cost model. F/H vẫn hòa ở cap 7/10/14. Baseline thực nghiệm và oracle không dùng held-out. Checkpoint và các file 3E cũ được giữ nguyên.
- Không phát sinh phí dịch vụ. Chỉ đề xuất mở **Phase 4 offline riêng sau phê duyệt**. Track A dùng B0 gold slots, A/F/H và về sau E-static/E-adaptive trên simulator synthetic. Endpoint chính là v2 simulated adapter attempts, cùng guardrails shopping success, expected outcomes, coverage, false-verified và protocol.

[Oracle/metrics](02_oracle_and_metrics_validation.md) · [Security](03_protocol_and_security_validation.md) · [Reevaluation](05_baseline_reevaluation.md)

## Gate B · BLOCKED cho end-to-end

Cập nhật ngày 30/11/2026. Product detail đã qua migration và Phase 3F adapter đạt **21/21**. Pilot GPT-OSS 20B v2 đạt **4/5**, còn lỗi Groq kiểm JSON ở ca ngân sách LE. Suite NestJS/DB còn lỗi thu hồi phiên sau logout. Tuning development vẫn chưa chạy. [Báo cáo kiểm chứng lại](07_gate_b_remediation.md)

Gateway đã xử lý Cloudflare 1010 bằng User-Agent nhận diện GlowUp. Pilot GPT-OSS 20B chạy đủ 5 probe thật, đạt 2/5 và trượt cả hai JSON action. Gate B còn bị chặn ở chất lượng pilot, chưa có model được chọn hay tuning B0-LLM/B1/B2. Backend đã qua xác minh cách ly và runner AI đo 27 HTTP attempts, đạt 19/21 ca. Hai ca detail trả 500 và handoff ghi nhận vấn đề thu hồi phiên sau logout. [Readiness](04_llm_and_backend_readiness.md) · [Pilot live](results/real-groq-pilot-identified-client.json) · [Backend live trace](results/live-contract.json)

H vẫn là comparator chính, F và A là đối chứng bổ sung. 96 family held-out chỉ là đề xuất cho phân tích mô tả. Chưa có cơ sở kết luận non-inferiority. Phase 3F chưa triển khai E-static, E-adaptive hay proposed Agent. [Cỡ mẫu và quota 3E](../3e-pilot-evaluation/reproducibility.md)

## Lệnh tái lập

~~~powershell
cd ai-service
uv run --offline --locked python -m research.phase3f
uv run --offline --locked python -m research.phase3f
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked pytest -q --junitxml=../docs/ai-agent/03-baseline/3f-baseline-hardening/results/tests.xml
~~~

Lượt hai đọc lại ledger ở ai-service/.runs/phase3f.sqlite3. Manifest pin source, fixture, calibration, schema/metric/cost versions và contract audit 3D. Before/after ghi SHA-256 của raw và metrics 3E đọc làm đối chứng. [Manifest](results/manifest.json) · [Raw mới](results/raw.jsonl.gz) · [Before/after](results/before-after.json) · [JUnit](results/tests.xml)
