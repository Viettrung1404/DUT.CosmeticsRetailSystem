# Model card · Verification Utility Estimator 4a-probability-v1

- **Dùng cho** xếp hạng offline một optional verification action đủ điều kiện trong dự án GlowUp. Input là Features 4a-features-v1; output là xác suất meaningful theo 4a-label-v1.
- **Dữ liệu** 6.234 pre-action examples, gồm 3.970 rows sinh bởi generator bổ sung và 2.264 rows từ bộ development synthetic gốc. Validation xem riêng 15 families. Dữ liệu hoàn toàn synthetic và xác suất chưa được xác nhận trên phân bố khách hàng thực.
- **Cấu hình đề xuất** dùng M1. M0 là statistical control. M2 là logistic sensitivity với fallback M1 theo support pattern và thành phần thiếu. Artifacts gồm model weights, smoothing counts, encoder và version.
- **Giới hạn** one-step labels, stage/tick mô phỏng, state sampling hữu hạn và phụ thuộc nội bộ family. Quota/latency nhà cung cấp, egress, security, correctness và final admission thuộc các kiểm chứng độc lập. Xác suất utility không dùng để nới quyền hoặc thay final gate. Chưa có kết quả end-to-end cho E-static/E-adaptive.
- **Tái lập** dùng Python 3.14 và seed 401; model và calibration payload có SHA-256 trong manifest. [Manifest](manifest.json) · [Evaluation](evaluation.json) · [Model artifact](model.json)
