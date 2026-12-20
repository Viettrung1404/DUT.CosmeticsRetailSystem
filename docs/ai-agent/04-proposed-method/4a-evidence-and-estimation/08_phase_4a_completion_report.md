# Báo cáo hoàn tất Phase 4A

Đề xuất PASS cho nghiên cứu offline. Phase 4A có oracle preflight, observation state, action registry, nhãn one-step, calibration theo family, M0/M1/M2 đã fit, evaluation, model card và scoring primitives. RQ4 vẫn là primary candidate, H là comparator chính, A/F là đối chứng bổ sung. E-static sẽ là đối chứng về adaptation ở phase kế tiếp. [Preflight](01_preflight_findings_and_resolutions.md) · [Priority](07_priority_function_specification.md)

| Acceptance | Bằng chứng |
|---|---|
| Scope, freshness, completeness, status validity | Regression tests riêng cho market, edition, expiry, partial, conflict, provenance và cùng task với hai cap |
| Observation-only features và dependency eligibility | Kiểm hidden-field poisoning, T1 changes chưa quan sát, stale/expired evidence, shared read, duplicate và final reserve |
| Development calibration và estimator | 8.919 rows, train 32 families, validation 15 families, fit artifact M0/M1/M2 và inference reproducible. Đề xuất M1 do quy mô và nguồn synthetic |
| Baseline fairness | 500 lượt mỗi phiên bản. Kết quả trả về, dispatch và cost giữ nguyên. 57 lượt tăng procedural validity. 0 lượt đổi task success |
| Pipeline offline | 164 pytest PASS, Ruff lint PASS, Ruff format PASS (37 files), validator xác nhận 25 ca. Hai lượt smoke trên cùng block, lượt sau resume. Schema export thành công |

## Lệnh đã chạy

Từ thư mục ai-service trên Python 3.14.2. Hai thư mục matrix nằm trong .runs lúc thực thi. Bản raw, manifest và metrics dùng đối chiếu đã lưu cùng artifacts.

```powershell
uv run --offline --locked pytest -q --junitxml .runs/phase4a-tests.xml
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked python -m research.runner --validate
uv run --offline --locked python -m research.runner --seed 0 --output .runs/phase4a-smoke
uv run --offline --locked python -m research.runner --seed 0 --output .runs/phase4a-smoke
uv run --offline --locked python -m scripts.export_schema > .runs/phase4a-manifest-schema.json
uv run --offline --locked python -m research.phase3e --output .runs/phase4a-after --checkpoint .runs/phase4a-after.sqlite3
uv run --offline --locked python -m research.phase4a --baseline-before .runs/phase4a-before --baseline-after .runs/phase4a-after
uv run --offline --locked python -m research.phase4a --output .runs/phase4a-replay
```

[Matrix 3f-v2](artifacts/baseline-3f-v2/manifest.json) · [Matrix 4a-v1](artifacts/baseline-4a-v1/manifest.json) · [Before/after](artifacts/baseline-before-after.json) · [JUnit](artifacts/tests.xml) · [Estimator evaluation](06_estimator_evaluation.md)

Lượt replay sinh lại calibration JSONL gzip, synthetic manifest, feature schema và model JSON giống từng byte. Kết quả metric giống nhau sau khi bỏ runtime thực đo. SHA-256 của tất cả artifact được liệt kê trong manifest đều khớp. [Manifest](artifacts/manifest.json)

## Phạm vi của bằng chứng

Kiểm tra cấu hình Python phát hiện GROQ_API_KEY khi nạp file cục bộ. Credential detected; API validity not yet tested. Lượt này ghi 0 real LLM requests và 0 backend HTTP requests. Gate B vẫn BLOCKED theo hồ sơ 3F. Mọi metric in ở đây đến từ simulator, offline replay hoặc kiểm cục bộ. Validation chỉ thuộc development. Số family và phân bố synthetic giới hạn kết luận về khả năng khái quát; utility của policy ở task level cần đánh giá tiếp theo protocol. [Readiness và xác nhận cấu hình](01_preflight_findings_and_resolutions.md)
