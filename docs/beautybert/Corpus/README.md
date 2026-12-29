# GlowUp BeautyBERT · Bộ dữ liệu nghiên cứu v1

**Đã khóa dữ liệu v1 cho thực nghiệm.** Xem [bàn giao](HANDOFF.md), [báo cáo](REPORT.md) và [bảng kết quả](BENCHMARK.md). Kho cơ sở gồm 3.498 câu học và 494 câu dev. Ba đợt bổ sung nâng kho học lên 4.088 câu. Giữ kín 1.463 câu kiểm tra cho lần chấm cuối khi được phép. [Kết quả pilot](../Gate5/REPORT.md) vẫn giữ nguyên.

[Tiến độ trực tiếp](STATE.json) · [Nhật ký](ledger.jsonl) · [Kiểm kê](inventory.json) · [Đối chiếu nhãn](release.json) · [Tiếp tục công việc](RUNBOOK.md)

## Bộ dữ liệu hiện có

Đã tách 12.731 bình luận ứng viên từ 516 mã sản phẩm, gom theo 341 nhóm dòng sản phẩm. Có 6.194 câu Lazada và 6.537 câu Tiki. Đơn vị lấy mẫu là bình luận, đơn vị chia là dòng sản phẩm. Giữ câu dịch vụ, câu khen chung và câu không có khía cạnh để kiểm tra gán nhầm.

| Nhóm | Kho học | Kho phát triển | Kho kiểm tra | Số dòng ở tập kiểm tra |
|---|---:|---:|---:|---:|
| Chăm sóc da mặt | 4.603 | 670 | 644 | 14 |
| Trang điểm môi | 737 | 18 | 71 | 2 |
| Tóc, chủ yếu dầu gội | 2.018 | 16 | 63 | 3 |
| Chăm sóc cơ thể | 1.292 | 513 | 494 | 12 |
| Hương thơm | 1.148 | 253 | 191 | 10 |
| **Tổng** | **9.798** | **1.470** | **1.463** | **41** |

Đây là quy mô sau bộ lọc tự động. Vẫn có thể còn spam, ngôn ngữ khác, lời quảng cáo và nhận xét lặp mẫu. Số đã gán nhãn được ghi riêng. Hương thơm là hướng khảo sát mở rộng. Trang điểm hiện chỉ tập trung sản phẩm môi.

**Tiến độ khi lập hồ sơ.** 928 câu học có nhãn theo ngữ cảnh, gồm 338 câu có người duyệt ở các đợt trước và 590 do AI đọc. Trong 590 câu có 168 câu mới, gồm 150 câu kiểm tra luật và 18 câu hợp lệ trong lô tiếp theo. Loại hai câu tiếng Anh hoặc nhiễu, bổ sung lượt thay thế cùng ngành. Trên 928 câu có 771 câu về sản phẩm, 99 câu dịch vụ, 58 câu thiếu thông tin, 2.075 đoạn bằng chứng, 1.367 cặp khen, 204 cặp chê và 192 cặp trung lập. [Trạng thái](STATE.json) cập nhật sau mỗi lô, ưu tiên số trong đó khi tiếp tục.

Có thêm 3.334 câu chỉ có nhãn từng phần do luật gợi ý ở thời điểm này. Không cộng hai mức chất lượng để công bố số câu đã kiểm duyệt. Tập phát triển và kiểm tra chưa được gán nhãn trong đợt này.

## Lộ trình ban đầu khi lập hồ sơ

1. **Hoàn thiện dữ liệu học.** Mục tiêu làm việc là 3.500 câu có nhãn ngữ cảnh, 700 mỗi nhóm. Đây là quy mô đề xuất phù hợp kho nhỏ nhất có 737 câu. Nếu lọc không đủ thì ghi nhận phần thiếu. Không nhân bản câu, chuyển tập hay lấy nhãn luật bù số. Ưu tiên mô tả, phủ định, so sánh và lời chê trong từng dòng. AI tự đọc, không hiển thị gợi ý khi gán. Sáu trăm đến bảy trăm câu mỗi nhóm không bảo đảm đủ ví dụ cho mọi nhãn.
2. **Khóa dữ liệu phát triển và kiểm tra chất lượng.** Lấy tối đa 500 câu phát triển, chia đều lượt lấy giữa các dòng trong mỗi nhóm. Chỉ có một dòng son và một dòng tóc ở phần phát triển. Với hai nhóm này, bổ sung đánh giá chéo theo dòng trong tập học. Trước khi đóng bản nhãn, đọc lại có xáo trộn và ẩn nhãn cũ khoảng 10% theo nhóm, ưu tiên kiểm tra riêng nhãn hiếm. Báo F1 khía cạnh, F1 cặp, bất đồng, số câu loại và phiên bản sửa. Đây là kiểm tra lặp của AI. Ghi rõ nếu không có người đánh giá độc lập.
3. **Huấn luyện chính thức.** Dùng cùng tập học và cách chia để so sánh TF-IDF, PhoBERT, mô hình chú ý và đối chứng Gate 4.1 trên phạm vi tương thích. Học lại trên tập mới, giữ nguyên các bản pilot. Dùng đường học và phân tích lỗi trên phần phát triển. Chọn một phiên bản trước khi chấm cuối. Chưa cần tăng kiến trúc khi dữ liệu chưa đồng nhất.
4. **Đánh giá cuối và dừng.** Giữ cả 1.463 câu kiểm tra trong kho cố định, gán mù theo quy tắc đã khóa, loại nhiễu có ghi lý do, không chọn lại lô theo điểm. Chấm một lần sau khi khóa dự đoán. Báo F1 cặp, khía cạnh, cảm xúc, số mẫu từng lớp, từng sàn và từng nhóm, cùng kết quả trên câu không trùng vế với tập học. So sánh với các mốc [đã công bố](../Gate5/PLAN.md), báo cả kết quả bất lợi và giới hạn nguồn. Tổng kế hoạch tối đa 5.463 câu có nhãn ngữ cảnh nếu đủ điều kiện. Không tự mở thêm vòng đánh giá.

