# Phase 5D · Kiểm lại phân tích

Từ `ai-service` với Python 3.14.2 và `uv.lock` đã cài offline:

```powershell
uv run --offline --locked ruff check scripts/phase5d
uv run --offline --locked python scripts/phase5d/analyze.py
uv run --offline --locked python scripts/phase5d/charts.py
```

Hai script chỉ đọc archives và formal results, rồi ghi outputs trong Phase 5D. `analyze.py` kiểm toàn bộ paths/hash của escrow, 69 hashes Phase 5C ZIP, raw SHA-256, archive file hashes, cardinality và số liệu đã khóa. Mỗi cap/arm tái tổng hợp attempts, strict success, coverage và false verified rồi đối chiếu formal scorecard. Kiểm cấp row đối chiếu adapter-cost sum với ledger. Freeze manifests và admission registry không do script này quản lý.

`dispatch-distribution.csv` có một dòng theo tool, stage và trạng thái final-bound trong mỗi experimental identity có dispatch. Ô không dispatch vẫn xuất hiện trong formal raw, `formal-reanalysis.json` và denominator của `robustness.json`. Cột `eligible` cho biết row vào primary pool hay protocol. Phân tích fixed strata lấy từ metadata đã seal. Các slice khác được đánh dấu overlapping hoặc outcome-conditioned trong robustness evidence.

ZIP giữ đường dẫn tương đối theo repository. `SHA256SUMS.txt` dùng để đối chiếu các member. [Evidence manifest](evidence-manifest.json) ghi hash nguồn. Phase 5C JUnit và archive checkpoints là lịch sử, nên không chạy lại chỉ để tái tạo chúng. Scratch verification đã dùng `research.phase5_lock.verify_candidate` trên escrow, với Python audit hook từ chối socket creation/process launch. [Read-only integrity receipt](isolated-integrity-check.json)
