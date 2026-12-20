# Kiến trúc thực thi Phase 3A

Project Python độc lập dùng CPython 3.14, uv.lock, Pydantic 2, Pytest và Ruff. Chạy từ [ai-service](../../../../ai-service/README.md). SQLite thuộc thư viện chuẩn. Không cần backend, database GlowUp, API key, model hoặc BeautyBERT.

| Thành phần | Trách nhiệm và ranh giới |
|---|---|
| [app/models.py](../../../../ai-service/app/models.py) | Hợp đồng basket, constraints, scope/evidence, action, observation, trace, terminal status và score. |
| [research/dataset.py](../../../../ai-service/research/dataset.py) | ResearchTask, TaskFamily, EnvironmentSnapshot/Event, entity tables, strict field allowlist và cross-reference validation. |
| [environment.py](../../../../ai-service/research/environment.py) | Simulator chỉ đọc, budget ledger và public turn. |
| [oracle.py](../../../../ai-service/research/oracle.py) | Kiểm riêng trên snapshot, enumeration D và chứng cứ trace. |
| [evaluation.py](../../../../ai-service/research/evaluation.py) | Tổng hợp các tỷ lệ từ OracleResult và cost từ ledger. |
| [runner.py](../../../../ai-service/research/runner.py) | Khởi tạo client, cấp turn, phục vụ action, chốt trace, chấm sau run và ghi checkpoint. |
| [tests](../../../../ai-service/tests) và [scripts](../../../../ai-service/scripts) | Gold controls, regression tests và lệnh xuất JSON Schema. |

Client nghiên cứu giao tiếp bằng generator. Mỗi lần yield gửi một tool request, lựa chọn giỏ để dành quỹ final hoặc final read. Client nhận public turn/observation đã chiếu qua contract; không nhận tham chiếu tới Simulator, Manifest, timeline hoặc oracle. Code Python của nhóm là plugin tin cậy chạy cùng process. Dữ liệu ẩn với interface; cách ly plugin bên thứ ba có khả năng tự đọc filesystem cần process sandbox riêng trong tương lai.

Quyết định dùng miền hữu hạn và bảng giá nguyên VND để kiểm được oracle bằng tay trước khi thêm solver. Giữ runtime và research ở hai package. Các phase 3B–3E sẽ dùng cùng interface sau phê duyệt.
