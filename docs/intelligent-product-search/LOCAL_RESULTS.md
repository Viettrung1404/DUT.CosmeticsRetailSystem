# M2–M6 trên 100 truy vấn development

[Cập nhật mới nhất về giá sinh viên, câu ngoài catalog và tích hợp web, app](BUDGET_RESULTS.md). Các số liệu cũ bên dưới được giữ để đối chiếu.

Chạy trực tiếp trên CUDA bằng BGE-M3 và BGE reranker base. Hai lần dùng cùng 350 sản phẩm, giá, văn bản, truy vấn và dữ liệu M0, M1, B0 đã lưu. Bản mới thêm tên danh mục từ cùng bản chụp để lọc. Không dùng Cloudflare để suy luận, không chạy tập held-out, không thay đổi database dùng chung.

## Lỗi và cách sửa

BM25 và cosine có thể lấy ứng viên cùng thuộc tính nhưng khác loại. M5 cũ chỉ bắt buộc một số điều kiện về giá, nâng tone, hương liệu và chống nắng. Reranker M6 chỉ đổi thứ tự Top 10. Vì vậy M5 và M6 có cùng số sai danh mục.

Nhánh mới nhận diện loại sản phẩm từ truy vấn, lọc theo danh mục trước khi xếp hạng, và chỉ bổ sung ứng viên từ chính danh mục khi truy vấn có điều kiện rõ mà không còn cụm chưa hiểu. Các điều kiện UI, giá, quyền hiển thị, dữ liệu phủ định và thứ tự do khách chọn được giữ. Không dùng mã câu hỏi để xếp hạng. Phần audit dùng nhãn danh mục riêng theo nhóm truy vấn.

## Trước và sau

Mẫu kiểm tra gồm 20 truy vấn nhiều điều kiện và 10 truy vấn phủ định. Mỗi truy vấn tính tối đa 10 sản phẩm thực sự trả về. Một sản phẩm xuất hiện trong nhiều truy vấn được tính nhiều lần.

| Phương pháp | Sai danh mục trước | Sai danh mục sau | Câu rỗng trước → sau trên 100 câu | Top 1 thay đổi trên 100 câu |
|---|---:|---:|---:|---:|
| M2 | 84/158 | 84/158 | 25 → 25 | 0 |
| M3 | 147/300 | 147/300 | 0 → 0 | 0 |
| M4 | 147/300 | 147/300 | 0 → 0 | 0 |
| M5 | 67/114 | 0/77 | 8 → 11 | 10 |
| M6 | 67/114 | 0/77 | 8 → 11 | 11 |

| Danh mục M6 | Đúng trước → sau | Sai trước → sau | Rỗng trước → sau |
|---|---:|---:|---:|
| Chống nắng | 9 → 9 | 0 → 0 | 6 → 6 |
| Serum và tinh chất | 6 → 28 | 44 → 0 | 0 → 0 |
| Sữa rửa mặt | 32 → 40 | 18 → 0 | 0 → 0 |
| Kem dưỡng da | 0 → 0 | 5 → 0 | 2 → 5 |

Trong 30 câu, số câu có ít nhất một kết quả đúng loại tăng từ 17 lên 19. Số kết quả đúng tăng từ 47 lên 77. Các câu mới rỗng (multi-16, multi-19, multi-20) trước đó chỉ trả sản phẩm sai loại. Không có câu nào từng có kết quả đúng loại bị mất toàn bộ kết quả đúng loại.

Chưa có kem dưỡng trong snapshot với bằng chứng không hương liệu theo các trường đã trích xuất. Do đó các truy vấn đó có thể rỗng. Đúng loại không bảo đảm đúng mọi nhu cầu. Ví dụ “chống nắng dạng sữa” còn có thể trả gel. Bộ kiểm tra này chưa xác minh dạng bào chế, độ phù hợp da hoặc ngân sách tương đối.

## Kiểm tra độc lập và giới hạn

Điểm dưới đây chỉ trên 35 câu đối chiếu tự động từ catalog (10 tên, 10 thương hiệu và danh mục, 15 câu lỗi chính tả). Không suy rộng cho 100 câu hoặc tuyên bố cải thiện ngữ nghĩa khi chưa có người chấm.

| Phương pháp | NDCG@10 trước → sau | MRR@10 trước → sau | Recall@10 trước → sau |
|---|---:|---:|---:|
| M2 | 0.9942 → 0.9942 | 1 → 1 | 0.9918 → 0.9918 |
| M3 | 0.9977 → 0.9977 | 1 → 1 | 0.9918 → 0.9918 |
| M4 | 1 → 1 | 1 → 1 | 0.9918 → 0.9918 |
| M5 | 0.9977 → 0.9977 | 1 → 1 | 0.9918 → 0.9918 |
| M6 | 1 → 1 | 1 → 1 | 0.9918 → 0.9918 |

M6 còn trả kết quả cho 10/10 câu ngoài catalog. Đây là vấn đề từ chối truy vấn ngoài phạm vi, chưa được xử lý bởi bản sửa danh mục.

Lần mới tính lại embedding sau 333.2 giây và chấm 1072 cặp trong 125.3 giây. Đây là thời gian batch trên máy, không phải latency HTTP. Số liệu chi tiết trong [đối chiếu từng câu](category-comparison.json), [trước](before-catalog-check.json) và [sau](after-catalog-check.json).

Backend build và 45/45 test Jest đạt. Kiểm thử PGlite bao gồm giá, xung đột danh mục, fallback, legacy và sắp xếp. Không triển khai online. Xem [Cloudflare](CLOUDFLARE_403.md) và hướng dẫn chạy lại (`search-research/README.md`, chỉ có ở máy nghiên cứu).
