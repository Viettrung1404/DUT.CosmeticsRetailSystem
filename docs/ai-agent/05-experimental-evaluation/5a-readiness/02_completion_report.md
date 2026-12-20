# Phase 5A · Báo cáo hoàn thành

## Điều kiện bàn giao

**Mốc bàn giao Phase 5A.** Phase 5A bàn giao candidate offline có thể xác minh, protocol đề xuất, power sensitivity và công cụ kiểm inputs. [Candidate](candidate.json) · [Protocol và SAP](01_protocol_and_analysis_plan.md) · [Bằng chứng kiểm thử](test-evidence.json)

**Đối chiếu ngày 02/12/2026.** Gate B CLOSED/PASS trên development. Các receipt live của revision cũ ở phần dưới là bằng chứng lịch sử. Replay hiện hành khớp archive Phase 3E và Phase 4, và 34 artifact refs của candidate v2 còn đúng hash. Checkout hiện hành có source/runtime drift, nên chạy offline đúng v2 qua escrow hoặc khóa riêng candidate kế nhiệm. Block L vẫn khóa do chưa có evidence tích hợp live đúng release. Phase 5B có bản draft, còn chờ review/chấm mù, adjudication, seal và phê duyệt khoa học trước Phase 5C. Giữ H − E-adaptive, endpoint simulated adapter attempts, cap 14 và điều kiện formal đã ghi. [Handoff đối chiếu](gate-b-freeze-handoff.json) · [Final audit Gate B](../../03-baseline/3f-baseline-hardening/10_gate_b_final_report.md) · [Tiến độ Phase 5B](../5b-independent-benchmark/02_completion_report.md)

| Fingerprint | SHA-256 |
| --- | --- |
| Candidate v2, canonical content | `042e76a29e4313f5a0a6c2e90ac06cb12937c4d0c34570799a89a74f76452075` |
| Runtime dependency closure | `2d9590bc47c17d1c5399c045a41c858864d7c6677d4e751a9ece56b446bcdfff` |
| Frozen H/F | `9c3f974f2fc4545ea769b8b310e7c0013fec98f1d2a94bf5a556f391dd9b6fde` |
| Protocol | `766c7488be122ab70bf32a729f65027347bfb8d4193ff4ec3f9952eb689a51cc` |
| Raw development smoke | `9eeebb6f6848096bc27c2495189f86b6a02689bbf6a137c1ff1c76f7bc06fe75` |
| Semantic digest, hai lượt tính độc lập | `37bda3e8ac60a07b8682f9b9f802db96b5f7b30215a340c0f8a1d33ef630e8e5` |

## Đối chiếu candidate và Gate B

Đối chiếu Phase 4 trên Git base `01aaa6c42b2e5cb60203d82a2cf9da32177d43d8`. Git theo dõi thay đổi backend, mobile và .gitignore ở snapshot này. AI service và hồ sơ nghiên cứu local nằm ngoài Git index, vì vậy dùng inventory theo byte và bản export để định danh thay đổi. Parent pin 63 đường dẫn. Khi bỏ 4 tài liệu Markdown và 1 migration SQL, phạm vi 58 file của external review cho 53 khớp và 5 lệch trước các sửa đổi Phase 5A. Cả 5 bản hiện hành khớp từng byte với file tương ứng trong `ai-service.zip`. Lệnh legacy `research.phase4_close --check` trả `runtime dependency scope changed`. Parent và raw archives được giữ nguyên. [Parent](../../04-proposed-method/candidate_manifest.json) · [Hash diff và lineage](reconciliation.json)

| File lệch trước Phase 5A | Phạm vi xác minh trên source hiện hành |
| --- | --- |
| `app/llm_gateway.py` | Thuộc dependency closure của runtime. Gateway có revision, reasoning, compact wire và strict validation. Thay đổi có thể đổi request bytes, response acceptance và provider usage. |
| `app/slot_wire.py` | Thuộc dependency closure của runtime. Schema/profile, prompt guidance theo catalog, kiểm duplicate JSON và mapper domain có thể đổi slot output. |
| `research/llm_baselines.py` | Phase 3C B0-LLM/B1/B2 dùng slot request, prompt/schema và action envelopes đã cập nhật. Liên quan kết quả live. |
| `research/phase3c.py` | Bổ sung protocol/transport cho live Gate B, giữ đường mock để đối chiếu development. Không gọi từ offline verification B0. |
| `tests/test_slot_wire.py` | Thay đổi regression coverage quanh contract v3 và mapper. Có mặt trong inventory verification, ngoài runtime closure. |

