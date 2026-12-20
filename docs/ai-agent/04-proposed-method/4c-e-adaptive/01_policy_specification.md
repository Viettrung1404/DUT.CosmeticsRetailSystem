# E-adaptive · specification và ablation

Phase 4C giữ RQ4 theo protocol mới hơn master plan. Contrast chính là H với E-adaptive, A/F là đối chứng bổ sung. Contrast E-static với E-adaptive kiểm tác động cập nhật điểm trong cùng đường xếp hạng. Block B0 dùng gold slots, declared C, cap 7/10/14 chính và cap 100 chẩn đoán. [RQ4](../../02-literature-review/07_refined_research_questions.md) · [Protocol](../../02-literature-review/08_experimental_protocol.md) · [Bàn giao 4B](../4b-e-static/01_policy_specification.md)

## Cấu hình khóa

- Cùng M1 đã fit ở 4A, SHA-256 model và feature schema khớp manifest 4B. Score là xác suất meaningful × trọng số shared impact ÷ simulated adapter attempts. Trọng số bằng 1 + 0,25 × min(3, max(0, n−1)), n là số basket hash khác nhau chịu ảnh hưởng. Dùng cùng hàm tính và tie-break theo điểm giảm dần, cost tăng dần, rồi action key. Cost model là 3d-adapter-fanout-v2.
- Sau B0.start, cả hai selector nhận cùng S0 và xây cùng bảng điểm cho universe ban đầu, gồm key chưa eligible. E-static tiếp tục dùng bảng đó. E-adaptive dùng S0 để kiểm parity và nhận diện key ngoài universe. Khi chấm action đã biết, E-adaptive đọc features và impact từ snapshot hiện tại. M1 chỉ chạy inference. Artifact, prior và weights giữ nguyên trong và giữa các task.
- Hai arm dùng cùng solver, source rules, TTL, invalidation, action registry, eligibility, dispatch, budget, final admission và tối đa một repair. Initial reads dùng chung, hạch toán trước S0. A/F/H giữ lịch probe legacy qua cùng B0. Bằng chứng chạy lại 400 lượt đối chứng khớp archive 4B về kết quả, oracle, chuỗi đọc và chi phí. [Ablation config và hashes](artifacts/manifest.json)

## Điểm cập nhật và điều kiện dừng

```text
S0 = snapshot sau T0 acquisition đã hạch toán
reference = xếp hạng universe ban đầu bằng công thức 4A
while shared solver cần thêm evidence:
    state = observation state mới nhất sau observation hoặc invalidation
    options = registry lọc theo frontier, prerequisites, duplicate, quyền và reserve
    for check in options:
        nếu key ngoài universe, dùng late fallback 4B
        nếu key có trong universe, trích features hiện tại và chạy M1
        tính priority dùng cost model chung và unique affected baskets
    chọn theo tie-break đã khóa
    executor kiểm eligibility lại, dispatch và charge qua ledger
    journal ghi state hash, rank, budget before/after và observation
shared solver xử lý final admission, repair, certificate hoặc terminal stop
```

Decision point là ngay trước optional dispatch, sau khi executor đã áp dụng observation trước đó hoặc invalidation T1 và rà lại frontier. Khi đã đủ điều kiện final, executor chuyển sang mandatory checks. Selector không chạy cho những bước bắt buộc. Mỗi lần gọi selector tính lại toàn bộ eligible options. Điểm từ lượt trước chỉ được lưu để giải thích thay đổi, không được dùng để xếp hạng. Một probe có thể trả UNKNOWN hoặc lỗi nguồn, nhưng vẫn tiêu lần đọc và registry loại lần lặp cùng key/tick còn hiệu lực. Pruning và hiệu lực evidence có thể làm key dùng lại được ở stage mới. Giới hạn của ledger và số giỏ hữu hạn chặn vòng lặp.

Registry gộp checks dùng chung. Một reading cho SKU có thể loại nhiều giỏ. Hàm điểm áp dụng trọng số một lần cho tập basket hash dedup, không cộng utility theo từng giỏ hay hard predicate. Sau khi bị loại hoặc đủ bằng chứng, giỏ rời frontier cần đọc; eligibility và impact được dựng lại từ state theo contract. Missing conditional bucket dùng prior theo operation, sau đó global prior nếu thiếu operation. Invalid estimate hoặc late key được chấm 0 bằng fallback 4B. Score thấp hoặc 0 vẫn không miễn hard constraint, final check hay quyền. Nếu không còn nguồn phù hợp, executor giữ UNKNOWN hoặc dừng lỗi nguồn. Khi reserve chặn phép đọc còn cần, executor ghi budget stop. Chứng chỉ vô nghiệm chỉ khi có đủ witness trong phạm vi.

## Code mapping

- `POLICY_SELECTORS` ánh xạ A/F/H tới lịch legacy và E-static/E-adaptive tới selector factory. Tích hợp qua `selector_factory(ObservationState) → ActionSelector`. Routing/planning và orchestration có thể chọn cấu hình này ở các phase sau. Callback `observe_step` chỉ ghi receipt của dispatch đã được executor thực hiện. [Selector](../../../../ai-service/app/adaptive_verification.py) · [Common executor](../../../../ai-service/app/deterministic.py)
- Common scorer dùng `estimate_rank` và các hàm 4A. E-static giữ tham chiếu rank bất biến, E-adaptive tạo rank mới ở từng decision point. Không tạo solver hay nguồn evidence riêng. [Scorer](../../../../ai-service/app/static_verification.py) · [4A utility](../../../../ai-service/app/verification_utility.py)
- `python -m research.phase4c` ghi config, trace, scorecard và contrasts. Artifact 4B là mốc regression. [Harness](../../../../ai-service/research/phase4c.py)
