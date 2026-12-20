# Biên bản kiểm chứng local · 29/11/2026

Windows, CPython 3.14.2, uv.lock, Pydantic 2.14.4, pytest 9.2.0, Ruff 0.17.6. Làm việc trong ai-service. Kết quả sau khi hoàn thiện code:

| Lệnh đã chạy | Kết quả |
|---|---|
| uv sync (khởi tạo), uv run --locked cho các lệnh sau | Lock giải được, môi trường riêng .venv. |
| uv run --locked python -m research.runner --validate | Validated 25 development records. |
| uv run --locked ruff check . | All checks passed. |
| uv run --locked ruff format --check . | 16 files already formatted. |
| uv run --locked pytest -q | **63 passed**, lượt cuối 0,43 giây theo pytest. |
| uv run --locked python -m research.runner --output .runs/final (hai lần, seed mặc định 0) | 25 task mỗi lượt, resume cùng block. Smoke có một simulated request, 0 physical HTTP. |
| uv run --locked python -m scripts.export_schema | Xuất được JSON Schema có title Manifest. |

Manifest SHA-256 `5f7cac8d741613d78f638a8e7a4364ebf9e7ed5073393eb4efad2d674925d660`. Block smoke `3f892c9dad96898e00b86b13986fab6b18cec2ed85db40b415c487fb53e539ad`. Raw JSON và checkpoint được tạo dưới .runs/final, thư mục local ignored. Test runner còn chạy fresh output và resume từ checkpoint mới hoàn tất hai nhiệm vụ, so từng result/oracle/trace ngoại trừ runtime đo thực.

Các phép kiểm quan trọng gồm corruption của schema và quote domain, world/observation isolation, event theo stage, expiry, contradictory label, 429/timeout, duplicate request/retry, reserve, deadline, các đáp án đồng hợp lệ, chứng minh tối ưu, negative controls quyền/giá/scope, và cost của always-abstain. Kết quả là bằng chứng harness hoạt động trên cohort development; không phải kết quả nghiên cứu của B0/B1/B2/E. [Test suite](../../../../ai-service/tests)