## Kiểm chứng chất lượng

- [Danh mục sản phẩm](../../../beautybert-research/corpus/catalog.py) được rà theo tiêu đề, gộp chai khác dung tích, bộ đôi và biến thể cùng dòng nhận diện được, gồm cả một số mã liên sàn. Không thể bảo đảm nhận ra mọi công thức trùng tên khác nhau. Cách ly 2.583 câu thuộc 78 nhóm dòng có dữ liệu kiểm tra cũ, kể cả nhận xét chưa dùng cùng dòng. Những sản phẩm đã biết từ các lô nhãn trước không được đưa vào phát triển hoặc kiểm tra mới.
- [Bộ lọc](../../../beautybert-research/corpus/build.py) xử lý 17.167 câu sau chọn danh mục và điều kiện sơ bộ của nguồn. Loại 838 câu theo độ dài, 171 theo dấu hiệu liên hệ, 43 theo dấu hiệu nhiễu, 20 khó hoặc đã loại trước, 557 trùng và 224 gần trùng. Kiểm tra lại không chồng mã, sản phẩm, dòng hoặc nội dung chuẩn hóa giữa các phần. Khớp lại được 1.519 hồ sơ nhãn lịch sử trước lọc. Không lưu tên khách hàng, sao hay nhãn nghi vấn vào dữ liệu nghiên cứu.
- **Lỗi đã xử lý.** Lần dựng thử đầu dùng review_id làm khóa riêng ở Lazada. Tệp có 12.588 nhận xét nhưng chỉ 630 giá trị review_id. Mỗi mã xuất hiện 20 lần. Đã cách ly bản đó ở thư mục riêng rejected-rid. Bản hiện hành dùng dấu vân tay của phiên bản nguồn, mã sản phẩm, mã nhận xét và nội dung NFC. Kiểm tra xung đột mã và dựng lại khớp mã băm bốn tập.
- Ngưỡng gần trùng toàn câu 0,90 theo SequenceMatcher sau chuẩn hóa, so với các bản giữ lại. Vẫn có 375 câu phát triển và 384 câu kiểm tra chứa ít nhất một vế từ bốn từ trùng với kho học. Phải báo cáo riêng 1.079 ứng viên kiểm tra không trùng vế trước loại nhiễu. Không suy diễn kết quả 2–3 dòng son hoặc tóc thành hiệu quả trên toàn ngành.
- [Kiểm tra luật](weak.json) trên 150 câu có gợi ý, lấy theo băm 30 câu mỗi ngành, AI đọc khi ẩn đề xuất. 205/218 cặp do luật tìm thấy khớp AI, nhưng luật chỉ thu hồi 205/346 cặp. Chỉ 57/150 câu khớp toàn bộ. Trung lập khớp 4/9 cặp đề xuất. Trên 338 câu người dùng từng duyệt, luật khớp 279/316 cặp và thu hồi 279/650 cặp. Các số này đo mức khớp nhãn, không phải kết quả mô hình. AI vừa viết luật vừa gán nên còn thiên lệch. Không dùng nhãn yếu làm đáp án kiểm tra.

## Nguồn và giới hạn

Theo [hồ sơ Lazada của trucmtnguyen](../data-audit/README.md) và [hồ sơ Tiki của farmingfree](../Gate41B/PLAN.md), đợt này chỉ nghiên cứu cục bộ phi thương mại. Phiên bản và mã băm ở [kiểm kê](inventory.json). Tiki có thể chứa nhận xét không xác thực. Không đưa bản ghi gốc, nhãn, mô hình hoặc dữ liệu dẫn xuất lên Git, API ngoài hay hệ thống bán hàng. Không dùng bộ Shopee chưa xác minh quyền, không thu thập mới từ người dùng GlowUp. Dữ liệu cần được đánh giá riêng về quyền và độ tin cậy trước bất kỳ ứng dụng thực tế nào.
