# Hồ sơ thuộc tính Search v3

Đã đọc 350 sản phẩm active từ Neon, đối chiếu ID và văn bản với snapshot lexical. Chỉ tạo tệp local, không thay đổi dữ liệu nguồn. Xem attributes.csv trong search-research/runs/local-dev3. Mỗi trường có cột bằng chứng hoặc trạng thái unknown. Tên, danh mục, thương hiệu, tag và giá trong CSV lấy từ snapshot.

## Nguồn và giới hạn

- backend/scripts/catalog/backfill-details.cjs tạo textureEffect theo danh mục, kể cả câu gán nâng tone cho toàn bộ chống nắng. Không đưa các thông số sinh theo mẫu vào văn bản embedding mới. Tách finish, cảm giác nhẹ, loại da và nhóm chống nắng từ tên, tag, danh mục và mô tả. Ưu tiên boolean được khai báo trực tiếp.
- Cờ light, matte và oily hỗ trợ xếp hạng mềm. Chúng có thể mô tả hiệu ứng khi sử dụng dụng cụ trang điểm. Không coi tag da dầu là đánh giá y khoa hoặc xác nhận phù hợp với mọi người.
- Không kết luận không nâng tone từ “không để lại vệt trắng”. Không kết luận không hương liệu từ “không mùi” hoặc chỉ không chứa hương liệu tổng hợp. Mâu thuẫn chưa giải quyết được để trống. Có bằng chứng Parfum hoặc Fragrance thì ghi nhận có hương liệu.
- [TOPS](https://www.tops.co.th/en/anessa-perfect-uv-sunscreen-skincare-gel-n-spf50-90g-4909978120795) khớp mã 4909978120795 với Anessa Perfect UV Sunscreen Skincare Gel N 90g. [Mục 2.1.3 bài đánh giá Shopee](https://shopee.vn/blog/review-kem-chong-nang-anessa/) mô tả bản Gel N không nâng tone. Chỉ áp dụng cho đúng mã, thương hiệu, tên và loại. Đây là thông tin bán lẻ, chưa có chứng nhận từ nhà sản xuất.
- Với ràng buộc cứng, SQL đọc profile v3 có mốc cập nhật khớp sản phẩm và ưu tiên giá trị boolean trong thông số gốc. Khi thiếu bảng hoặc profile cũ, chỉ dùng thông tin cứng còn xác minh được. Mặc định legacy không cần đọc bảng phụ. Không sửa Recommendations hoặc ai-service.

## Đối chiếu vận hành

SEARCH_VECTOR_VERSION=2 vẫn có nghĩa là chỉ dùng vector riêng của Search. profile_version=3 chỉ phiên bản trích xuất thuộc tính. Job đồng bộ sẽ cập nhật theo source_hash khi được bật trong môi trường đã sẵn sàng. Bản local không chạy job và không ghi vector vào Neon. Không áp dụng thử nghiệm vào khách hàng trước khi xác minh dữ liệu, chất lượng, quyền và chi phí.
