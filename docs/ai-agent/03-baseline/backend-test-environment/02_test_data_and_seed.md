# 02 · Fixture và reset

Fixture `glowup-live-contract-v1` dùng tên giả, địa chỉ giả, UUID cố định và miền email example.test. Hai khách hàng có mật khẩu dẫn xuất riêng từ giá trị ngẫu nhiên của môi trường, được băm bcrypt. Quy tắc thời gian dùng khuyến mãi hiệu lực đến 2099, coupon hết hạn từ 2021 và thời điểm giao gần lúc seed cho đơn A. Reset giữ nguyên fixture ID. Các mốc thời gian thực thi và token thay đổi mỗi lần chạy.

| Fixture | Giá T0 (đ) | STORE East | STORE West | WAREHOUSE |
| --- | ---: | ---: | ---: | ---: |
| CONTRACT-FULL-30 | 100.000 | 10 | 3 | 20 |
| CONTRACT-FULL-50 | 100.001 | 5 | 5 | 5 |
| CONTRACT-PARTIAL-30 | 80.000 | 0, có row | 4 | 4 |
| CONTRACT-MISSING-30 | 90.000 | Thiếu row | Thiếu row | 6 |
| CONTRACT-INACTIVE-30 | 20.000 | 4 | Thiếu row | Thiếu row |

CONTRACT-FULL-30 và CONTRACT-FULL-50 là hai variant cùng sản phẩm. Ngân sách fixture là 100.000đ. Line promotion trừ 5.000đ trên nhóm sản phẩm partial. CONTRACT-PUBLIC trừ 10.000đ, CONTRACT-A-ONLY trừ 20.000đ cho A, còn CONTRACT-EXPIRED đã hết hạn. Đơn A đã giao, có hai đơn vị hàng nằm trong cửa sổ đổi trả. Đơn B đang giao, nên chưa đủ điều kiện. [UUID, SKU, coupon và đơn hàng](evidence/fixtures.json)

| Nhãn evidence | Dữ liệu |
| --- | --- |
| Full synthetic | Danh sách đầy đủ theo **manifest của chính fixture giả** gồm Aqua, Glycerin, Niacinamide |
| Partial | Một thành phần được liệt kê, Panthenol |
| Missing | Danh sách trống |

Các dòng ingredient thuộc sản phẩm synthetic. API product detail hiện dùng dữ liệu thành phần cấp product. Hợp đồng adapter hiện chỉ công nhận `partial_or_unknown`, kể cả với fixture full. Dùng nhãn full trong oracle synthetic cho fixture này. Live detail còn phụ thuộc sửa drift schema ghi ở [báo cáo contract](03_api_contract_validation.md).

Chạy `node backend/test/live-contract/run.cjs t1` để chuyển East của SKU exact từ 10 về 0, giá SKU từ 100.000đ lên 120.000đ và coupon public sang inactive trong một transaction. West vẫn có hàng, nên có thể quan sát giá mới độc lập với lỗi tồn East. Dùng `t0` để khôi phục ba thay đổi. Lệnh `test` bắt đầu từ T0 và khôi phục T0 khi kết thúc. Lệnh `reset` xây lại toàn bộ fixture và phiên đăng nhập trong schema test đã xác minh.
