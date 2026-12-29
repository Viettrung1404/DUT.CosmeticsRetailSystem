# Phase 07 · Đánh giá

## Nghiệm thu held-out ngày 20/12/2026

**Đã hoàn thành đánh giá 150/150 câu. Chưa đạt điều kiện phát hành.** Chủ dự án chọn AI chấm toàn bộ, không có người chấm hoặc người duyệt. M6 cải thiện NDCG so với M5 nhưng làm mất một kết quả đúng tên so với B0. Giữ legacy.

### Phạm vi và khả năng tái lập

- [Khóa trước khi chạy](held-lock.json) gồm dữ liệu 350 sản phẩm, tập câu hỏi, vector, mã truy xuất và cấu hình. Một lượt trên 150 câu thuộc 62 nhóm, không giao nhóm với dev. M0 dùng PGlite và SQL catalog. M1 và B0 chạy OpenSearch 2.19.3 trên loopback, chỉ mục tạm đã xóa. Dữ liệu được dựng từ snapshot với giá hiệu lực và slug thay cho SKU. B0 chỉ đại diện nhánh OpenSearch.
- M2 dùng cosine chính xác trên BGE-M3 cục bộ, ngưỡng 0,55. M3 dùng RRF k=60, mỗi nhánh 50, trọng số bằng nhau. M4 và M6 xếp lại tối đa 5 phần tử bằng BGE reranker base cục bộ. M5 áp điều kiện trên hồ sơ có bổ sung bằng chứng hương liệu. Tính 864 điểm truy vấn–sản phẩm, dùng chung điểm trùng. [Bài thử Cloudflare](../phase-06/REPORT.md) dùng bốn câu dev riêng.
- Bộ chấm (`search-research/judge-held.cjs`, chỉ có ở máy nghiên cứu) do Codex xây dựng từ tiêu chí và bằng chứng catalog. Quy tắc cố định theo nhóm truy vấn, không đọc tên phương pháp, điểm hay thứ hạng khi chấm. Đây là nhãn AI hỗ trợ theo quy tắc, không có hội đồng độc lập hoặc mô hình giám khảo thứ hai. Có thể thiên lệch theo từ khóa và nguồn catalog chung. Giá ở cấp sản phẩm, chưa xác minh giá của từng màu son.
- Có 2.372 cặp trong hợp Top 10 và hai đối chứng mỗi câu. Điểm 0, 1, 2, 3 lần lượt có 1.329, 527, 120, 396 cặp. 118 câu có ít nhất một cặp đạt 2 trở lên. 32 câu còn lại gồm 18 câu phủ định, 4 câu thành phần và 10 câu ngoài catalog. Không suy rộng tình trạng thiếu nhãn phù hợp sang toàn bộ catalog.

### Kết quả trên cùng 118 câu có đáp án

| Phương pháp | NDCG@10 | MRR@10 | Recall@10 | Precision@5 |
|---|---:|---:|---:|---:|
| B0 | 0,3565 | 0,5035 | 0,3886 | 0,1695 |
| M0 | 0,1442 | 0,2203 | 0,1411 | 0,0610 |
| M1 | 0,6905 | 0,7780 | 0,7395 | 0,4051 |
| M2 | 0,6203 | 0,7828 | 0,7178 | 0,3678 |
| M3 | 0,7433 | 0,7940 | 0,8302 | 0,4390 |
| M4 | 0,7533 | 0,8137 | 0,8302 | 0,4390 |
| M5 | 0,7060 | 0,6919 | 0,7497 | 0,3763 |
| M6 | 0,7261 | 0,7413 | 0,7497 | 0,3763 |

M4 có NDCG cao nhất nhưng tỷ lệ vi phạm trung bình Top 10 là 10,87% trên 150 câu. M6 không có vi phạm đã gắn nhãn. M6 trả rỗng cho cả 10 câu ngoài catalog và 23/118 câu có đáp án. Cần ưu tiên giảm bỏ sót.

| Ngưỡng đã đặt | Đo được | Đánh giá |
|---|---|---|
| NDCG M6 ≥ B0 | +0,3696 | Đạt |
| NDCG nhóm nhu cầu tăng ≥ 0,05 | 0,0115 lên 0,2656 | Đạt |
| NDCG M6 tăng ≥ 0,01 so với M5 | +0,0200 | Đạt theo ước lượng điểm |
| MRR nhóm tên giảm ≤ 0,02 | 1,00 xuống 0,95 | Không đạt |
| P95 trực tuyến đầu cuối | Chưa đo trên mẫu đại diện | Chưa kết luận |

