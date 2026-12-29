# Quy tắc gợi ý cho phần Customer Agent

Đọc và hợp nhất phần phù hợp vào hướng dẫn theo phạm vi hiện có. Không ghi đè AGENTS.md.

1. Trước khi sửa, xác định thay đổi OpenSpec, hành vi cần có, dịch vụ thật sẽ dùng và cách tái hiện. Mỗi task gắn mã yêu cầu với test. Dùng package manager hiện có theo từng thư mục.
2. Mặc định ngoại tuyến. Không tự bật Bedrock, dịch vụ embedding có phí, kết nối production, migration dữ liệu thật hoặc quyền ghi. Không tải secret, prompt thật, lịch sử mua, nội dung riêng tư lên dịch vụ khác.
3. NestJS xác thực và phân quyền. Model chỉ đề xuất hành động. Tra giá, tồn kho và giao dịch qua dịch vụ. Chỉ dùng tài liệu đã duyệt cho chính sách. Dữ liệu truy xuất không cấp quyền.
4. Dùng mock có nhãn trong test. Phân biệt test điều phối, integration qua hạ tầng test và E2E qua mô hình thật. Không hard-code fixture hoặc đọc đáp án khi chạy pipeline.
5. Khi sửa lỗi, bổ sung test hồi quy. Không nới tiêu chí để qua test, không tự commit, push, triển khai hoặc archive phần chưa xong. Nếu thay đổi hành vi phải sửa đặc tả và giải thích.
6. Cuối phiên báo diff, lệnh đã chạy, phần chưa kiểm chứng, một ví dụ chạy được, một lỗi đã quan sát và nhiệm vụ kế tiếp. Không đưa dữ liệu khách thật vào tài liệu.