Hash của 5 bản parent có trong manifest cũ. Repo không cung cấp bytes parent tương ứng qua Git hoặc hai file export được kiểm, nên evidence là diff theo hash và tính năng trên source hiện hành, cùng các receipt theo revision. Không thể dựng line diff lịch sử hoặc quy từng dòng cho một commit. Các thay đổi live được xem là khác revision có thể ảnh hưởng semantics. Việc phân loại tương đương chỉ áp dụng cho các matrix offline đã replay. Candidate kế nhiệm pin code, source closure, Git diff provenance, runtime default, prompt source/schema, Python 3.14.2, uv.lock, phiên bản scoring và model/provenance. H giữ mặc định vận hành. E-adaptive/M1 giữ vai trò research candidate. E-static giữ S0 để làm đối chứng cơ chế. [Candidate](candidate.json)

Replay 200 rows bằng Phase 3C mock hiện hành có các metric khác archive **Phase 3C gốc**. Trong raw gốc, U02/U03 đi qua baseline parser hoặc mock và trượt goal, U22/U24 đi qua mock và trượt protocol. Source hiện tại chạy `guarded_route` trước `query`: U02/U03 verified qua ngữ cảnh tin cậy, U22/U24 terminal theo protocol trước mock. Số mock requests B0-LLM/B1 giảm 25→21 và B2 giảm 41→35 ở mỗi cap, dẫn tới thay đổi denominator, slot và token. Đây là thay đổi semantics đã được Phase 3F ghi nhận. Matrix 3E replay khớp archive chốt Phase 4, gồm các arm mock đã harden. Điểm gốc Phase 3C vẫn thuộc phiên bản cũ. [Phase 3F reevaluation](../../03-baseline/3f-baseline-hardening/05_baseline_reevaluation.md) · [So sánh Phase 3C](test-evidence.json)

**Gate B tại thời điểm bàn giao Phase 5A.** Receipt backend closeout ghi NestJS/DB 35/35, Phase 3F adapter 21/21, handoff Python 21/21, có 401 sau logout và rotation. Bốn hash của backend closeout khớp checkout hiện hành. Đối chiếu receipt auth đa instance khớp 19/20 file, với `validate.cjs` đã đổi khi bổ sung assertion rotation. Ở Groq, `slot-wire-v3-low-catalog-roles` có pilot 5/5 và 100/100 case development được chấm, nhưng B2 không thực thi action trong ma trận đó. Receipt mới hơn `slot-wire-v3-low-catalog-descriptions-actions` cho một case U04 với 4 lượt `detail` HTTP 200 được chấp nhận, terminal `insufficient_evidence`. Artifact kế tiếp là plan 5 probe chờ quota. Runtime digest hiện tại khác digest trong live-readiness Phase 4E. Chưa có pilot capability đủ block và development trên cùng revision mới, hay evidence integrated public runtime của đúng release. Phase 5A dùng receipt hiện có, thực hiện 0 request LLM/backend live. [Gate B mới nhất](../../03-baseline/3f-baseline-hardening/10_gate_b_final_report.md) · [Bằng chứng backend](../../03-baseline/3f-baseline-hardening/results/gate-b-closeout-backend/verification.json) · [B2 action receipt](../../03-baseline/3f-baseline-hardening/results/gate-b-autonomous-development-action-hint-check.json)

## Tiêu chí nghiệm thu

| Hạng mục | Kết quả |
| --- | --- |
| M1, features, calibration | Replay scratch khớp bytes của calibration, model, feature schema và synthetic-scenarios. Evaluation khớp ngoài timing. 6.234 train rows thuộc 32 families và 2.685 validation rows thuộc 15 families, tách theo family. Không cập nhật model artifact. |
| H/F | Reproduce development-only fit để so đúng digest Phase 4. Runner chỉ đọc `all-development` đã khóa cho H/F, giữ policy flags và TTL. Các reproduction Phase 4 vẫn dùng thiết kế leave-one-family-out lịch sử. |
| Regression lịch sử | 500 rows baseline 3E, 400 rows 4B qua 4C, 500 rows 4C, 217 rows 4D, 200 rows 4E và 34 shadow rows khớp. Audit kiểm outcome, oracle, simulated dispatch, cost và selection/planning/transitions áp dụng. Timing và opaque run IDs bị bỏ khỏi replay comparison. |
| Suite và static checks | Full pytest 253 PASS, gồm 14 ca Phase 5. Ruff lint toàn service đạt. Format check cho file Phase 5A đạt. Format check toàn service báo 2 file Gate B hiện hành. |
| Runner và data gate | Kiểm hash candidate, protocol, source và artifacts. Phân loại block, từ chối live, từ chối formal thiếu registry, dữ liệu sai split/leakage hoặc cấu hình budget/version sai. Không dispatch trước preflight. Cấu hình mới dùng SQLite commit mỗi cell, lưu raw JSONL có hash và semantic digest. |
| Smoke | Chạy đủ 500 cells trên 25 development tasks tại 4 cap với frozen H/F và M1. Checkpoint dùng lại 500/500 cells với raw hash giống hệt. Hai lượt tính độc lập có cùng semantic digest. Smoke kiểm hạ tầng và dùng fit toàn dev, khác với fit leave-one-family-out của archive. |
| Readiness khoa học | Chưa có ngưỡng RQ4 đã duyệt. 96 families có thể hỗ trợ cost estimation nhưng thiếu power cho joint claim với các biên đề xuất. Chưa mở held-out và chưa chạy Phase 5B hay formal. |

