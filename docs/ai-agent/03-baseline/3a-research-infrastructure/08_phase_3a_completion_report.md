# Phase 3A · Đề xuất PASS cho research infrastructure offline

Phase 2 đã được reviewer đánh giá PASS WITH CONDITIONS (9,2/10) và chủ dự án cho phép Phase 3. Lượt này hoàn tất 3A. CPython/Pydantic project chạy được với dependency lock; 24 seed + biến thể biên đã được máy đọc và validate; simulator T0/T1, oracle độc lập, metric denominators, budget ledger và runner/checkpoint đã qua các kiểm tra ở [biên bản](07_test_and_verification_report.md). Không cần API key, backend production hay BeautyBERT. Phí dịch vụ cho smoke/tests là 0 đồng.

**Các file tạo mới trong ai-service**:

- Cấu hình và hướng dẫn: .gitignore, README.md, pyproject.toml, uv.lock.
- Public contracts: app/__init__.py, app/models.py.
- Research: research/__init__.py, research/dataset.py, research/datasets/development.json, research/environment.py, research/oracle.py, research/evaluation.py, research/runner.py.
- Utility: scripts/export_schema.py.
- Tests: tests/conftest.py, tests/test_dataset.py, tests/test_simulation.py, tests/test_oracle.py, tests/test_contracts.py, tests/test_runner.py.

**Tài liệu bàn giao**: [01 Kiến trúc](01_architecture_and_directory_structure.md), [02 Dataset](02_dataset_schema_and_validation.md), [03 Simulator](03_environment_simulator.md), [04 Oracle](04_independent_oracle.md), [05 Metrics](05_evaluation_metrics.md), [06 Ledger, runner và decision log](06_resource_budget_and_runner.md), [07 Kiểm chứng](07_test_and_verification_report.md), 08 báo cáo này. [README và lệnh chạy](../../../../ai-service/README.md)

**Giới hạn chuyển tiếp.** Phạm vi bảo vệ là public contract cho client tin cậy, chưa có sandbox cho plugin không tin cậy. Trong fixture, giá là lookup VND, evidence/authorization có scope synthetic và mọi request nghiệp vụ là mô phỏng; không chứng nhận tương thích API live, biến động thực hay chất lượng mô hình. Không thấy oracle leakage qua interface đã kiểm. Không có blocker cho 3A. B0/A/F/H thuộc 3B, B1/B2 thuộc 3C, contract thật thuộc 3D và pilot thuộc 3E. Cần quyết định mở 3B riêng.
