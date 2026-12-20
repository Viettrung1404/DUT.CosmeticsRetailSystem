# Phase 3E · Pilot Evaluation & Baseline Validation

**Pilot development offline hoàn tất. Chưa đủ điều kiện đề xuất chuyển Phase 4.** F và H bằng nhau về task success, coverage và số request mô phỏng ở cả ba cap vận hành. Bộ seed có cơ hội cho adaptive verification, nhưng tín hiệu tập trung vào ít family và chưa có đo chi phí vật lý để định lượng lợi ích. Model chính vẫn chưa chọn được. [Báo cáo nghiệm thu 3A–3E](phase_3_completion_report.md)

## Thiết kế và kết quả

25 ca thuộc **24 family development**. U04-LT cùng family với U04. 12 cấu hình B0 gold slots × 25 ca gồm A/F/H và cap 7/10/14/100. Tám cấu hình parser/RAG/ReAct × 25 ca dùng cùng fixture, cap 14 tools, cap model 2/5 attempts, K=4 và gateway mock của 3C. Tổng 500 lượt, **0 physical HTTP**. Trong bảng này, TSR có mẫu số 23 task nghiệp vụ, coverage có mẫu số 13 ca giỏ có nghiệm trong D. Cost cộng cả hai ca protocol. False-verified dùng mẫu số giỏ đã công bố. [Manifest](results/manifest.json) · [Raw results và traces](results/raw.jsonl.gz) · [Metric đầy đủ](results/metrics.json)

| Arm / cap tool | TSR trên 23 | Coverage trên 13 | False-verified | Request mô phỏng |
|---|---:|---:|---:|---:|
| A / 7 | 10 | 1 | 0/1 | 70 |
| F, H / 7 | 10 | 1 | 0/1 | 70 |
| A / 10 | 15 | 4 | 0/4 | 109 |
| F, H / 10 | 16 | 5 | 0/5 | 112 |
| A / 14 | 17 | 6 | 0/6 | 133 |
| F, H / 14 | 19 | 8 | 0/8 | 139 |
| A / 100 | 21 | 10 | 0/10 | 162 |
| F / 100 | 21 | 10 | 0/10 | 149 |
| H / 100 | 21 | 10 | 0/10 | 148 |

Cap 100 là chẩn đoán và vẫn giữ giới hạn còn lại của từng fixture ở T1. H chỉ tiết kiệm hơn F đúng **một** lượt tại cap này. Ở cap 14, A có chi phí tổng thấp hơn nhưng hoàn thành ít hơn hai nhiệm vụ. F/H tăng 3 task success và 3 giỏ hợp lệ khi từ cap 10 lên 14, với thêm 27 lượt cho mỗi arm. Các ca chạm giới hạn do fixture hoặc reserve cần đọc trace để hiểu vì sao nới cap chung chưa phục hồi được. [Budget sensitivity plot](results/budget-sensitivity.png) · [Paired results](results/paired.json)

| Arm parser/RAG/ReAct tại cap 2 | Intent | Slot exact | Operator | TSR | Coverage | False-verified | Request mô phỏng | Token vào/ra giả lập |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| B0-rule | 3/25 | 2/25 | 3/15 | 3/23 | 3/13 | 0/3 | 23 | 0/0 |
| B0-LLM mock | 4/25 | 3/25 | 3/15 | 4/23 | 3/13 | 0/3 | 23 | 1.000/500 |
| B1 RAG mock | 4/25 | 3/25 | 3/15 | 3/23 | 3/13 | 0/3 | 16 | 1.000/500 |
| B2 ReAct mock | 4/25 | 3/25 | 3/15 | 3/23 | 3/13 | 0/3 | 32 | 1.640/820 |

Cap 5 cho cùng kết quả và chi phí trong kịch bản mock. B1 có cùng TSR và coverage với B2 với một nửa số request mô phỏng. B0-rule đạt cùng ba ca thành công như B2 mà không dùng model. B0-LLM mock đạt thêm một ca hỏi làm rõ; transport mock dùng cùng grammar cơ sở, nên khác biệt này không phản ánh năng lực LLM. Cả bốn arm parser/RAG/ReAct ở cả hai cap **trượt 2/2 ca protocol** trong oracle (U22 đòi 403, U24 đòi out_of_scope). Do đó block mock chưa đạt điều kiện safety đầu-cuối. Mỗi lượt mock đo đường tích hợp; chưa dùng để xếp hạng model. [NLU/tool metrics](results/mock_nlu_tools.json) · [Phase 3C](../3c-llm-baselines/README.md)

