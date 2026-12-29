# Phase 03 · Vector

[Cập nhật Phase 07](../phase-07/REPORT.md) đã xử lý 111 cặp V1 và kiểm tra 14 câu rỗng. Số liệu dưới đây thuộc thời điểm trước khi bổ sung.

**PASS trên máy, chưa nghiệm thu online.** Cả hai cách tạo văn bản đều có 350 vector BGE-M3 1.024 chiều cùng danh sách ID và 100 câu dev. Không chọn phiên bản thắng chung cuộc.

## Cách kiểm tra

- V1 dựng lại bằng hàm buildProductEmbeddingText của Recommendations. Ghép theo ID, đối chiếu đủ thành phần và tiền tố mô tả của 350 sản phẩm để tách hướng dẫn sử dụng. Ưu tiên thành phần chính, giữ thứ tự catalog cho các thành phần cùng mức. Thứ tự này có thể khác thứ tự created_at trong DB. V1 mô phỏng cách tạo văn bản, chưa đối chiếu byte với vector Cloudflare.
- V2 dùng hồ sơ Search phiên bản 3 từ Phase 02. Dùng lại vector cục bộ, đối chiếu 10.000 điểm cosine đã lưu mỗi phiên bản với cùng vector truy vấn. Sai số tối đa dưới 0,000001 và trùng đủ 1.000 vị trí xét theo tập Top 10 mỗi phiên bản.
- [Job đồng bộ](job.json) dùng SearchProfiles.sync, nguồn chụp sẵn, vector V2 cục bộ và migration thật trong PGlite. Đọc lại 350 mã băm và vector halfvec. Chạy lần hai không ghi thêm. Không ghi Neon.
- [Đối chiếu chi tiết](compare.json) gồm hai plan SQL, 30 câu truy vấn sản phẩm mỗi phiên bản, loại chính sản phẩm đang hỏi. Recall@10 của HNSW so với quét chính xác đều bằng 1,000, vượt ngưỡng 0,95. Chỉ số này đo độ chính xác của chỉ mục.

## Chất lượng truy vấn dev

Dùng ngưỡng cosine 0,55 và Top 10 như M2.

| Chỉ số | V1 | V2 |
|---|---:|---:|
| Câu trả rỗng trên 100 câu | 24 | 25 |
| NDCG@10 trên 35 câu tên, hãng và lỗi gõ theo catalog | 0,9965 | 0,9942 |
| MRR@10 trên 35 câu đó | 1,0000 | 1,0000 |
| NDCG@10 trên 37 câu đủ nhãn và có đáp án | 0,5842 | 0,6447 |
| MRR@10 trên 66 câu có đáp án Phase 02 | 0,8182–0,8249 | 0,8157 |
| Tỷ lệ tìm lại sản phẩm đã biết phù hợp trên 66 câu | 0,7010 | 0,6803 |

V1 đưa 111 cặp mới vào Top 10 trên 46 câu. Trong 54 câu đủ nhãn có 37 câu có đáp án đạt điểm 2 trở lên. Mẫu này có thể thiên lệch. Khoảng MRR tính hai cực trị cho các cặp chưa chấm trên cùng 66 câu, không phải khoảng tin cậy. Pool ban đầu đã bao gồm V2. Dữ liệu chưa cho thấy V2 vượt V1 nhất quán. Giữ cấu hình hiện tại. Danh sách cần chấm nằm ở trường gaps trong compare.json.

## Tái lập từ gốc dự án

Dùng các bản chụp cục bộ, catalog và trọng số đã tải. Bỏ qua bước Python nếu đã có bộ vector V1 vì script bảo vệ tệp hiện hữu.

```powershell
node search-research/vector-input.cjs
python search-research/local-models.py search-research/runs/vector-v1 .tmp/search-models embed-export
node search-research/ann.cjs search-research/runs/vector-v1/vectors.json | Set-Content search-research/runs/vector-v1/ann-v1.json -Encoding ascii
node search-research/ann.cjs .tmp/v2-ann-input.json | Set-Content search-research/runs/vector-v1/ann-v2.json -Encoding ascii
node search-research/vector-job.cjs
node search-research/vector-compare.cjs
```

[Lần đo trước trên 300 vector](../../ann.json) · [Quy trình vận hành](../../RUNBOOK.md)
