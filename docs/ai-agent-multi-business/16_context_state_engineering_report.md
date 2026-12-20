# M13 · Ngữ cảnh, trạng thái và bằng chứng

**`PARTIAL_DAILY_TOKEN_CAP`**. Bản `m13-context-v4` đã khóa. Trên bản này G qua ca B2 ổn định, S dừng trước lượt model thứ hai vì trần token. Bản V3 trước đó đo đủ 12 ô với Groq và snapshot, đạt G **4/6** và S **4/6**. Hai bản có ma trận riêng. [Manifest V4](m13-manifest.json) · [Kết quả từng ô](evidence/m13-results.json)

## Kiểm toán đầu vào M12

| Ca V4 của M12 | Nguyên nhân từ trace | Kiểm chứng phần sửa sau M12 |
|---|---|---|
| D1 ổn định và thay đổi, S | Search có ứng viên và detail có đúng ID. Checker S so chuỗi query ban đầu với chuỗi canonical đã dùng để lấy bằng chứng. Replan lặp lại, không giải quyết được lỗi đối chiếu. | Chạy lại qua scorer cũ với output xác định đạt. Probe Groq D1/S đã gửi ba request, phần lưu kết quả lỗi vì serialize lock của ledger. Giữ nguyên ba lượt và đánh dấu thiếu trace phiên. Bản V3 sau đó đạt cả hai ô D1/S bằng Groq. |
| B2 thay đổi, G và S | Slot query nhận cụm tham chiếu về lọ và mã cũ. Search mới rỗng, làm mất kết luận tổng tiền dù khách chỉ đổi ngân sách. | Probe bản sửa sau V4 bằng Groq qua ở G. Trong V3 xuất hiện thêm lỗi lớp chọn nhánh khi model đoán stock cho yêu cầu báo giá. Cả bốn ô B2 bị chặn trước tool. V4 ưu tiên tín hiệu báo giá khi không có yêu cầu stock. B2 ổn định G qua Groq. |
| P1 ổn định, G và S | Query G có phần “trong đó”, search rỗng. S bỏ mục tiêu tracking qua lượt hỏi dung tích. | V3 qua cả hai ô Groq. Replay output M12 trên V4 qua ở S. Bản archive G thiếu output ở câu tiếp theo vì phiên gốc đã dừng trước mốc này. |
| P1 thay đổi, G và S | Khi khách đính chính thời điểm đơn, hai nhánh giữ đơn cũ và báo sai đối tượng. | Probe Groq bản sửa sau V4 ở G qua. V3 qua cả hai ô Groq trên đơn được đính chính. Quyền truy cập tiếp tục được kiểm ở adapter. |
| Kiểm tồn cửa hàng B, NestJS | Query có tiền tố loại sản phẩm lặp, search không có ứng viên. | Probe NestJS thật cuối M12 đã qua. V4 dùng lại decoded slots lỗi của M12, retry truy xuất qua NestJS thử và xác nhận đúng SKU/store. |

Các kết luận trên dựa trên tám ô regression trượt và một ca NestJS trượt, giữ nguyên hiện vật và kết quả M11–M12. Trace M12 khớp nội dung ledger/cases trong checkpoint khi đọc SQLite ở chế độ chỉ đọc. SHA-256 gói M12 khớp receipt đã lưu. [Kiểm toán từng ô](evidence/m13-m12-failure-audit.json)

## Trạng thái và phân giải thực thể

