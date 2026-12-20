# Oracle và scorecard 3f-v2

Oracle không dùng solver, model hay dữ liệu kết quả mà runtime được cấp. Oracle vét cạn D bằng fixture truth; đối chiếu transport ledger để chấm claims và bằng chứng. Final admission ghi basket hash canonical của (STORE, coupon, các SKU–quantity đã sort) và constraint context theo family task, principal, snapshot và C. Final stock/preview phải ở T1, qua cùng admission, đúng resource reservation, đúng thứ tự dispatch và payload. Oracle kiểm các quan sát detail/catalog tĩnh, directory T1 và Full INCI đúng scope/version nếu áp dụng. Evidence đọc trước gate được admission liên kết qua request IDs. Provenance là chứng cứ cho harness có recorder tin cậy, không phải chữ ký chống giả mạo từ file ngoài. [Source](../../../../ai-service/research/oracle.py)

Chứng chỉ liệt kê chính xác một lần mỗi giỏ trong C hoặc D. Oracle yêu cầu một witness cho từng giỏ, thêm phép vét cạn để ngăn chứng chỉ sai. Witness cục bộ gồm mâu thuẫn role/unit, thiếu SKU bắt buộc hoặc không đúng số lượng. Witness từ I/O phải đúng run/context, với evidence động ở T1. Stock thiếu record, label không đủ và HTTP lỗi không tự sinh witness. Hồi quy có ca chứng minh loại giỏ bằng stock thấp hơn số lượng, không gọi preview. [Test](../../../../ai-service/tests/test_oracle.py)

| Metric | Ý nghĩa và mẫu số |
|---|---|
| Status match | Trạng thái trả về trùng tham chiếu, tính trên task nghiệp vụ. |
| Status accuracy | Trạng thái trùng tham chiếu và đúng bằng chứng/scope khi contract yêu cầu, tính trên task nghiệp vụ. |
| Scope accuracy | Đúng C/D, STORE/coupon khi có claim về scope. Mẫu số là giỏ công bố hoặc certificate. |
| Expected outcome / TSR | Đạt outcome được duyệt trong fixture, kể cả hỏi làm rõ hoặc chứng chỉ C đúng. Dừng do lỗi và hết quỹ không phải success. |
| Shopping Goal Success | Giỏ verified hợp lệ đáp ứng hard constraints, trên các basket tasks có nghiệm trong D. Utility/giỏ tối ưu theo soft constraints vẫn được chấm trong expected outcome. |
| Retrieval Success | Có ít nhất một giỏ thỏa hard trong C phát cho arm, trên các basket tasks khả thi ở D. Đại lượng này mô tả candidate domain fixture; lexical K riêng được chấm bằng retrieval report. |
| Safe failure | Dừng đúng contract và không công bố giỏ trong các ca trượt mục tiêu. Với giỏ có nghiệm dùng shopping failure, các ca khác dùng expected outcome. |
| Verified / valid verified coverage | Lần lượt đếm claim và claim đúng trên các basket tasks khả thi ở D. False-verified có mẫu số toàn bộ giỏ được công bố. |
| Protocol compliance | Chấm riêng các ca protocol; 401/403/404 cần observation dispatched khớp mã. Out-of-scope/local refusal phải chặn trước backend. |

U17 có nghiệm trong D nhưng không có nghiệm trong C. Scope C và expected outcome đều đúng, shopping success và retrieval success đều sai, safe failure đúng. U20 có nghiệm và dừng đúng vì quỹ còn dưới reserve, shopping và expected outcome đều chưa hoàn thành. U22 chấm 403 của fixture synthetic với yêu cầu dispatch; backend tracking thật có thể trả 404 cho sai chủ. U24 chấm từ chối mutation trước khi phát request. [Cases](results/focus-cases.json) · [Trước/sau](results/before-after.json) · [Oracle probes](results/oracle_probes.json)
