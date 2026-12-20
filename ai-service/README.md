# GlowUp · môi trường nghiên cứu offline

Phase 3A dùng CPython 3.14, Pydantic 2 và uv. Chạy từ thư mục `ai-service` trong PowerShell. Lần sync đầu có thể tải gói Python từ registry công khai. Runner và tests dùng fixture cục bộ.

```powershell
uv sync --locked
uv run --locked python -m research.runner --validate
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest -q
uv run --locked python -m research.runner --seed 0 --output .runs/smoke
uv run --locked python -m research.runner --seed 0 --output .runs/smoke
uv run --locked python -m scripts.export_schema
```

Hai lượt smoke cùng thư mục kiểm resume. Để replay độc lập, dùng output khác và giữ nguyên seed/version/config. So result, oracle và trace trừ runtime thực đo. Raw JSON và checkpoint SQLite nằm trong thư mục output; dùng dữ liệu của stub để kiểm đường chạy, tránh diễn giải metric smoke thành chất lượng phương pháp.

- `app/models.py` chứa các schema và validation giá trị.
- `research/datasets/development.json` là manifest riêng của evaluator. Client chỉ nhận public turn và tool observation qua interface generator.
- `research/dataset.py`, `environment.py`, `oracle.py`, `evaluation.py`, `runner.py` thực hiện lần lượt kiểm cấu trúc, phục vụ tool, chấm độc lập, tổng hợp và chạy có checkpoint.
- `tests/` có negative controls, gold fixtures, replay, privacy và denominator tests.
- [Báo cáo 3A](../docs/ai-agent/03-baseline/3a-research-infrastructure/08_phase_3a_completion_report.md) ghi giới hạn, các quyết định nghiên cứu và gate kế tiếp.

## Local credential configuration

The provider CLI reads GROQ_API_KEY or GEMINI_API_KEY from its Python process environment. From ai-service use uv run --offline --locked --env-file .env python -m research.phase3c --help to load local configuration and inspect the CLI. The env file is Git-ignored. Phase 4A uses the offline simulator and does not need provider credentials. The provider capability pilot has separate execution controls.
