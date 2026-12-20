# Phase 5C · Tái lập và kiểm chứng

Mở ZIP từ repository root. `SHA256SUMS.txt` kiểm file trong gói. `integrity-manifest.json` ghim các artifact kết quả và script. `raw.jsonl.gz` giải nén thành đúng bytes formal runner đã ghi. `expected-matrix.json` lưu identity được tính trước dispatch. SQLite checkpoint gốc nằm ở `ai-service/.runs/phase5c-formal-output/<run-id>/checkpoint.sqlite3`; ZIP kèm bản sao cho audit. `approval-receipt.json` và `execution-manifest.json` liên kết cấu hình, protocol đã materialize và admission cô lập. Gói kèm escrow và review archive Phase 5B để đối chiếu ancestry. Môi trường Python và dependencies được cài từ `uv.lock` ở checkout local trước khi chạy.

## Đối chiếu từ frozen raw

Chạy từ `ai-service` với scratch escrow đã xác minh và output gốc. Các lệnh này chỉ đọc raw/checkpoint và chạy evaluator.

```powershell
$d = '../docs/ai-agent/05-experimental-evaluation/5c-verification-policy-evaluation'
$runDir = (Get-ChildItem .runs/phase5c-formal-output -Directory).FullName
uv run --offline --locked python -IB scripts/phase5c/analyze.py .runs/phase5c-formal-escrow $d $runDir ..
uv run --offline --locked python scripts/phase5c/charts.py $d
uv run --offline --locked ruff check scripts/phase5c
```

## Lệnh đã dùng cho admission và dispatch

Lệnh `prepare` xác minh archive trước khi tạo scratch mới và evidence directory còn trống. Nó chấp nhận đường dẫn đến nguyên văn authorization của owner và yêu cầu root registry rỗng. Khi kiểm lại trên chính workspace này, dùng scratch/checkpoint hiện có. Lượt resume không được xóa checkpoint hoặc chạy lại các cell đã commit.

```powershell
$d = '../docs/ai-agent/05-experimental-evaluation/5c-verification-policy-evaluation'
$cfg = 'docs/ai-agent/05-experimental-evaluation/5b-independent-benchmark/finalization/sealed-v3/phase5c-exact-config.json'
uv run --offline --locked python -m scripts.phase5c.prepare .runs/phase5c-formal-escrow '<owner-authorization-file>'
uv run --offline --locked python -IB scripts/phase5c/execute_isolated.py .runs/phase5c-formal-escrow .runs/phase5c-formal-output $d $cfg
```

Lệnh regression được chạy từ `ai-service` của scratch escrow bằng Python 3.14.2 trong môi trường dependencies khóa, với `-m pytest -q --ignore=tests/test_slot_wire.py --ignore=tests/test_gate_b_development.py --junitxml <artifact-path>`. Tất cả 225 tests trong lượt này sử dụng fixtures không thuộc formal held-out.
