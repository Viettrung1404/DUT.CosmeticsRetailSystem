# Báo cáo hoàn tất Phase 3 · GlowUp AI Agent

## Revision 3F · 2026-11-30

Phase 3F thay oracle, metrics và cost model bằng phiên bản 3f-v2 / 3d-adapter-fanout-v2, đồng thời chạy lại 500 lượt trên cùng development fixture. **Gate A PASS** cho nghiên cứu offline sau phê duyệt. **Gate B BLOCKED** cho nghiên cứu end-to-end, chờ model thật/quota và xử lý các contract còn lỗi. Backend test cách ly đã được xác minh; lượt AI adapter đạt 19/21 ca với 27 HTTP attempts. Không mở held-out. Nội dung và artifacts 3A–3E phía dưới là hồ sơ lịch sử. [Báo cáo 3F](../3f-baseline-hardening/06_phase_3f_completion_report.md) · [Trước/sau](../3f-baseline-hardening/results/before-after.json)

## Snapshot trước Phase 3F

**Trạng thái Phase 3: hoàn tất hạ tầng và pilot development offline, chưa đủ điều kiện chuyển Phase 4.** 500 lượt pilot tái lập với checkpoint và 125 test qua. Chưa mở held-out. Phí dịch vụ phát sinh 0 đồng. [Pilot analysis](README.md) · [Kết quả test](results/tests.xml)

| Phase | Kết quả đã có | Giới hạn khi nghiệm thu |
|---|---|---|
| 3A · Research infrastructure | Dataset dev có validation, public contracts, simulator T0/T1, oracle độc lập, scorecard và runner/ledger. | Oracle là tham chiếu synthetic. Cần tách local refusal khỏi wire denial, đánh dấu provenance final action và thống nhất witness cho chứng chỉ. [Báo cáo 3A](../3a-research-infrastructure/08_phase_3a_completion_report.md) |
| 3B · Deterministic baselines | B0 enumeration, final gate ba giá trị, A/F/H, calibration dev và scaling. | Tại cap vận hành, F và H hòa về số thành công, coverage và cost. H rất ít lợi thế khi quỹ nới. [Báo cáo 3B](../3b-deterministic-baselines/README.md) |
| 3C · LLM baselines | Gateway ba provider, local privacy guard, B0-rule/B0-LLM/B1/B2 và mock capability validation. | Pilot model thật BLOCKED, model selection và fair tuning thật chưa hoàn tất. Parser/RAG/ReAct trong block mock trượt cả hai tình huống protocol. [Báo cáo 3C](../3c-llm-baselines/README.md) |
| 3D · Backend contracts | Tám nhóm adapter, mapping tiền hàng hậu ưu đãi 0 điểm, fixture, contract tests và mock hop counts. | Chưa có deployment/test DB cách ly được cho phép. Chưa đo HTTP vật lý và chưa làm parity theo API thật. [Báo cáo 3D](../3d-backend-contracts/README.md) |
| 3E · Pilot evaluation | Development pilot, lexical sensitivity, paired variance/power, audit opportunity/oracle/fidelity, dự toán quota, ledger checkpoint/resume, raw và plots. | Semantic retrieval, network latency, real-model quality/quota, backend parity và downstream HTTP chưa đo. 96 family chỉ đủ cho kế hoạch mô tả trong điều kiện hiện tại. [Manifest](results/manifest.json) · [Hướng dẫn tái lập](reproducibility.md) |

## Điều kiện trước khi đề xuất Phase 4

1. Có test deployment được chủ dự án cho phép, xác minh parity tool contracts và đo hop telemetry cho endpoint chính. Chốt cách xử lý 404 sai chủ, 403, lỗi scope, missing inventory và case Full INCI chưa có.
2. Khắc phục điểm chấm oracle về denial, final provenance và witness. Kiểm protocol safety của B0-rule/B0-LLM/B1/B2 bằng fixture cùng policy quyền trước khi so phương pháp.
3. Kiểm model thật theo điều kiện 0 đồng và privacy, tune B2 công bằng trên dev, sau đó khóa model revision, prompts, candidate retrieval, budget, lịch retries và metrics.
4. Ước lượng SD HTTP vật lý và discordance thực trên family dev, chốt cỡ mẫu và ngưỡng trước held-out. Nếu chỉ đủ 96 family, đăng ký endpoint mô tả và giới hạn tuyên bố. Report rõ tỷ lệ decision có cơ hội thích ứng, giữ baseline F và H cùng điều kiện.

**Quyết định hiện tại: chưa đề xuất chuyển Phase 4.** Phần E-static và E-adaptive chỉ có thiết kế thực nghiệm. [Thiết kế Phase 4 và guardrails](README.md)
