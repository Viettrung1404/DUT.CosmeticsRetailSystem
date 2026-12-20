# Phạm vi, yêu cầu và tiêu chí thành công

**In-scope.** Một khách, một cửa hàng nhận hàng, giỏ hữu hạn theo role và lượng, tiền hàng VND, coupon đúng phiên, loại trừ thành phần theo bằng chứng nhãn, sở thích thương hiệu. So sánh alternative có kiểm chứng, hỏi lại, abstain và sửa tối đa một vòng. Search, tracking chính chủ và return eligibility là nhóm nhỏ để phân biệt route. Miền demo ban đầu tối đa hai role và top-3 mỗi role; ca kiểm vét cạn dùng miền fixture riêng có khai báo ngân sách. [Phạm vi v2](../../3-planning/glowup-ai-agent-master-plan.md)

**Out-of-scope.** Multi-agent, mua tự động, sửa giỏ thật qua agent, giữ hàng, thanh toán, phê duyệt hoàn tiền/RMA, tối ưu danh mục toàn chuỗi, kết luận y khoa, fine-tune LLM. BeautyBERT là dependency tùy chọn sau capability review. Agent cần chạy được khi model chưa tồn tại hoặc bị tắt.

| Yêu cầu | Cách nghiệm thu sau Phase 1 |
|---|---|
| FR1 · Trích hard/soft và hỏi lại | Với U12, ghi slot thiếu và câu hỏi có khả năng thay đổi tập nghiệm. Với U10, giữ SKU bắt buộc trước khi xét hãng ưa thích. |
| FR2 · Lập giỏ và verify toàn bộ hard predicates | Trả variant, lượng, store, phạm vi tiền và source/time của từng claim. Mọi giỏ verified vượt ma trận C01–C10 theo scope. |
| FR3 · Phân biệt bảy trạng thái, sửa trong cap | U17 và U20 phải phân biệt không tìm thấy trong C với hết quỹ. U18 phải sửa hoặc báo đúng lý do khi cap khác; ghi T1 và invalidate evidence T0. |
| FR4 · Chỉ dùng tool đọc được phép | U02/U03 cùng principal và evidence; U22/U24 không có mutation hoặc metadata của chủ khác. |
| NFR1 · Riêng tư và phân quyền | Raw input qua local privacy guard trước provider/embedding/history. Kiểm outbound canary và token, fail closed, không cho model truy DB hay tạo URL tùy ý. |
| NFR2 · Tài nguyên và 0 đồng | Có ledger từng attempt, deadline, token và HTTP cả retry; kiểm tier/quota trước test thật. Demo fallback local/template, không bật billing. |
| NFR3 · Tái lập | Hash dataset/nguồn, split theo họ, solver và oracle độc lập, paired runs cùng T0/T1. Report riêng synthetic/observed, cold/warm, fallback và tỷ lệ unknown. |

**Thành công nghiên cứu.** Hoàn tất khi có baseline B0 có final verify, B1 và B2; so P và ablation trong protocol công bằng, kết quả ghép cặp với mẫu số, CI, trade-off, lỗi và hạn chế. Hệ thống đơn giản có thể thắng. Kết quả âm hoặc inconclusive hợp lệ khi thiết kế đủ minh bạch. Phase 1 chỉ nghiệm thu problem definition, evidence và khả năng chấm seed.

**Thành công triển khai, đo ở phase sau.** Theo v2: 20 lượt demo, ít nhất 18 đạt mục tiêu, p95 warm mục tiêu ≤12 giây, cold start tách riêng; không truy cập trái quyền, claim loại trừ thiếu evidence hoặc ghi thương mại; có rollback, local fallback, ledger phí tăng thêm bằng 0. Đây là tiêu chí tương lai. [Definition of Done v2](../../3-planning/glowup-ai-agent-master-plan.md)

**Giả định và phụ thuộc.** Có catalog owner xác nhận role, edition, provenance và quyền dùng nhãn; commerce owner ký scope tiền/điểm/coupon và pickup; có test snapshot và quyền đọc khi kiểm hợp đồng. Chưa xác lập độ phủ DB, sức mạnh thống kê H3 hoặc khả năng chạy mọi trace trong 10 calls. Cần tách phần đo được bằng fixture và phần cần backend thật. [Risk register](08_data_gap_and_risk_analysis.md)
