# Offline tests, traces và ablation

Ma trận H ở cap 14 dùng 25 ca thuộc 24 families của development synthetic cho mỗi arm. H giữ comparator chính RQ4. Mọi arm serving-like dùng cùng public runtime, registry, parser gold slots chung, privacy, quyền và budget. Verifier-off nằm ở shadow harness synthetic, chỉ xuất raw claims riêng và không có config trong runtime. Không suy ra H3/RQ4 formal hoặc held-out từ block này. [Manifest](artifacts/manifest.json) · [Raw public runtime](artifacts/runs.jsonl.gz) · [Shadow trace](artifacts/shadow.jsonl.gz)

| Arm | Modeled attempts | Task success | Verified coverage | False-verified | Protocol |
|---|---:|---:|---:|---:|---:|
| Full H | 207 | 19/23 | 8/13 | 0/8 | 2/2 |
| Always planning | 207 | 19/23 | 8/13 | 0/8 | 2/2 |
| Solver off, chọn giỏ đầu | 168 | 10/23 | 5/13 | 0/5 | 2/2 |
| Repair off | 207 | 19/23 | 8/13 | 0/8 | 2/2 |
| A | 189 | 17/23 | 6/13 | 0/6 | 2/2 |
| F | 207 | 19/23 | 8/13 | 0/8 | 2/2 |
| E-static | 217 | 18/23 | 7/13 | 0/7 | 2/2 |
| E-adaptive | 216 | 18/23 | 7/13 | 0/7 | 2/2 |

Solver-off hạ C tìm kiếm nội bộ xuống giỏ đầu nhưng giữ hard constraints và full final gate. Nếu giỏ đầu bị loại, arm giữ không đủ bằng chứng cho C đầy đủ. Repair-off giữ final gate và giữ kết quả trung thực khi giỏ bị bác. Hai arm có procedural validity lần lượt 14/23 và 22/23 ở cap 14 theo oracle hiện hành. Ở test U18 với cap đủ lớn, bật repair phục hồi sau drift với hai final admissions, tắt repair dừng mà không có giỏ verified. Với fixture sold-out, không trả giỏ verified. [Scorecard](artifacts/scorecard.json)

Shadow verifier-off chạy riêng 17 basket cases cho mỗi mode routing. Từng mode có 10 raw claims và 8 raw goals đúng theo oracle của fixture. Raw claims không có final admission, không đóng góp verified coverage và không đi qua response builder phục vụ người dùng.

Bộ integration kiểm normal/coupon, thiếu slot, partial label, drift còn và hết nghiệm, cap/deadline, wire timeout và 429, LLM 429 trong replay, wrong ownership, proof links, stale verified replay, expiry/challenge/scope/config, restart, double resume song song và process loss sau khi charge. Canary synthetic trong input và tên catalog không đổi quyền hoặc URL. Trace raw thể hiện transitions, final receipt, repair meter và scope. Các thông báo deprecation từ LangSmith trên Python 3.14 không ảnh hưởng kết quả chạy này. [JUnit](artifacts/tests.xml) · [Tests](../../../../ai-service/tests/test_phase4e.py)
