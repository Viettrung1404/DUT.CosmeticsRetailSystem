# Runbook tái lập Phase 4

Từ ai-service, Python 3.14.2. Các lệnh closeout dùng dev/synthetic và output riêng trong .runs. Source escrow cần giữ file inventory trong candidate manifest, vì Git HEAD một mình chưa chứa code untracked. Manifest có Git revision, tracked diff SHA-256, source inventory SHA-256, khóa package, pipeline config và version các artifact. Working tree còn thay đổi ngoài AI, được ghi hash để truy xuất mà không đưa vào runtime candidate. [Candidate manifest](candidate_manifest.json)

## Kiểm candidate đã khóa

```powershell
uv sync --offline --locked
uv run --offline --locked python -m research.phase4_close --check ../docs/ai-agent/04-proposed-method/candidate_manifest.json
```

Lệnh trên kiểm digest, Git base revision, runtime, code/data/dependency inventory và hash artifact. Changed traced input cần candidate version mới. Báo riêng thay đổi tracked workspace nếu source inventory vẫn khớp.

## Lệnh closeout đã chạy

```powershell
@'
from pathlib import Path
from research.phase4_close import code_inventory
from research.phase4b import write_json
p = Path(".runs/phase4-close-final")
p.mkdir(parents=True, exist_ok=True)
write_json(p / "inputs-before.json", code_inventory())
'@ | uv run --offline --locked python -
uv run --offline --locked python -m research.phase4a --output .runs/phase4-close-final/4a
uv run --offline --locked python -m research.phase3e --output .runs/phase4-close-final/3e --checkpoint .runs/phase4-close-final/3e.sqlite3
uv run --offline --locked python -m research.phase4c --output .runs/phase4-close-final/4c
uv run --offline --locked python -m research.phase4d --output .runs/phase4-close-final/4d
uv run --offline --locked python -m research.phase4e --output .runs/phase4-close-final/4e
uv run --offline --locked pytest -q --junitxml .runs/phase4-close-final/tests.xml
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked python -m research.runner --validate
uv run --offline --locked python -m research.phase4_close --replays .runs/phase4-close-final
uv run --offline --locked python -m research.phase4_close --check ../docs/ai-agent/04-proposed-method/candidate_manifest.json
uv run --offline --locked python -m research.gate_b_probes --help
uv run --offline --locked python -m research.gate_b_probes strict-slots --output .runs/phase4-close-final/gate-b-v3-plan.json
```

Lượt chạy build lock mặc định ghi bộ closeout vào docs. Khi tái lập để đối chiếu, dùng replay directory mới và thêm `--output .runs/phase4-close-final/rebuilt-lock` để giữ bản khóa được bàn giao. Audit đối chiếu inventory trước/sau replay, kiểm hash archive 4A–4E và kiểm training/validation disjoint theo family. Nó so 500 rows baseline, 400 rows 4B qua comparator 4C, 500 rows 4C, 217 rows 4D, 200 rows 4E và 34 shadow rows. So stage, tool/action, HTTP code/payload synthetic, status, dữ liệu oracle và cost. Với block có selector/plan/transition traces, so thêm các trường đó. Loại runtime timing và opaque run digest khỏi so sánh. [Audit](closeout-evidence/audit.json) · [JUnit](closeout-evidence/tests.xml)

Smoke trước lượt final chạy hai lần với `uv run --offline --locked python -m research.runner --seed 0 --output .runs/phase4-close/smoke`. Lượt thứ hai dùng lại cả 25 kết quả theo checkpoint.

## Preflight cho Phase 5

Giữ phase4a artifact và all-development fit đã khóa làm đầu vào cho evaluation độc lập. Các lệnh trên là dev runner, chưa có tham số dùng để mở held-out an toàn. Trước formal block cần evaluator runner tách theo approved split và manifest schema, kiểm family overlap theo metadata, khóa input/output/score version và chạy smoke dev bằng runner đó. Khi mở lock mới, lưu git/diff/code hash, dataset/split, model, prompt/tool schema, cap và permit phù hợp; chạy lại block dev liên quan và lưu audit độc lập. Phase 5 live cần cho phép riêng. [Execution matrix](phase_5_execution_matrix.md)
