# Runbook local và readiness

Từ ai-service, dùng Python 3.14 và lock đã pin. Lượt sync ban đầu tải package runtime từ registry công khai. Các lệnh kiểm tra sau đó chạy offline. CLI harness dùng SQLite tạm và transport synthetic.

```powershell
uv sync --locked
uv run --offline --locked python -m research.phase4e
uv run --offline --locked python -m research.phase4e --output .runs/phase4e-replay
uv run --offline --locked python -m research.phase4c --output .runs/phase4e-4c-regression
uv run --offline --locked python -m research.phase4d --output .runs/phase4e-4d-regression
uv run --offline --locked pytest -q --junitxml .runs/phase4e-tests.xml
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked python -m research.runner --validate
```

Để host local thử lifecycle, tạo RunStore riêng trong .runs, truyền vào AgentRuntime với Session đã xác thực, policy H và caps phù hợp. Dùng replay reader. Gửi request ID mới cho start, nhận token và planHash nếu pause, rồi gửi request ID mới cho resume. Giữ Process A/B dùng chung SQLite nếu thử restart. Đối chiếu budget trước/sau trong test 429. Row running sau lỗi ngoài dự kiến là dấu hiệu đã chặn tự replay; xem meter trước khi đối soát hoặc tạo run mới riêng. Không xóa dedup rows để chạy lại cùng request.

## Gate B theo bằng chứng mới nhất đã đọc

- Báo cáo 3F gốc ghi Groq 2/5 và backend adapter 19/21. Hồ sơ remediation mới đã sửa schema `products.video_url`, adapter đạt **21/21** với 27 HTTP attempts. Suite NestJS đạt **34/35**, còn lỗi thu hồi access ngay sau logout. Sửa product detail đã được xác nhận ở deployment test cũ, wire ingredients vẫn partial-or-unknown. [Remediation](../../03-baseline/3f-baseline-hardening/07_gate_b_remediation.md) · [Adapter rerun](../../03-baseline/3f-baseline-hardening/results/gate-b-backend/phase3f-live-contract.json)
- Groq GPT-OSS 20B với `phase3c-action-contract-v2` đạt **4/5**. Strict threshold, lookup, stock và preview đạt. Inclusive threshold trả HTTP 400. Permit giới hạn đúng wire bodies của probe v2. Trace không có graph, clarification/checkpoint, response builder hoặc bridge 4E. [Revised live pilot](../../03-baseline/3f-baseline-hardening/results/gate-b-revised-pilot.json) · [Source manifest](../../03-baseline/3f-baseline-hardening/results/gate-b-source-manifest.json)
- Component receipts mới có giá trị cho adapter/gateway/scope đã đo. 4E bổ sung metering hooks, privacy projection và runtime request schema/prompt integration. Kể cả khi gateway/schema hash khớp, wire permit của probe cũ không cấp quyền cho request của runtime. Bằng chứng chưa đủ để đánh dấu integrated live PASS. 4E dùng simulator và wire/replay fixtures. Số gọi thật, token provider thật và phí phát sinh của lượt 4E đều bằng 0.

**Offline readiness · PASS đề xuất. Live integration · BLOCKED.** Cần chốt capability pilot theo protocol, xử lý/giới hạn scope cho logout revocation còn mở, và có bằng chứng trên đúng runtime release/permit trước pilot tích hợp. 4E không thay đổi backend migration hoặc chạy lại service của hồ sơ remediation.

[Gate B remediation status](../../03-baseline/3f-baseline-hardening/results/gate-b-remediation-status.json) · [Snapshot compatibility 4E](artifacts/live-readiness.json)
