# Phase 06 · Reranker

## Nghiệm thu Top 5 trực tiếp ngày 20/12/2026

**Đạt kiểm thử tích hợp với Workers Free.** Đã xác minh gói Free, Current plan, 0 USD và chỉ báo 0,48/10.000 Neurons trước khi thử. [Bảng giá Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/) ghi nhận giới hạn miễn phí theo ngày. Chỉ gọi reranker @cf/baai/bge-reranker-base bằng 4 câu dev và 20 đoạn văn bản catalog công khai. Không gửi held-out. Không đổi gói hoặc cấu hình production.

| Truy vấn dev | Thời gian gọi đầu, ms | Cache, ms | Hạng đầu mới tính theo thứ tự M5 |
|---|---:|---:|---:|
| Tẩy trang THE FACE SHOP | 537 | 0,68 | 2 |
| Môi khô nứt vào mùa lạnh | 321 | 0,08 | 1 |
| Serum cấp ẩm da khô tối đa 500.000đ | 265 | 0,12 | 3 |
| Sữa rửa mặt da dầu từ 100k đến 300k | 318 | 0,25 | 3 |

[Bằng chứng điểm và thứ tự](cloud-top5.json) từ script giới hạn bốn câu (`search-research/cloud-top5.cjs`, chỉ có ở máy nghiên cứu). Bốn lượt thành công, đủ năm điểm hữu hạn mỗi lượt. Bốn lần đọc lại khớp và không đặt chỗ thêm. Có ba lần đổi sản phẩm đứng đầu nhưng điểm NDCG@10 trên bốn câu giữ nguyên. Mẫu này kiểm tra kết nối, cache và việc ánh xạ điểm. Chưa đủ để chứng minh lợi ích online hoặc p95 đầu cuối.

Sổ dự phòng tăng từ 270 lên 570/600, khớp 20 đoạn × 15 đơn vị. Biểu đồ Text Classification trong 24 giờ tăng từ 0,41 lên 1,60 Neurons. Bộ đếm ngày vẫn hiển thị 0,48/10k lúc kiểm tra lại. Hai chỉ báo khác nhau về cửa sổ và thời điểm cập nhật. Không quy toàn bộ chênh lệch cho lượt thử hoặc coi đơn vị dự phòng là Neurons thực. Không phát sinh phí trên gói Free. Không tự chạy lại lệnh online khi chưa xác minh lại hạn mức.

[Đánh giá M6 trên held-out](../phase-07/REPORT.md) dùng trọng số cục bộ, riêng với bốn lần gọi này.

## Lịch sử development

## So sánh trên cùng 100 câu dev

Tính thêm 960 điểm cho phần đầu M3 và M5, rồi thêm 2 điểm cho sản phẩm vừa xác minh thuộc tính. Có 261 cặp mới cần nhãn khi thay đổi độ sâu. Dùng lại 16 nhãn trùng và lưu 245 quyết định AI bổ sung (`top20-labels.json`, chỉ có ở máy nghiên cứu). Mọi cấu hình dùng cùng 1.854 cặp sau cập nhật. Có 70 câu đủ điều kiện tính NDCG. Bootstrap ghép cặp 10.000 lần trên 33 nhóm có đáp án.

| Top N | M4 NDCG@10 | M6 NDCG@10 | Chênh lệch M6 so với M5 | Khoảng 95% của chênh lệch | MRR@10 M6 | Số đoạn M6 cần chấm nếu chưa có cache |
|---|---:|---:|---:|---|---:|---:|
| 5 | 0,7351 | 0,8832 | +0,0147 | 0,0035 đến 0,0281 | 0,9607 | 335 |
| 10 | 0,7364 | 0,8826 | +0,0141 | 0,0026 đến 0,0272 | 0,9417 | 654 |
| 20 | 0,7587 | 0,9014 | +0,0328 | −0,0018 đến 0,0703 | 0,9324 | 1.175 |

Xem số liệu gốc (`phase-07/results.json`, chỉ có ở máy nghiên cứu). M5 đạt 0,8686. Chọn **Top 5 làm ứng viên kiểm thử chi phí**. Số đoạn giảm gần 49% so với Top 10, MRR tốt hơn và ước lượng tăng NDCG vượt 0,01. Chưa thể kết luận mức tăng thực luôn vượt 0,01. Top 20 có NDCG cao nhất, khoảng tin cậy còn bao gồm 0. Giữ mặc định Top 10 trong mã.

## Chi phí và lỗi

- Dùng quy tắc dự phòng hiện tại của SearchAI, 15 đơn vị mỗi đoạn. Trên 100 câu, nếu tất cả lần chấm M6 đều chưa có cache, Top 5, 10, 20 tương ứng 5.025, 9.810, 17.625 đơn vị, vượt trần rerank 2.000 mỗi ngày. Đây là số giữ chỗ nội bộ, không phải hóa đơn hay số Neurons do Cloudflare đo. Chưa gồm embedding. Không chạy lô này qua Cloudflare.
- [Thử nghiệm Workers Free trước đó](../../CLOUD_RESULTS.md) đã gọi được hai mô hình. Bài thử tiếng Việt với ba đoạn độc lập xếp sai hạng đầu. Usage làm tròn nên chưa đối soát chính xác chi phí trực tuyến. Chưa có p95 trực tuyến đại diện cho từng Top N.
- Kiểm thử Jest mô phỏng xác nhận ánh xạ score theo ID, hợp nhất yêu cầu trùng, cache, timeout, ngắt sau 429/lỗi và giữ thứ tự M5 khi rerank hỏng. 46 kiểm thử trong search.spec.ts đạt. [Tái lập](../phase-07/REPORT.md).