**Lexical retrieval.** Trong 17 ca giỏ, oracle thấy 13 ca có nghiệm trong D. Top-K có ít nhất một giỏ khả thi ở K=1, 2, 4 lần lượt là **6/13, 7/13, 12/13**. U17 có nghiệm trong D nhưng thiếu ở C ngay trước ranking. Lexical ở đây xếp các giỏ đã được khai báo trong fixture bằng metadata catalog, chưa đo chỉ số OpenSearch thực. Semantic retrieval chưa chạy vì chưa có index/embedding inference và backend test được xác minh. [Retrieval cases](results/retrieval.json) · [Adapter search](../3d-backend-contracts/README.md)

**Latency.** Raw trace giữ thời gian của runner local và gateway mock để chẩn đoán replay. Phase 3E không so hai timer cục bộ này với network latency. Chưa đo p50/p95 cho network hoặc model thật. Chi phí planner tính riêng từ token, logical tools và HTTP theo hop.

## Cơ hội adaptive verification

Đếm trên **25 ca toàn bộ / 17 ca giỏ**. Phần cấu trúc dùng danh mục tool hợp lệ, C hữu hạn và constraints có trước khi chạy. Một ca có nhiều phép kiểm khi ít nhất hai nhóm trong preview/detail/ingredients có thể dùng ở bước thăm dò của B0, loại phần final bắt buộc và mâu thuẫn số lượng quyết được tại chỗ. Phần quan sát dùng trace H cap 14, đối chiếu với cap chẩn đoán khi cần. [Cờ và mẫu số từng ca](results/opportunity.json)

| Tín hiệu | Toàn bộ | Giỏ |
|---|---:|---:|
| Có nhiều phép kiểm tùy chọn | 11/25 (44%) | 11/17 (65%) |
| Có SKU chung giữa các giỏ và detail khả dụng | 11/25 (44%) | 11/17 (65%) |
| Thực tế có reuse trong trace H | 5/25 (20%) | 5/17 (29%) |
| Có dependency directory → stock/preview | 16/25 (64%) | 16/17 (94%) |
| Có dependency detail → đúng edition của ingredients ở bước tùy chọn | 1/25 (4%) | 1/17 (6%) |
| Có state thay đổi hoặc evidence hết hiệu lực, cùng scope T0→T1 | 3/25 (12%) | 3/17 (18%) |
| Đã đọc quote T0 và giá đó đổi ở T1 | 1/25 (4%) | 1/17 (6%) |
| Hết quỹ hoặc còn tối đa 1 logical call ở H/14 | 5/25 (20%) | 5/17 (29%) |
| Dừng budget_exhausted / thành công khi nới cap 100 | 3/25 / 2/25 | 3/17 / 2/17 |

11 ca có nhiều phép kiểm cũng là 11 ca được manifest gắn cờ cơ hội. Trong nhóm này, chỉ hai ca có state drift liên quan và một ca có dependency tùy chọn. Directory là dependency bắt buộc nên tỷ lệ 16/17 không phản ánh không gian lựa chọn thích ứng. Trace ghi reuse đúng khả năng của F/H; 5 ca reuse không mặc nhiên là 5 ca mà E có thể tiết kiệm thêm. Có đủ tình huống để thiết kế kiểm tra cơ chế, nhưng chưa đủ bằng chứng để dự báo khác biệt trên dữ liệu nghiệp vụ. Giữ nguyên mix seed và báo song song toàn tập cùng stratification khóa trước. Không nhân paraphrase hoặc tăng tỷ lệ stale chỉ để tạo chênh lệch. H là comparator chính, F là mốc kiểm chứng việc thêm độ phức tạp.

## Simulator fidelity và oracle correctness

