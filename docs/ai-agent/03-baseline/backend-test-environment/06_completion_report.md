# 06 · Kết quả nghiệm thu ngày 30/11/2026

**Hạ tầng PASS. Live contract PASS WITH CONDITIONS.** NestJS, PostgreSQL và Redis được giữ chạy ở loopback. PostgreSQL ghi nhận 44 migrations, pgvector 0.8.1, cluster fingerprint `983d58679740b46b` khớp giữa TCP và container. Seed transaction, reset schema, stop/start và HTTP readiness đã chạy thành công. [Setup](01_environment_setup.md) · [DB evidence](evidence/database-isolation.json) · [Handoff](05_ai_agent_integration_handoff.md)

| Kiểm tra | Kết quả |
| --- | --- |
| NestJS HTTP và DB assertions | 30/35 đạt. 55 HTTP attempts, p50 10,65 ms, p95 41,88 ms |
| Phase 3D adapter | 18/21 đạt. 22 HTTP attempts đến NestJS và 3 HTTP attempts đến fault server |
| Bộ readiness tooling hiện có | 4/4 đạt |
| Sự cố dependency | Liveness giữ 200 khi PostgreSQL test dừng. Readiness chuyển 200 → 503 → 200 |
| Cách ly side effect | 0 outbound Node socket attempts trong suite. Hai đơn synthetic giữ nguyên. Reservation, quote, coupon usage, payment, outbox và email đều giữ nguyên ở 0 |
| TypeScript | Cấu hình build đạt. Cấu hình toàn backend báo 7 lỗi trong các spec legacy của products, returns và shipping |

Product detail trả 500 vì thiếu `products.video_url`. Kiểm tra thu hồi phiên ngay sau logout nhận 200, kỳ vọng 401. Hai hạng mục cần quyết định thay đổi schema hoặc behavior của backend. Báo cáo cũng ghi lại việc raw preview chấp nhận WAREHOUSE và RMA dùng hai mã từ chối khác nhau. Phần đã thực nghiệm có thể dùng cho các kịch bản Phase 3F không phụ thuộc các contract còn lỗi. [Contract và mức độ](03_api_contract_validation.md) · [Quyền truy cập](04_security_and_isolation_report.md)

## Lệnh thực tế

- Khảo sát bằng `docker version`, `docker compose version`, `docker context inspect`, `docker info`, `docker ps`, `Get-NetTCPConnection`, `node -v`, `npm -v` và `pnpm -v`. Mở Docker bằng `docker desktop start --detach`.
- Xác thực Compose bằng `docker --context desktop-linux compose -f backend/test/compose.readiness.yml -f backend/test/compose.contract.yml config --quiet`.
- Chạy `node backend/test/live-contract/run.cjs setup`, rồi `reset`, `stop`, `start`, `test`, `seed`, `t1`, `t0` và `health` qua cùng launcher. Launcher chạy `prisma migrate deploy --schema <backend/prisma/schema.prisma>` sau khi xác minh DB.
- Chạy `& .\ai-service\.venv\Scripts\python.exe backend/test/live-contract/check_adapter.py`. Runner tự gọi lệnh `token a` và `token b` qua bộ nhớ.
- Tạm dừng riêng PostgreSQL test bằng Compose `stop postgres`, kiểm tra health bằng curl và khôi phục bằng `up -d --wait --wait-timeout 90 postgres` trên cùng hai file Compose tương ứng. [Evidence](evidence/health-evidence.json)
- Trong backend, chạy `node --test test/readiness-env.test.cjs test/export-collection.test.cjs` và `node node_modules/typescript/bin/tsc --noEmit --incremental false -p tsconfig.json`. Chạy lại tsc với `tsconfig.build.json`.

## Files bàn giao

| Đường dẫn | Nội dung |
| --- | --- |
| `.gitignore`, `backend/.env.test.example` | Bỏ qua secret local và ghi cấu trúc file test |
| `backend/test/compose.contract.yml` | Overlay Compose, pgvector và named volume |
| `backend/test/live-contract/environment.cjs`, `run.cjs` | Guard DB, settings, setup/start/stop/reset/health, drift và đăng nhập thử nghiệm |
| `backend/test/live-contract/server.ts`, `deny-egress.cjs` | NestJS runtime dành cho contract, allowlist và chặn Node TCP egress |
| `backend/test/live-contract/fixtures.cjs`, `seed.cjs` | Fixture synthetic, seed transaction và thao tác T0/T1 |
| `backend/test/live-contract/validate.cjs`, `check_adapter.py` | Suite HTTP thật, parity adapter và fault injection |
| `docs/ai-agent/03-baseline/backend-test-environment/` | Sáu tài liệu, fixture machine-readable và evidence đã lọc |

`backend/.env.test` và `.tmp/backend-live-contract/` chỉ ở máy local. Có thể mở lại bằng `node backend/test/live-contract/run.cjs setup` và xác nhận tại [health ready](http://127.0.0.1:3101/api/v1/health/ready).
