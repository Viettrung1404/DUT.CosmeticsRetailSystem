# Priority function

Cho optional action a đủ điều kiện trên observation s, p là P(meaningful | features(s,a)) do estimator đã khóa trả về. n là số basket hash khác nhau chịu ảnh hưởng. Weight bằng 1 + 0,25 × min(3, max(0, n−1)). Priority bằng p × weight / c. Impact chỉ được nhân một lần, giới hạn weight 1,75. Primary label là hợp các lợi ích và đã gộp tác động shared evidence. Công thức là heuristic có thể kiểm nghiệm trên RQ4.

c là simulated adapter attempts theo 3d-adapter-fanout-v2. Directory/detail/ingredient có cost 1. Stock/preview có cost 2 vì bao gồm STORE lookup ở adapter. Detail prerequisite được dispatch một lần và tính ở lần đọc đó; ingredient chỉ được chấm sau khi prerequisite đạt. Phase 4A dùng dependency tuần tự. Logical tool calls, runtime và tokens có ledger riêng. Nếu sau này thêm bundle thì cost là tổng các dispatch chưa có theo key đã dedup, kèm version quyết định nghiên cứu.

Xếp descending priority, rồi ascending cost, rồi action ID theo thứ tự từ điển. p=0 có điểm 0; nếu mọi action có điểm 0 thì tie-break vẫn xác định. Unknown/nonpositive cost, action không đủ điều kiện và mandatory action không vào bảng xếp hạng. Khi tài nguyên cạn, registry ngừng trả action đủ điều kiện và common executor xử lý terminal reason theo ledger. Final reserve, authorization, invalidation, repair và final gate thuộc common executor.

- E-static sẽ khóa estimator và vector/priority của từng action trong tập ứng viên khai báo tại initial observation. Action chưa đủ prerequisite có thể được precompute feature/score và nằm ngoài bảng xếp hạng cho tới khi runtime cấp eligibility. Tập action theo phạm vi ban đầu gồm các key dù lúc đó đang bị dependency hoặc reserve chặn. Trường hợp action thật sự mới ngoài tập ban đầu dùng quy tắc fallback khóa trước. Refresh trạng thái eligibility, scope, deadline, reserve và invalidation sau mỗi observation.
- E-adaptive sẽ dùng cùng estimator, objective, action registry, executor và budget. Trích lại features và chấm lại optional eligible actions sau mỗi observation. So sánh với E-static để cô lập tác động của cập nhật priority.

Phase 4A cung cấp feature extractor, xác suất, priority và deterministic sort key. Hai policy là đặc tả cho giai đoạn tiếp theo. [Scoring code](../../../../ai-service/app/verification_utility.py)