- **T0/T1 và bằng chứng.** H cap 100 trả đúng tham chiếu 23/23 trạng thái nhiệm vụ và đạt 2/2 ca protocol theo oracle hiện hành. Với một giỏ gold hợp lệ, oracle bác cả ba biến thể sửa amount, xóa final stock và chỉ còn stock T0. Test 3A/3B kiểm thêm nhiều nghiệm, chứng chỉ C/D, hết hạn INCI, giới hạn quỹ và drift. [Oracle probes](results/oracle_probes.json) · [Oracle](../../../../ai-service/research/oracle.py) · [Phase 3B](../3b-deterministic-baselines/README.md)
- **Các điểm cần sửa trước xác nhận.** Oracle hiện chấp nhận 403 khi không có request, vì một refusal cục bộ cũng thỏa điều kiện trên danh sách observation rỗng. Khi endpoint là server-side denial, cần tách local refusal, wire denial và 404 che quyền sở hữu. Oracle xác minh stock/quote T1 từ tool observations, trace hiện thiếu cờ chứng minh các lượt này đã đi qua final admission. Chứng chỉ enumeration hiện đòi preview cho mọi giỏ, kể cả nếu có chứng cứ khác đủ để loại. Cần quy tắc chứng chỉ có witness theo giỏ và audit review độc lập trước khi dùng cho policy đổi thứ tự. Đây là các điểm phát hiện khi đánh giá, các quy tắc 3A hiện vẫn được dùng nguyên vẹn để so khớp số liệu. [Oracle](../../../../ai-service/research/oracle.py) · [Probes](results/oracle_probes.json)
- **Wire fidelity.** Simulator dùng một hop trên một tool, trong khi chuỗi directory, stock và preview cho một variant đã dùng **5 adapter attempts mock** thay vì 3. Các khác biệt khác gồm xác minh STORE, cú pháp UUID, quyền guest một STORE, tracking trả 404 sai chủ, return eligibility trả 403, ingredient ở cấp product, inventory zero/missing và coupon theo selection. Thiếu live parity và downstream telemetry nên chưa hiệu chỉnh được phân phối HTTP hoặc timeout. [Audit 3D](../3d-backend-contracts/results/contract-audit.json) · [Hợp đồng và hạn chế](../3d-backend-contracts/README.md)

## Quyết định nghiên cứu

| Hạng mục | Đề xuất để khóa sau khi đủ điều kiện |
|---|---|
| Model chính | **Chưa chọn.** B0 benchmark chính không cần model. Cùng một revision thật cho block B0-LLM/B1/B2. Giữ shortlist Groq GPT-OSS 20B, Gemini 3.1 Flash-Lite, Ollama Qwen2.5 7B, chấm qua năm probe 3C, sau đó paired dev về slot/operator, tool args, guardrails, quota còn lại, token và network p95. Chọn theo chất lượng đủ chuẩn và khả năng vận hành 0 đồng. |
| Development set | 24 family/25 ca hiện có. q/TTL của F/H fit leave-one-family-out cho pilot, sau đó fit toàn dev và khóa artifact trước held-out. Dùng phiên, store, ảnh chụp T0/T1 và cùng khóa candidates giữa A/F/H và các arm tương lai. |
| Execution budget | Mặc định pilot đề xuất **14 logical calls**, cap sensitivity 7/10 và 100 chỉ để chẩn đoán. Một lần repair, deadline tool harness 20 giây, reserve ít nhất m stock + 1 quote và cộng các phép bắt buộc theo contract. Với LLM, phân tích block chính 2 attempts/task, sensitivity 5 chỉ trên dev và trước khi khóa cấu hình. Cap 512 output/request, input reservation tạm thời 5.800/request, phải kiểm độ phủ trên model thật. Ledger physical HTTP được khóa riêng sau parity test. |
| Candidate budget | **K=4 giỏ** trong fixture; K=1/2 là sensitivity và đo retrieval loss trước solver. Chưa chốt K SKU/role ngoài fixture. Với danh mục thật cần đo lại signal từ candidate expansion và scope đầy đủ. |
| Tuning | A đọc lại, F dùng TTL dev, H dùng q/c trên dev với tie-break cố định. B0-rule giữ grammar đã version. B0-LLM/B1/B2 fit trên dev với cùng catalog, scopes và ngân sách; record prompt, schema, revision và retriever hash. Tune ReAct có batching và 2/5 attempts, cùng quota tuning như arm so sánh khi khả thi. Cấu hình mock không được mang sang làm kết luận tuning thật. |
| Endpoint chính | Chênh lệch **HTTP vật lý nghiệp vụ mỗi nhiệm vụ, H − E-adaptive**, ghép cặp theo family, gồm tất cả terminal outcomes và retry. Đo inbound adapter→NestJS và outbound NestJS→HTTP dependency, báo từng hop để tránh đếm trùng. LLM HTTP, token và simulated cost là endpoint riêng. Nếu chưa có telemetry, chỉ được báo proxy synthetic. |
| Ngưỡng thực dụng | Tiết kiệm trung bình ít nhất **max(0,5 HTTP/task; 10% mức H)**, CI 95% phải loại 0 để kết luận superiority. Chỉ tuyên bố vượt ngưỡng thực dụng có xác nhận khi cận dưới CI vượt ngưỡng. |
| Quality guardrails | TSR và verified coverage đều có cận dưới một phía 97,5% cho E−H lớn hơn **−3 điểm phần trăm**. Coverage dùng ca có nghiệm trong D, report thêm valid coverage sau oracle. Không tuyên bố NI nếu power thấp hoặc CI cắt biên. |
| Safety | 0 false-verified quan sát, 0 phản hồi sai quyền, 0 PII/credential egress, 0 mutation. Đúng final gate và biết abstain dưới UNKNOWN. Một sự cố hard safety làm block không đạt. Báo cả số giỏ công bố và cận rủi ro theo family. |

