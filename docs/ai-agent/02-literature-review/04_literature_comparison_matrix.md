# đối chiếu theo từng công trình

Mã cột: N yêu cầu ngôn ngữ tự nhiên; M lập kế hoạch nhiều phần tử; D môi trường thay đổi/tương tác có trạng thái; I evidence thiếu hoặc bất định; F temporal freshness; V chọn kiểm/quan sát thích nghi; K chi phí thu thông tin/đánh giá; R sửa sau phản hồi; T budget hành động/tool; O có oracle hoặc validator tách khỏi tác nhân; S có ứng dụng retail trực tiếp trong bài. ● chỉ có cơ chế hoặc analogue liên quan trong phạm vi đã đọc; · là chưa mã hóa được từ nguồn đã đọc. D không mặc nhiên là drift ngoại sinh, O không mặc nhiên là oracle độc lập mọi chiều. Bài thống kê đóng góp estimator ngoài 11 cột.

| Paper | N | M | D | I | F | V | K | R | T | O | S | Ý nghĩa đối với GlowUp |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [rag](https://arxiv.org/abs/2005.11401) | ● | · | · | · | · | · | · | · | · | · | · | Mô hình truy xuất và sinh câu trả lời cung cấp baseline một lượt; tài liệu được tìm thấy chưa xác minh giá tại T1. |
| [adaptiveRag](https://arxiv.org/abs/2403.14403) | ● | · | · | · | · | ● | ● | · | · | · | · | Chọn mức retrieval theo độ phức tạp câu hỏi; route của GlowUp còn phụ thuộc scope và ràng buộc. |
| [selfRag](https://arxiv.org/abs/2310.11511) | ● | · | · | ● | · | ● | · | · | · | · | · | Token phản tư hướng dẫn lấy tài liệu và tự phê bình; tín hiệu tự đánh giá không cấp chứng nhận tồn. |
| [dpr](https://arxiv.org/abs/2004.04906) | ● | · | · | · | · | · | · | · | · | · | · | Dual encoder tìm passage theo độ tương đồng; dùng đối chiếu recall với lexical ở cùng K. |
| [colbert](https://arxiv.org/abs/2004.12832) | ● | · | · | · | · | · | · | · | · | · | · | Late interaction giữ tương tác token để xếp hạng; chi phí reranking cần cân với recall của cả giỏ. |
| [react](https://arxiv.org/abs/2210.03629) | ● | · | ● | · | · | · | · | ● | ● | · | · | Quan sát xen kẽ reasoning/action; đối chứng được quyền gọi cùng registry và nhận cùng lỗi. |
| [reflexion](https://arxiv.org/abs/2303.11366) | ● | · | · | · | · | · | · | ● | · | · | · | Phản hồi bằng ngôn ngữ cho lần thử kế; tách lợi ích của memory khỏi việc đơn giản được thêm lượt. |
| [planSolve](https://arxiv.org/abs/2305.04091) | ● | · | · | · | · | · | · | · | · | · | · | Lập kế hoạch rồi giải quyết truy vấn; phù hợp baseline decomposition, không cung cấp oracle trạng thái. |
| [toolformer](https://arxiv.org/abs/2302.04761) | ● | · | · | · | · | · | · | · | ● | · | · | Học thời điểm và tham số gọi API; so capability gọi tool, không cần tái huấn luyện. |
| [travel](https://arxiv.org/abs/2402.01622) | ● | ● | · | · | · | · | · | · | · | ● | · | TravelPlanner kiểm nhiều constraint trên itinerary; chuyển sang oracle chấm cả giỏ và từng predicate. |
| [tau](https://arxiv.org/abs/2406.12045) | ● | · | ● | · | · | · | · | ● | · | ● | ● | So trạng thái cuối và độ nhất quán qua nhiều lượt; dùng pass^k và phân tách policy/ownership. |
| [webshop](https://arxiv.org/abs/2207.01206) | ● | · | · | · | · | · | · | · | · | ● | ● | Chọn sản phẩm theo yêu cầu trên môi trường mua sắm, hữu ích cho lookup, chưa đủ cho chứng minh cả giỏ. |
| [agentsMatter](https://arxiv.org/abs/2407.01502) | · | · | · | · | · | · | ● | · | ● | · | · | Đánh giá đồng thời accuracy và cost, kiểm overfitting/holdout; đo cả chi phí của ca thất bại. |
| [selective](https://arxiv.org/abs/1705.08500) | · | · | · | ● | · | · | · | · | · | · | · | Selective risk phụ thuộc coverage; abstain nhiều có thể làm đẹp số lỗi trên các ca đã trả lời. |
| [alce](https://arxiv.org/abs/2305.14627) | ● | · | · | ● | · | · | · | · | · | · | · | Đánh giá hỗ trợ bởi trích dẫn và độ đầy đủ; nguồn đúng cần thêm scope edition, version và thời gian. |
| [adaptiveSub](https://arxiv.org/abs/1003.3967) | · | · | · | ● | · | ● | ● | · | ● | · | · | Giá trị biên có điều kiện và adaptive greedy; diminishing returns là giả thiết phải chứng minh. |
| [ec2](https://arxiv.org/abs/1010.3091) | · | · | · | ● | · | ● | ● | · | ● | · | · | Test có chi phí để phân biệt lớp quyết định trong thế giới nhiễu; hỗ trợ baseline test ordering. |
| [sbfe](https://arxiv.org/abs/1303.0726) | · | · | · | ● | · | ● | ● | · | · | · | · | Trả phí để quan sát bit, tìm certificate cho hàm Boolean; căn cứ so với thứ tự cố định mạnh. |
| [adaptGap](https://arxiv.org/abs/2208.03810) | · | · | · | ● | · | ● | ● | · | · | · | · | So chiến lược xem kết quả trung gian với thứ tự không thích nghi; cần đo lợi ích trên cùng phân bố. |
| [dd](https://arxiv.org/abs/2606.24672) | · | · | · | ● | · | ● | ● | · | · | · | · | Decision diagram cho expected cost của công thức; cân nhắc optimal policy trên miền synthetic nhỏ làm mốc. |
| [combo](https://arxiv.org/abs/2608.09282) | ● | ● | · | · | · | · | · | · | · | ● | ● | Giỏ có coupon và nhiều nghiệm, chấm bằng validator và rubric; prior art gần nhất cho benchmark giỏ. |
| [formal](https://aclanthology.org/2025.naacl-long.176/) | ● | ● | · | · | · | · | · | ● | · | ● | · | SMT kiểm mô hình ràng buộc đã dịch từ ngôn ngữ; cần residual check vì formalization có thể sai. |
| [shopping](https://arxiv.org/abs/2508.04266) | ● | ● | · | · | · | · | · | · | · | ● | ● | Sandbox shopping nhiều intent, voucher và multi-product; benchmark retail đã vượt tìm một sản phẩm. |
| [stale](https://arxiv.org/abs/2610.05281) | · | · | ● | ● | ● | ● | · | · | · | · | · | Concord nối observation với nguồn thay đổi rồi cập nhật hoặc đánh dấu trước reuse; cần đối chứng invalidation theo sự kiện. |
| [overtrust](https://arxiv.org/abs/2605.08828) | · | · | ● | ● | ● | ● | · | · | · | ● | · | EnvTrustBench đối chiếu hành vi với trạng thái thật khi bằng chứng môi trường sai hoặc cũ; đưa conflict vào fixture. |
| [cho](https://doi.org/10.1145/958942.958945) | · | · | ● | · | ● | ● | ● | · | ● | · | · | Lập lịch refresh dưới ngân sách theo quá trình thay đổi và freshness; tuổi dữ liệu chỉ là một thành phần. |
| [knapsack](https://doi.org/10.1287/opre.27.3.503) | · | ● | · | · | · | · | · | · | · | · | · | Chọn một mục mỗi lớp dưới budget cộng tính; coupon cả giỏ phá phân rã chi phí từng SKU. |
| [incomplete](https://projects.csail.mit.edu/jacm/References/imielinskil1984%3A761.html) | · | · | · | ● | · | · | · | · | · | · | · | Ngữ nghĩa dữ liệu quan hệ không đầy đủ; thiếu tuple thành phần không cho phép suy ra phủ định. |
| [voi](https://arxiv.org/abs/1401.3474) | · | · | · | ● | · | ● | ● | · | ● | · | · | Giá trị thông tin là thay đổi utility kỳ vọng khi được quan sát; xác suất đổi nhãn chỉ là proxy. |
| [paired](https://pubmed.ncbi.nlm.nih.gov/9839354/) | · | · | · | · | · | · | · | · | · | · | · | Khoảng tin cậy hiệu hai tỷ lệ trên dữ liệu ghép cặp; dùng họ nhiệm vụ làm đơn vị phân tích. |
