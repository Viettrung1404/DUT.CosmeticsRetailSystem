# E-static · policy specification

Phase 4B dùng RQ4 và quyết định 3F/4A mới hơn master plan. Comparator chính là H trên B0 gold slots, declared candidate pool C. A/F là đối chứng bổ sung. Primary cost offline là simulated adapter attempts 3d-adapter-fanout-v2. E-static là đối chứng để tách tác động cập nhật priority ở 4C. Cap 7/10/14 là block chính; cap 100 là chẩn đoán. [Master plan](../../../3-planning/glowup-ai-agent-master-plan.md) · [RQ4](../../02-literature-review/07_refined_research_questions.md) · [Protocol](../../02-literature-review/08_experimental_protocol.md) · [Contract 4A](../4a-evidence-and-estimation/07_priority_function_specification.md)

## S0 và action universe

S0 được lấy một lần, ở cuối B0.start trong T0. Tại đây executor đã nhận slots, quyền, principal/STORE, candidate pool hữu hạn, giá trị/trạng thái các lần đọc đã thực hiện, đồng hồ stage, ngân sách còn lại và final reservation. Chỉ evidence đúng scope, đủ nguồn và còn hiệu lực được dùng để thỏa predicate. Feature thiếu giữ missing/null theo schema 4A. S0 không chứa gold outcome, oracle, bản ghi fixture chưa đọc, lịch fault ẩn hoặc world T1.

T0 acquisition là đường B0 chung của bốn arm. Đọc directory, đọc detail/ingredients của giỏ đầu nếu có hard ingredient exclusion, đọc preview cho giỏ duy nhất có monetary constraint hoặc cho nhánh chọn initial basket theo preference khi áp dụng. Ledger tính ngay từng dispatch, trước khi freeze. Directory/detail/ingredients tính một modeled adapter attempt, preview tính hai. Mỗi dispatch tính một logical call. Bản thân việc tạo snapshot và score chỉ dùng CPU. Trong block này các quyết định selector diễn ra ở T1. Lookup, protocol và ca dừng sớm trước hết T0 không cần bảng điểm.

Universe đóng theo metadata của toàn bộ declared C tại S0. Action registry tạo key cho SKU dùng chung và basket hash trước khi lọc theo pruning, prerequisite, duplicate hoặc reserve. Một action đang chờ detail, đang bị reserve chặn hoặc đang thuộc giỏ bị loại ở T0 vẫn có thể có rank. Key theo operation và SKU/STORE/basket hash, trong phạm vi principal và STORE của nhiệm vụ. Đổi edition hoặc phát hiện evidence stale điều khiển eligibility; chúng không tạo rank mới cho cùng action key.

## Quy tắc chọn

```text
S0 = observation sau initial reads đã tính phí vào ledger
for a in declared_registry(S0):
    p = M1(features_4A(S0, a))
    score[a] = p * shared_impact_weight_4A(a, S0) / cost_v2(a, S0)
    rank[a] = (-score[a], cost_v2(a, S0), action_id(a))
freeze rank for the entire task

khi solver cần thêm evidence:
    options = common_registry(current_observation) lọc theo frontier và eligibility
    gắn rank đã khóa cho mỗi key biết trước
    với key mới cùng scope, rank = (0, cost_v2(theo operation), action_id)
    dispatch option có rank nhỏ nhất và hạch toán theo cost thực của ledger
    cập nhật evidence, invalidation, candidate feasibility và reserve
    chuyển final/repair hoặc dừng bằng executor chung khi có đủ điều kiện
```

Rank lưu bất biến và không reset khi sang T1, đổi giỏ, repair, đổi evidence hoặc số dư. Sau S0 không gọi lại predictor hay feature extractor. Eligibility và phạm vi tác động dùng thông tin hiện tại. Loại một option khỏi danh sách chỉ bỏ option đó; thứ tự tương đối còn lại giữ nguyên. Ledger kiểm chi phí dispatch hiện tại. Với action ngoài universe, fallback chỉ phụ thuộc operation/key và cost model đã khóa. Trace ghi cả lần fallback được đưa vào danh sách và lần được chọn. Tại S0, estimator missing/invalid cho score 0 và reason riêng. Action có cost không phải số nguyên dương, sai scope, không eligible hoặc mandatory không được rank. Thiếu estimate không miễn một hard check.

## Code mapping và 4C

- FrozenSelector thực hiện freeze, tra rank, tie-break và trace. Scoring tái sử dụng feature schema, M1 và shared weight của 4A. Harness xác minh SHA-256 của model/schema trước chạy. [Selector](../../../../ai-service/app/static_verification.py) · [Scoring](../../../../ai-service/app/verification_utility.py)
- Baseline giữ candidate pool, solver inspect, TTL/source rules, dispatch, gate và repair chung. A/F/H đưa probes theo thứ tự cũ; E-static để selector chọn acquisition từ frontier rồi cùng inspect đọc snapshot. Probe không cần thiết sau pruning hoặc sau khi giỏ đủ bằng chứng bị loại khỏi frontier. Ledger ghi reserve stop không charge một lượt chưa dispatch. Nếu thiếu evidence và không còn kiểm hữu ích, giữ UNKNOWN hoặc status nguồn tương ứng. [Executor](../../../../ai-service/app/deterministic.py) · [Registry](../../../../ai-service/app/evidence_state.py) · [Ledger](../../../../ai-service/research/environment.py)
- Điểm nối 4C là selector_factory nhận ObservationState và trả ActionSelector(state, options). Giữ cùng model M1 đã hash, feature schema v1, weight/cost/tie-break, acquisition frontier và initial reads. Thay cách tạo priority của selector bằng tính trên state hiện tại. Giữ E-static nguyên vẹn trong ablation, kể cả fallback và log. Manifest ghi version 4b-task-frozen-v1, cost model và cấu hình replay. [Harness](../../../../ai-service/research/phase4b.py) · [Manifest](artifacts/manifest.json)
