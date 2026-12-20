# Phase 2 · Báo cáo và decision log

**Đề xuất PASS WITH CONDITIONS.** Phase 1 đã được chủ dự án phê duyệt theo external review 9,1/10 và bảy quyết định phạm vi. Phase 2 hoàn tất scoping review cùng experimental protocol đề xuất. Chưa có dữ liệu để khẳng định policy thích nghi tốt hơn, mới về thuật toán hay phù hợp cho traffic thực.

| Decision | Resolution và lý do |
|---|---|
| D01 · Phạm vi | Đã ghi quyết định một STORE, ngân sách là tiền hàng sau ưu đãi, không phí ship, mặc định 0 điểm. Đây là phê duyệt nghĩa nghiên cứu; contract preview thật vẫn cần kiểm. |
| D02 · Dữ liệu | Tách real/live, artifact và synthetic. Thiếu full INCI đúng SKU/edition → UNKNOWN cho claim loại trừ khi không có bằng chứng dương để bác. DB test và full INCI tiếp tục là gate cho claim tương ứng. |
| D03 · Seed và người dùng | 24 ca approved chỉ cho dev; dùng literature + repo + scenario, chưa khảo sát. Không suy tần suất khó khăn, usability hay hiệu quả khách thật. |
| D04 · Ngân sách | Bổ sung LT/LE/APPROX/SOFT và hai kiểm tra tại đúng 360.000 đồng trong đặc tả và seed. Không tạo thêm held-out. |
| D05 · Điểm số | Chốt mẫu số status accuracy, task success, safe failure, verified coverage trong protocol; U20 có thể dừng đúng và vẫn trượt goal. |
| D06 · Quyền | U22/U24 là protocol cases, kiểm status/route contract, metadata leakage, outbound payload và mutation. Không cộng hai ca vào TSR. |
| D07 · Anti-abstention | Mọi kết quả cost đi cùng coverage, TSR và false-verified (mẫu số 0 là N/A). Đề xuất ghép cặp E với H để quyết định có cần policy phức tạp hơn. |
| D08 · Prior art | ComboShoppingBench đã đánh giá basket/coupon/đa nghiệm; Concord và EnvTrustBench đã xử lý stale/overtrust. Hướng khả thi là đo trade-off trên cùng final gate; RQ1–RQ4 provisional. |
| D09 · Đề nghị đối với v2 | Xin duyệt RQ4 là primary confirmatory candidate, H là comparator chính, A/F vẫn bắt buộc; thêm H vào block offline, không tăng cloud cap. Giữ nguyên văn master plan trong lượt này. |
| D10 · Chi phí và tiến độ | 0 đồng phí dịch vụ phát sinh trong Phase 2. Chưa mở Phase 3, chọn model, dựng runtime hay chạy benchmark. |

**Acceptance.** Phương pháp, log screening, mức đọc và thư mục 30 nguồn có ở 01–03 và 11; năm core có phân tích từ toàn văn. Ma trận 04 bao phủ 11 chiều. Tài liệu 05–07 phân biệt engineering/adaptation/claim, bốn verification policies và giả thuyết bác bỏ được. Protocol 08 có component/end-to-end, paired CI, independent oracle, drift và cap. Thiết kế 09 có schema, adjudication và chống leakage. Tài liệu 10 lượng hóa request/token và đường offline. Không tạo dataset hoàn chỉnh hay kết quả thực nghiệm.

**Giới hạn và gate.** Đây là review định hướng có một lượt screening, một số paper chỉ tra abstract/metadata. Trước claim novelty cần đọc sâu Concord/EnvTrustBench và mở rộng tìm kiếm chuyên ngành; trước block live cần DB test, quyền sử dụng và evidence provenance. Trước mở test, khóa model, n, ngưỡng cải thiện có ích, coverage/TSR guardrail, biên an toàn, family split và ngân sách bằng pilot trên dev. Để mở Phase 3 cần chủ dự án duyệt protocol và comparator, xác nhận ai duyệt annotation/cost và cho phép triển khai riêng. Có thể bắt đầu baseline offline sau phê duyệt dù cohort live còn bị chặn.

**Bộ bàn giao.** [01 Phương pháp](01_literature_review_methodology.md) · [02 Search log](02_search_log_and_screening.md) · [03 Related works](03_foundational_and_related_works.md) · [04 Ma trận](04_literature_comparison_matrix.md) · [05 Research gap](05_research_gap_and_contributions.md) · [06 Policy](06_proposed_method_candidates.md) · [07 RQ](07_refined_research_questions.md) · [08 Protocol](08_experimental_protocol.md) · [09 Benchmark design](09_benchmark_design_and_annotation.md) · [10 Chi phí](10_free_tier_research_feasibility.md) · [11 BibTeX](11_references.bib).