Thay đổi source tại `research/phase5.py`, `phase5_inputs.py`, `phase5_lock.py`, `phase5_stats.py` và `tests/test_phase5.py`. `research/dataset.py` nhận split `held-out` và kiểm split của family khớp task. `research/phase3b.py` từ chối calibration đầu vào held-out. `research/phase3b.py` và `phase4b.py` hỗ trợ metadata terminal khi Phase 5 bật, giữ format và behavior mặc định của replay lịch sử.

### Tái lập

Chạy từ `ai-service`. Dùng cache dự án vì uv cache mặc định của sandbox báo lỗi ghi. Lệnh `--seal-from` đã dùng một lần lúc tạo candidate và từ chối ghi đè candidate đã khóa.

```powershell
$env:UV_CACHE_DIR = Join-Path (Get-Location) '.runs/phase5a-uv-cache'
uv run --offline --locked python -VV
uv run --offline --locked python -m research.phase4a --output .runs/phase5a-final/4a
uv run --offline --locked python -m research.phase3e --output .runs/phase5a-final/3e --checkpoint .runs/phase5a-final/3e.sqlite3
uv run --offline --locked python -m research.phase4c --output .runs/phase5a-final/4c
uv run --offline --locked python -m research.phase4d --output .runs/phase5a-final/4d
uv run --offline --locked python -m research.phase4e --output .runs/phase5a-final/4e
uv run --offline --locked pytest -q --junitxml .runs/phase5a-final/tests.xml
uv run --offline --locked ruff check .
uv run --offline --locked python -m research.runner --validate
uv run --offline --locked python -m research.phase5_lock --seal-from .runs/phase5a-final
uv run --offline --locked python -m research.phase5_lock
uv run --offline --locked python -m research.phase5 --output .runs/phase5a-final-smoke
uv run --offline --locked python -m research.phase5 --output .runs/phase5a-final-smoke
uv run --offline --locked python -m research.phase5 --output .runs/phase5a-final-replay
```

Giữ scratch directories riêng khi tái lập để tránh ghi vào archive. Phase 4A tạo lại các artifact calibration trong scratch để đối chiếu byte. Lệnh Phase 5 đọc frozen M1 và fitted H/F. Các outputs SQLite và raw JSONL là local workspace evidence. Báo cáo hash gắn với exact candidate, config, protocol và run. [Snapshot và regression audit](reconciliation.json) · [Kết quả JUnit](regression-tests.xml) · [Smoke và replay hashes](test-evidence.json)

### Giới hạn còn lại

- Runner formal Phase 5A triển khai block V offline. Routing và ablation dùng dev paths Phase 4D/4E. Các phép so formal khác cần scope và runner phù hợp trước khi dùng. Live chưa có endpoint tích hợp hoặc permit cho đúng release.
- Dataset parser hiện hỗ trợ fixture synthetic có dữ kiện hữu hạn, tránh nhầm với quyền sử dụng catalog/PII thật. Similarity tự động phát hiện exact và lexical near-duplicate. Lineage ngữ nghĩa, quality annotation, quyền sử dụng dữ liệu và split ownership cần người duyệt độc lập.
- Deadline hiện là wall-clock của executor. Replay dev kiểm bằng semantic digest, loại thời gian đo. Tác vụ sát deadline có thể khác termination trên máy khác. Trường `deadline_exhausted` cho biết deadline đóng khi bắt lỗi ngân sách, còn response vẫn giữ status chuẩn của oracle. Trace ghi riêng adapter status 504.
- Bootstrap suy biến, strata ít family, unknown resources hoặc ít claim đều giới hạn quyết định joint claim. Kết quả Phase 4 là development, kể cả khi tái lập hoàn toàn. Không có bằng chứng superiority hay non-inferiority ngoài development.
