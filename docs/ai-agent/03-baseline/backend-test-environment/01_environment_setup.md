# 01 · Môi trường backend test

Chạy từ gốc repository bằng PowerShell. Máy kiểm thử dùng Windows, Node 22.14.0, npm 10.9.2, Docker Desktop Linux Engine 29.9.3 và Compose 5.7.0. Lúc khảo sát, máy có khoảng 15,4 GiB RAM tổng và 4,3 GiB khả dụng. Docker Linux VM báo khoảng 2,35 GiB. Cổng 5432 đã có tiến trình PostgreSQL khác lắng nghe sau khi Docker khởi động. Harness sử dụng các cổng riêng bên dưới.

| Thành phần | Địa chỉ | Cấu hình |
| --- | --- | --- |
| NestJS | `http://127.0.0.1:3101/api/v1` | Chạy bằng Node trên host, dùng AppModule hiện tại |
| PostgreSQL | `127.0.0.1:55434` | PostgreSQL 17, pgvector 0.8.1, project glowup-live-contract, volume riêng |
| Redis | `127.0.0.1:56379` | Container riêng theo Compose readiness. NestJS dùng fallback bộ nhớ của từng process |
| Search | Qua SQL của NestJS | Lexical fallback PostgreSQL |

Migration halfvec dùng kiểu do pgvector cung cấp. Compose ghép cấu hình readiness hiện có với image và volume dành riêng cho contract. [Hướng dẫn image pgvector](https://github.com/pgvector/pgvector/tree/v0.8.1#docker)

Compose ở gốc repo phục vụ stack ứng dụng với backend cổng 3000 và env triển khai. Harness test dùng hai file Compose trong backend/test. Các seed demo và production lấy cấu hình riêng từ môi trường, nên fixture contract dùng seed chuyên biệt có DB guard.

Nếu máy chưa có dependency Node, chạy `npm.cmd ci` và `npm.cmd run prisma:generate` trong backend. Nếu Docker Desktop đang tắt, chạy `docker desktop start --detach` và chờ Docker Linux Engine sẵn sàng.

```powershell
node backend/test/live-contract/run.cjs setup
node backend/test/live-contract/run.cjs health
node backend/test/live-contract/run.cjs test
```

`setup` tạo `backend/.env.test` bằng giá trị ngẫu nhiên nếu cần, bật Compose, xác minh PostgreSQL, chạy migration, seed và đợi HTTP readiness. `test` trả exit code 1 nếu có assertion lỗi và vẫn ghi kết quả từng ca.

| Lệnh sau `run.cjs` | Tác dụng |
| --- | --- |
| `start` | Mở lại Compose và API từ fixture đã seed |
| `stop` | Dừng API do harness khởi chạy và container của project. Giữ volume |
| `seed` | Yêu cầu Compose đang chạy, áp dụng migration còn thiếu và seed nếu fixture chưa có |
| `reset` | Dừng API, xác minh lại DB, tạo lại schema test, áp dụng migration, seed và mở lại API |
| `t0`, `t1` | Chuyển trạng thái fixture trên PostgreSQL đã xác minh |
| `token a`, `token b` | Đăng nhập qua API thật và trả access token qua stdout để tiến trình gọi thu vào bộ nhớ |

Harness và suite readiness cũ dùng chung số cổng dependency. Chạy lần lượt. Nếu có dịch vụ khác giữ cổng, Compose hoặc HTTP readiness sẽ báo lỗi. Các lệnh của harness dùng Docker context Linux local được xác minh. Lệnh ghi dữ liệu được tuần tự hóa bằng file khóa trong `.tmp/backend-live-contract`.

```powershell
Invoke-RestMethod http://127.0.0.1:3101/api/v1/health/live
Invoke-RestMethod http://127.0.0.1:3101/api/v1/health/ready
docker --context desktop-linux compose -f backend/test/compose.readiness.yml -f backend/test/compose.contract.yml config --quiet
```

Artifacts mới và log runtime nằm ở `.tmp/backend-live-contract/`. Bản evidence đã lọc của lần nghiệm thu nằm trong [evidence](evidence/).
