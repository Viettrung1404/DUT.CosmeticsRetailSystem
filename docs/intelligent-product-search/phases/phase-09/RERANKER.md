# Biên bản reranker online ngày 20/12/2026

**Kết nối đạt. Chất lượng online chưa đạt. Giữ SEARCH_RERANK_ENABLED=false.**

Đã kiểm tra tài khoản khớp với cấu hình backend trong mục Workers plans của Cloudflare. Gói Free đang là Current plan. [Bảng giá Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) cho phép 10.000 Neurons mỗi ngày trên Free. Không nâng cấp hoặc thêm phương thức thanh toán.

- [Phase 06](../phase-06/cloud-top5.json) có bốn lần gọi Top 5 thành công với 20 đoạn văn bản. Điểm tổng hợp trên mẫu đó không tăng. Chọn Top 5 thay vì Top 10 để khớp thí nghiệm Phase 07.
- [Lượt kiểm tra Phase 09](online-2026-12-20.json) chỉ dùng hai đoạn vì sổ thử nghiệm còn 30 đơn vị. Với câu “Sữa rửa mặt da dầu dưới 200k”, điểm cho “Sữa rửa mặt da dầu giá 150.000 đồng” không cao hơn “Dầu gội tóc khô”. Không thể kết luận hòa điểm hay đảo hạng từ cờ expectedOrder. Thời gian 676,61 ms bao gồm đặt chỗ, gọi dịch vụ và đọc kết quả. Một mẫu chưa đủ để xác định P95.
- Sổ cục bộ tăng từ 570 lên 600/600 đơn vị dự phòng. Số liệu dashboard trước khi làm mới là 0,48/10k. Sau khi làm mới là 1,69/10k toàn tài khoản, hai nhóm hiển thị 1,61 và 0,08. Các lần cập nhật có độ trễ. Không gán chênh lệch này cho riêng lần gọi mới.
- Dự phòng Search online tối đa 4.000 đơn vị/ngày. Mỗi lần chưa cache đủ Top 5 dùng 15 đơn vị cho truy vấn và 75 cho reranker. Riêng giới hạn 2.000 cho reranker chỉ đủ 26 lượt đủ 5 đoạn/ngày trước khi giảm cấp. Không cam kết phục vụ 100 lượt M6 đầy đủ trong một ngày bằng định mức đó.
- Chỉ dùng probe (`search-research/phase9-cloud.cjs`, chỉ có ở máy nghiên cứu) sau khi xác nhận đúng tài khoản, ngày UTC và hạn mức. Probe có giới hạn riêng, không tự động gia hạn. Không nhập khóa vào báo cáo. Cần đánh giá lại Top 5 thực trên tập độc lập và đo P95 toàn API trước khi mở cho người dùng.