Bootstrap ghép cặp 10.000 lần trên 57 nhóm có đáp án cho khoảng 95% của chênh lệch M6−M5 từ 0,0029 đến 0,0421. Cận dưới chưa vượt 0,01. Không coi NDCG cao hơn là đủ để triển khai.

### Nguyên nhân và quyết định

[Kiểm tra từng lỗi](held-audit.json) xác nhận exact-17 có đúng sản phẩm Olaplex trong M3. Tên bắt đầu bằng “Tinh Chất Phục Hồi Tóc” khiến M5 chọn Serum và tinh chất trong khi sản phẩm thuộc Dưỡng tóc. Reranker chỉ sắp xếp danh sách còn lại nên không thể đưa sản phẩm trở lại. Cả 23 câu bỏ sót đều đi vào tìm chuỗi nguyên văn, gồm 15 câu nhu cầu, 4 câu thành phần và 4 câu lỗi gõ. Cần kiểm thử riêng cách bảo toàn khớp tên và nhận diện miền mỹ phẩm. Giữ nguyên cấu hình và điểm đã công bố. Chỉ dùng lại tập này để kiểm tra hồi quy. Mọi tuyên bố khái quát về cấu hình mới cần tập mới.

[Bảng CSV](held-summary.csv) · [Điểm và bootstrap](held-metrics.json) · Nhãn kèm lý do (`held-judgments.json`, chỉ có ở máy nghiên cứu) · Top 10 từng câu (`held-ranks.json`, chỉ có ở máy nghiên cứu)

Từ thư mục gốc, chạy `node search-research/judge-held.cjs` rồi `node search-research/verify-held.cjs` để kiểm tra bản lưu trong runs/held-top5-v1. Hai lệnh không gọi Cloudflare. Chế độ held-ai tách khỏi formal truyền thống, không tạo người chấm thứ hai giả.

## Lịch sử development

### Kiểm tra V1

Đã xử lý 111/111 cặp thiếu (`v1-labels.json`, chỉ có ở máy nghiên cứu) của 46 câu bằng AI. Có 20 cặp đạt từ 2 điểm, 33 cặp đạt 1 và 58 cặp đạt 0, trong đó 37 vi phạm. Ghép với 1.487 nhãn gốc đã phân xử. Hai bộ AI ban đầu được cùng một người duyệt. Các quyết định mới do AI thực hiện, chưa qua người duyệt.

Trên 66 câu có đáp án trong 1.598 nhãn, NDCG@10 của V1 là 0,6513 và V2 là 0,6247. Recall@10 lần lượt 0,7152 và 0,6630. V1 có tỷ lệ vi phạm trung bình cao hơn, 12,92% so với 9,45%. Chỉ dùng V1 để đối chiếu. V1 là văn bản dựng lại theo [Phase 03](../phase-03/REPORT.md). M2–M6 tiếp tục dùng V2.

## So sánh cùng tập nhãn mở rộng

Ghép thêm nhãn RRF và Top 20, loại cặp trùng, được 1.853 cặp. Khi bổ sung căn cứ cho hai sản phẩm, bốn cặp được cập nhật và một cặp được thêm mới. Bản cuối có 1.854 cặp. Tệp gốc không đổi. Kết quả (`results.json`, chỉ có ở máy nghiên cứu) tách vectors, original và verified. Không so trực tiếp điểm giữa các tập nhãn khác nhau.

| Phương pháp | NDCG@10 | MRR@10 | Recall@10 | Precision@5 |
|---|---:|---:|---:|---:|
| B0 | 0,3934 | 0,5357 | 0,4479 | 0,1771 |
| M0 | 0,1340 | 0,2000 | 0,1311 | 0,0629 |
| M1 | 0,6434 | 0,6899 | 0,6730 | 0,3229 |
| M2 | 0,5689 | 0,7690 | 0,6114 | 0,3486 |
| M3 | 0,7164 | 0,7793 | 0,7485 | 0,4143 |
| M4 | 0,7364 | 0,8076 | 0,7485 | 0,4257 |
| M5 | 0,8686 | 0,9429 | 0,8714 | 0,5057 |
| M6 | 0,8826 | 0,9417 | 0,8714 | 0,5086 |