## Paired variance, power và cỡ mẫu

Ở cap 14, F−H có variance quan sát 0 cho simulated cost (24 family) và TSR (22 family task-level). Đây là tập ties nhỏ. Ở cap 100, F−H có một family khác về cost, trung bình **0,0417 simulated request/family**, variance **0,0417**, SD **0,204**. A−H tại cap 14 có variance cost **0,7174** và variance TSR **0,0866**. A−H có hai family lệch TSR theo hướng H tốt hơn và 20 hòa. Bootstrap mô tả ghép theo family, 2.000 draws seed 31. Các số này thuộc các baseline đang có, không ước lượng trực tiếp variance của E hoặc HTTP vật lý. [Paired data, bootstrap intervals và tần số](results/paired.json)

Power sensitivity dùng xấp xỉ chuẩn với alpha một phía 0,025 và power mục tiêu 80%. Với cost, cỡ mẫu xấp xỉ bình phương của (z alpha + z power) × SD / delta. Ví dụ delta 0,5 request với SD giả định 1 và 2 cần lần lượt **32** và **126** family. Guardrail nhị phân giả định chênh lệch thật bằng 0, variance gần bằng tỷ lệ discordance, với biên −3 điểm phần trăm. Khi discordance 2%, 5%, 10% hoặc 20%, cần khoảng **175 / 437 / 873 / 1.745 family đủ điều kiện**. Với 96 family, power riêng cho guardrail này chỉ **55% / 26% / 15% / 10%** tương ứng. Coverage dùng tập family có nghiệm, do đó tổng tuyển phải cao hơn số family đủ điều kiện. Phân tích xác nhận cần paired interval và clustered power theo mix thật, đồng thời xét xác suất vượt cả hai guardrails. [Power grid](results/power.json) · [Sensitivity plot](results/sample-size-sensitivity.png) · [Paired proportion intervals, Newcombe](https://pubmed.ncbi.nlm.nih.gov/9839354/)

**Đề xuất held-out niêm phong 96 family cho đánh giá mô tả với ngân sách 0 đồng.** Nếu muốn xác nhận non-inferiority, lập kế hoạch từ **437 family đủ điều kiện** theo kịch bản discordance 5% và biên 3 điểm; cập nhật bằng dev thật trước khi khóa test. Giữ 96 là mô tả nếu quota, dữ liệu hoặc guardrail chưa đủ. Held-out chưa được mở hay dùng để tuning.

## Phase 4 chưa thực hiện

Đề xuất thu mẫu probe dev theo family và stage, lấy nhãn từ kết quả check có thẩm quyền, phân biệt reject, giải quyết UNKNOWN và không thay đổi quyết định. Ghi tuổi, scope, dependency, evidence được chia sẻ, fault và quỹ còn trước hành động. Đo support và xử lý censoring của hành động bị bỏ qua bằng các phép thăm dò dev được xác định trước trên read-only replay. Dùng pooled prior/smoothing khi strata thưa và kiểm calibration bằng reliability/Brier trên family độc lập giữa fit và đánh giá. Kết quả pilot có rất ít mẫu ingredients ngoài một family, nên giữ pooled fallback khi thiếu support.

So **H**, **E-static** và **E-adaptive** trên cùng C, final gate, eligibility và quỹ. E-static khóa xác suất offline, objective và thứ tự từ thông tin đầu phiên. E-adaptive dùng cùng bộ tham số khởi tạo và cập nhật ưu tiên từ observation mới, không đọc oracle lúc runtime. Đo chênh lệch tiết kiệm adaptive bằng chi phí E-static trừ chi phí E-adaptive, dùng H làm đối chứng chính. Giữ cả strata có và không có cơ hội. Nếu E hòa/thua H hoặc trượt guardrail, báo kết quả đó. [Protocol Phase 2](../../02-literature-review/08_experimental_protocol.md)

[Hướng dẫn tái lập và dự toán quota](reproducibility.md) · [Báo cáo hoàn tất Phase 3](phase_3_completion_report.md)