`ContextPlanner` giữ schema extraction có sẵn và đưa phần cập nhật vào `Context`. Context lưu slot, mục tiêu và câu hỏi đang chờ theo ba chuỗi discovery, purchase và orders. Model cung cấp đề xuất. Lớp trạng thái đối chiếu với câu khách thực sự nói, alias được phép và dữ kiện detail đã quan sát trước khi đổi slot. Cơ chế giữ slot và xác định nguồn tham chiếu tham khảo phép cập nhật từng trường của Kim và cộng sự cùng chiến lược sao chép có kiểm soát của TripPy. [Selective Overwriting](https://aclanthology.org/2020.acl-main.53/) · [TripPy](https://aclanthology.org/2020.sigdial-1.4/)

| Thao tác | Điều kiện và hiệu ứng |
|---|---|
| Giữ | Slot null hoặc phần yêu cầu không có tín hiệu cập nhật giữ selection của chuỗi đang xét. Câu trả lời cho lượt làm rõ ưu tiên cập nhật đúng slot đã hỏi. |
| Cập nhật | Ngân sách thay đổi thì giữ product, SKU, cửa hàng, lượng và mã đã chọn khi khách giữ các phần đó. Đổi dung tích dùng variant được detail xác nhận, không tự đổi cửa hàng hay lượng. |
| Xóa | Yêu cầu bỏ mã hoặc ngân sách xóa slot tương ứng. Bỏ mã cũng ngừng hỏi verdict của mã đó. |
| Bổ sung | Có thể thêm eligibility sau tracking và tiếp tục cả hai sau câu làm rõ. Mục tiêu độc lập ở chuỗi khác có trạng thái riêng. |
| Thay thế | Product mới làm mất lựa chọn kích cỡ cũ nếu chưa có kích cỡ mới. Order mới được phân giải từ alias hoặc lịch sử đơn đã chọn trong phiên. Eligibility tìm order line từ projection của **đơn mới**. Khi thiếu căn cứ cho “đơn trước”, “món còn lại” hoặc dung tích tương đối, hỏi lại. |

Tên người dùng nói, chuỗi search, ID ứng viên và ID detail xác nhận giữ vai trò riêng. Chuẩn hóa dấu, dung tích và từ chỉ bao gói; bỏ phần diễn đạt mua sắm lọt vào slot query. Một query có tiền tố lặp được phép retry một lần với phần dư được lược bỏ. SKU, store, order và order line đi qua hợp đồng adapter. Preview giữ selection do H và backend xác nhận. Phần editable của M13 giữ một selection hiện hành trên mỗi chuỗi. Các trường hợp so sánh nhiều sản phẩm hoặc sửa đồng thời nhiều giỏ trong cùng chuỗi vẫn cần mở rộng hoặc hỏi làm rõ.

## Evidence và công bằng G/S

G và S dùng chung context, danh sách công cụ, H, alias, catalog, retry và freshness. S giữ thêm checker theo claim. Checker kiểm search thực sự trả đúng product và slug liên kết tới detail; với tồn kho, tiếp tục kiểm variant thành viên, store và giá trị từ availability. Quote, coupon, tracking và eligibility giữ kiểm tra selection, principal, order và line tương ứng. Raw query và canonical query có thể khác nhau. Chuỗi trùng nhau tự thân không chứng minh đúng thực thể. Bản V3 trở lên dùng lại lần đọc canonical từ tên detail đã xác nhận để thỏa điều kiện provenance của scorer M11. Rubric giữ nguyên.

Bằng chứng còn hiệu lực có thể nằm ngoài phạm vi mục tiêu mới. Khi đổi SKU hoặc store, lookup availability cần đúng cặp mới, còn detail cùng product có thể tái sử dụng. Khi chỉ đổi ngân sách, tính lại so sánh hạn mức từ giá đã được xác nhận theo freshness. Khi đổi số lượng, mã hoặc selection, H/preview/coupon kiểm theo đầu vào mới. Khi đổi đơn, tracking và eligibility gắn vào order mới, dòng hàng được chọn lại. Thông báo biến động hoặc chính sách freshness có thể yêu cầu đọc lại dù các ID giữ nguyên. Checker không biến dữ kiện thiếu thành claim biết chắc.

## Kết quả real và đối chứng xác định

| Release hoặc phép kiểm | Phạm vi | Kết quả |
|---|---|---|
| Bản sửa sau M12 | Groq thật + snapshot, bộ chẩn đoán ba ô | B2 thay đổi G và P1 thay đổi G đạt. D1 thay đổi S thiếu trace phiên sau lỗi lưu. |
| M13 V1 | Groq thật + snapshot | Hai ô D1 ổn định trượt do prefix thừa trong query. Một ô D1 thay đổi bắt đầu rồi dừng khi rút bản. |
| M13 V2 | Groq thật + snapshot | D1 ổn định G lỗi kết nối. S xuất claim có chứng cứ theo ID, scorer cũ bác do thiếu query canonical đúng hợp đồng. Một ô thay đổi bắt đầu rồi dừng khi rút bản. |
| M13 V3 | Groq thật + snapshot, đủ 12 ô gốc | **G 4/6, S 4/6.** Cả tám ô D1/P1 đạt. Bốn ô B2 trượt ở lớp chọn nhánh. |
| M13 V4 | Groq thật + snapshot, nghiệm thu đang dở | G **1/1** ô đã chạy hết. S **0** ô chạy hết theo ngân sách, một ô đã gửi lượt đầu rồi bị chặn token. Mười ô chưa bắt đầu, gồm năm ô mỗi nhánh. |
| M13 V4 replay decoded slots M12 | Snapshot, không gọi model | **11/12** với bộ chấm cũ. P1 ổn định G thiếu decoded slot ở lượt tiếp theo trong archive. |
| M13 V4 HTTP loopback + NestJS thử | Decoded slots lưu từ M12 được phát lại, backend thật | Ba demo **3/3**, 22 HTTP nghiệp vụ. Bộ kỹ thuật M12 **6/6**, 31 HTTP nghiệp vụ, gồm ca tồn kho B và ca từ chối ngoài scope với 0 HTTP nghiệp vụ. |
| M13 V4 HTTP loopback + Groq thật + NestJS | Demo 3, regression kỹ thuật M12 6, ca tiếng Việt mới 6 | Chưa dispatch. Sáu ca mới là câu tổng hợp do trợ lý soạn, được khóa trước khi nghiệm thu; raw câu hỏi tách khỏi kỳ vọng chỉ scorer đọc. |

**176 kiểm tra Python đạt.** Ruff lint và format đạt. Đường chat NestJS dùng database thử `glowup_readiness_test`. Trace xác định xác nhận chọn đúng SKU sau đổi dung tích, quote 90.000 đồng với coupon và đúng dòng trả hàng sau câu làm rõ. [Trace thật](evidence/m13-real-trace.json) · [Đối chứng xác định](evidence/m13-offline-controls.json) · [Các ca kỹ thuật còn lại](evidence/m13-legacy-offline-controls.json)

## Tài nguyên, giới hạn và resume

- Dùng Groq `openai/gpt-oss-20b`, `reasoning_effort=low`. Trong **46/80** lượt giữ trong ledger có 41 HTTP 200, 4 HTTP 400 `json_validate_failed` và 1 lỗi transport chưa có HTTP receipt. Không có 429. Hai lượt repair ở V3 khôi phục schema và tạo plan thành công. Trace lỗi lưu checkpoint thiếu đủ payload để kết luận recovery cho tất cả các bản.
- Provider báo **22.411 token input** và **9.364 output** trên 41 lượt, gồm **6.778 reasoning tokens** trong output. Trung vị latency provider **1,10 giây**. Ledger ghi **142.843** đơn vị dự trù tổng; khi tính hạn mức dùng usage thực có và giữ khoản dự trù cho lượt thiếu usage. Phần được tính vào quỹ trong ngày của M13 là **47.050**. [Ledger](m13-ledger.jsonl)
- Bằng chứng Free và billing tắt lấy từ xác nhận của người dùng; giới hạn model lấy từ Groq Console đã cung cấp. Đối chiếu **111** lượt M11–M12 trong cùng cửa sổ, tính **150.343** token liability. M13 được cấp trong cửa sổ này **49.657**, còn **2.607** trước lượt kế tiếp, dưới khoản reserve của wire cần gửi. Còn 34 request theo trần M13. Dừng ở `daily_token_cap` để tránh vượt quota.
- Sau khi có quota Free thực tế mới cho cùng tài khoản, dùng cùng `m13-development.sqlite` và chạy regression V4 để điền các ô còn thiếu, sau đó demo, legacy và fresh trong phần ngân sách còn lại. Ô S B2 bị chặn vẫn nằm trong ledger và được gắn nhãn hạ tầng. Runner bỏ qua ô đã chốt. Giữ nguyên giới hạn 80 cho toàn M13. Nếu 34 lượt còn lại không đủ cho các phần nghiệm thu, báo thiếu theo từng suite. [RUNBOOK](RUNBOOK.md)

M13 xác nhận sửa lỗi cụ thể về binding, query và provenance ở một số ca development. G vẫn là lựa chọn mặc định cho demo/sản phẩm; S tiếp tục ở chế độ nghiên cứu. Quyết định khoa học giữ **INCONCLUSIVE**. Pilot development, tập nghiệm thu V4 chưa đầy đủ và thiếu formal freeze/human review không đủ để suy ra S vượt trội, tương đương hay kém hơn G.