Top 10 mặc định. Trong 100 câu dev, 70 có sản phẩm đạt ít nhất 2 điểm. 30 câu còn lại không góp vào bốn chỉ số trên. M6 đạt NDCG nhóm nhu cầu 0,5257 so với 0 của B0, MRR nhóm tên chính xác cùng bằng 1. M5 và M6 không có vi phạm đã gắn nhãn trong Top 10. [Top 5](../phase-06/REPORT.md) đáng thử tiếp để giảm chi phí. Các chỉ số có thể bị ảnh hưởng bởi thiết kế câu hỏi theo mẫu, pooling và việc AI dùng cùng bằng chứng catalog với bộ lọc.

## Kiểm tra 14 truy vấn rỗng

| Truy vấn | Kết quả và nguyên nhân |
|---|---|
| multi-18, 19, 20 | Phục hồi 1, 2, 2 kết quả dưỡng da không hương liệu. Giá snapshot của CeraVe là 279.000 đồng, Cicaplast là 389.000 đồng. |
| multi-1, 2, 3 | Chỉ 1, 1, 3 sản phẩm chống nắng trong khoảng giá. Không xác nhận được loại không nâng tông. |
| multi-16, 17 | Hai kem dưỡng đúng giá, chưa đủ bằng chứng không hương liệu. |
| negative-5, 10 | Không có hồ sơ thỏa đồng thời không nâng tông và không hương liệu. |
| negative-8, 9 | Bản phát lại không lấy được Amuse. API demo có Amuse đúng loại và không hương liệu. Chưa có căn cứ về kháng nước để khẳng định phù hợp đi biển. |
| no_match-5, 10 | Lốp xe tải và bộ nhớ máy tính ngoài catalog, giữ kết quả rỗng. |

[Đối chiếu HTTP](http.json) trên cổng tạm dùng controller thật, PGlite, BM25 cục bộ và trọng số BAAI cục bộ. Replay còn 11/14 câu rỗng. API demo còn 9/14. Lần kiểm tra đầu phát hiện hai luồng khác nhau ở negative-8. API chuẩn hóa KCN và dùng danh sách ứng viên riêng. Lần sau kiểm tra cả hai câu đi biển theo danh mục và điều kiện cứng trên toàn catalog. Không tính hai câu này là khôi phục trong replay.

Dùng mã vạch và tên để đối chiếu [CeraVe 473 ml](https://www.superdrug.com/skin/body-care/body-lotions/cerave-moisturising-lotion-with-ceramides-for-dry-very-dry-skin-473ml/p/774877), [236 ml](https://www.dischem.co.za/promotions/cerave-moisturising-lotion-236ml-357), [Cicaplast B5+](https://www.laroche-posay.co.uk/en_GB/cicaplast-baume-b5-repairing-balm/LRP_035.html) và [mã vạch theo dung tích](https://www.vidal.fr/parapharmacie/cicaplast-la-roche-posay-baume-b5-reparateur-apaisant-237504.html). Chỉ bổ sung metadata lọc, giữ nguyên văn bản embedding. Cờ SEARCH_VERIFIED_FRAGRANCE mặc định tắt. Demo đọc cờ lúc khởi động. Với backend cần đồng bộ hồ sơ sau khi đổi cờ. Chưa đồng bộ trên DB dùng chung.

## Tái lập ngoại tuyến

Từ gốc repo, dùng snapshot cục bộ của Phase 02–03. Nếu đã có hai tệp scores.json thì chỉ chạy hai lệnh cuối. Hai lệnh Python ghi mới và từ chối ghi đè.

```powershell
$d = 'search-research/runs/budget-dev-v1/rerank-dev'
node search-research/rerank-dev.cjs prepare
python search-research/local-models.py $d .tmp/search-models rerank
node search-research/rerank-dev.cjs verified
python search-research/local-models.py "$d/verified" .tmp/search-models rerank
node search-research/rerank-dev.cjs
node search-research/demo.cjs --check-empty
```

Nhãn dev mở rộng (`search-research/runs/budget-dev-v1/rerank-dev/verified/labels.json`, chỉ có ở máy nghiên cứu) nằm ngoài Git. Phép đo HTTP không chạm instance demo có sẵn.
