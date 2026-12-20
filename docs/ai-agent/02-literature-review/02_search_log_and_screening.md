# Nhật ký truy hồi và sàng lọc · 29/11/2026

Truy hồi trực tiếp theo title/ID áp dụng cho toàn bộ bản ghi phía dưới; URL là khóa tái lập khi kết quả search engine thay đổi. Các truy vấn khám phá tiêu biểu đã chạy (tiếng Anh giữ nguyên mục đích tìm). Không ghi số hit toàn chỉ mục vì giao diện không cung cấp corpus ổn định.

| Lượt | Truy vấn / nguồn | Quyết định |
|---|---|---|
| Seed v2 | RAG, Adaptive-RAG, Self-RAG, ReAct, TravelPlanner, τ-bench, Golovin & Krause, Cho & Garcia-Molina; mở URL primary | Giữ retrieval/planning làm baseline; đọc sâu điều kiện áp dụng của adaptive greedy và refresh. |
| Test selection | `cost effective active learning noisy observations EC2 decision region determination test selection value of information Golovin Krause Ray 2010`; `stochastic boolean function evaluation ordering tests cost optimal conjunction c probability failure Deshpande Hellerstein Kletenik` | Giữ EC², SBFE, adaptivity gaps, decision diagrams; loại mirror trùng với arXiv/NeurIPS. |
| Phân bổ tài nguyên | `Krause Guestrin Optimal Value of Information in Graphical Models JAIR arxiv`; `optimal research budget language agents cost accuracy AI Agents That Matter FrugalGPT budget 2025 2026 agent` | Giữ VOI và cost–accuracy; bỏ video và tin tức. |
| Giỏ/CSP | `multiple choice knapsack problem Sinha Zoltners 1979 multiple choice knapsack DOI`; `constraint programming for planning TravelPlanner satisfiability modulo theories travel planning Hao language agents formal verification 2024 2025` | Giữ INFORMS và bài NAACL. Ghép preprint và proceedings của Hao thành một bản ghi. |
| Retail mới | `shopping benchmark 2026 retail multi item basket constraints agent ShoppingBench shopping arxiv 2026` | Giữ ShoppingBench và ComboShoppingBench; loại E-Commerce Bench hướng điều hành cửa hàng. |
| Evidence | `incomplete information relational databases Imielinski Lipski 1984 provenance semirings Green Tannen DOI`; `"agent" "stale" tool responses dynamic environment benchmark verification 2026 arxiv freshness shopping` | Giữ incomplete DB, Concord, EnvTrustBench. Không đưa Provenance Semirings vào corpus vì nguồn publisher không mở thành công ở lượt đối chiếu. |
| Thống kê | `Newcombe improved confidence intervals difference paired proportions 1998 pubmed paired` | Giữ phương pháp CI ghép cặp, không dùng công thức hai mẫu độc lập. |

**Tập giữ lại: 30 công trình.** FT = đã khai thác bản toàn văn (phần định nghĩa/phương pháp và kết quả liên quan, không hàm ý kiểm lại toàn bộ chứng minh/phụ lục). FT* = đã đọc đoạn định nghĩa trong toàn văn, chưa audit toàn bài. A = dựa vào abstract hoặc tóm tắt học thuật/landing page; M = chỉ kiểm metadata. Với các bản ghi arXiv không có venue bên dưới, năm là năm của bản ghi, chưa kiểm riêng publication status cuối. Nhãn này bảo vệ việc đọc đúng mức bằng chứng.

| Key | Track | Mức | Bản được đối chiếu |
|---|---|---|---|
| rag | A | A | [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401) · arXiv 2020 |
| adaptiveRag | A | A | [Adaptive-RAG: Learning to Adapt Retrieval-Augmented Large Language Models through Question Complexity](https://arxiv.org/abs/2403.14403) · NAACL 2024, long paper |
| selfRag | A | A | [Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection](https://arxiv.org/abs/2310.11511) · arXiv 2023 |
| dpr | A | A | [Dense Passage Retrieval for Open-Domain Question Answering](https://arxiv.org/abs/2004.04906) · arXiv 2020 |
| colbert | A | A | [ColBERT: Efficient and Effective Passage Search via Contextualized Late Interaction over BERT](https://arxiv.org/abs/2004.12832) · arXiv 2020 |
| react | B | A | [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629) · arXiv 2022 |
| reflexion | B | A | [Reflexion: Language Agents with Verbal Reinforcement Learning](https://arxiv.org/abs/2303.11366) · arXiv 2023 |
| planSolve | B | A | [Plan-and-Solve Prompting: Improving Zero-Shot Chain-of-Thought Reasoning by Large Language Models](https://arxiv.org/abs/2305.04091) · arXiv 2023 |
| toolformer | B | A | [Toolformer: Language Models Can Teach Themselves to Use Tools](https://arxiv.org/abs/2302.04761) · arXiv 2023 |
| travel | F | A | [TravelPlanner: A Benchmark for Real-World Planning with Language Agents](https://arxiv.org/abs/2402.01622) · arXiv 2024 |
| tau | F | A | [τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045) · arXiv 2024 |
| webshop | F | A | [WebShop: Towards Scalable Real-World Web Interaction with Grounded Language Agents](https://arxiv.org/abs/2207.01206) · arXiv 2022 |
| agentsMatter | E/F | A | [AI Agents That Matter](https://arxiv.org/abs/2407.01502) · arXiv 2024 |
| selective | D | A | [Selective Classification for Deep Neural Networks](https://arxiv.org/abs/1705.08500) · arXiv 2017 |
| alce | D | A | [Enabling Large Language Models to Generate Text with Citations](https://arxiv.org/abs/2305.14627) · arXiv 2023 |
| adaptiveSub | E | FT | [Adaptive Submodularity: Theory and Applications in Active Learning and Stochastic Optimization](https://arxiv.org/abs/1003.3967) · JAIR 42 (2011), journal; bản arXiv đầu 2010 |
| ec2 | E | FT | [Near-Optimal Bayesian Active Learning with Noisy Observations](https://arxiv.org/abs/1010.3091) · NeurIPS 2010, proceedings |
| sbfe | E | A | [Approximation Algorithms for Stochastic Boolean Function Evaluation and Stochastic Submodular Set Cover](https://arxiv.org/abs/1303.0726) · arXiv 2013 |
| adaptGap | E | A | [Adaptivity Gaps for the Stochastic Boolean Function Evaluation Problem](https://arxiv.org/abs/2208.03810) · arXiv 2022 |
| dd | E | A | [Cost-Optimal Decision Diagrams for Stochastic Boolean Function Evaluation](https://arxiv.org/abs/2606.24672) · arXiv 2026 |
| combo | C/F | FT | [ComboShoppingBench: Evaluating LLM Agents for Budget-Constrained Basket Shopping with Coupons](https://arxiv.org/abs/2608.09282) · arXiv v1 (2026), preprint |
| formal | B/C | FT | [Large Language Models Can Solve Real-World Planning Rigorously with Formal Verification Tools](https://aclanthology.org/2025.naacl-long.176/) · NAACL 2025, long paper |
| shopping | F | A | [ShoppingBench: A Real-World Intent-Grounded Shopping Benchmark for LLM-based Agents](https://arxiv.org/abs/2508.04266) · AAAI 2026 theo ghi chú tác giả trên arXiv |
| stale | D/E | A | [When Agent Context Goes Stale: Incoherence in Volatile Agent Context](https://arxiv.org/abs/2610.05281) · arXiv 2026 |
| overtrust | D/F | FT* | [When Agents Overtrust Environmental Evidence: An Extensible Agentic Framework for Benchmarking Evidence-Grounding Defects in LLM Agents](https://arxiv.org/abs/2605.08828) · arXiv 2026 |
| cho | E | FT | [Effective Page Refresh Policies for Web Crawlers](https://doi.org/10.1145/958942.958945) · ACM Transactions on Database Systems (2003) |
| knapsack | C | A | [The Multiple-Choice Knapsack Problem](https://doi.org/10.1287/opre.27.3.503) · Operations Research (1979) |
| incomplete | D | M | [Incomplete Information in Relational Databases](https://projects.csail.mit.edu/jacm/References/imielinskil1984%3A761.html) · Journal of the ACM (1984) |
| voi | E | A | [Optimal Value of Information in Graphical Models](https://arxiv.org/abs/1401.3474) · JAIR 35 (2009) |
| paired | F | A | [Improved Confidence Intervals for the Difference Between Binomial Proportions Based on Paired Data](https://pubmed.ncbi.nlm.nih.gov/9839354/) · Statistics in Medicine (1998) |

**Cần đọc thủ công trước tuyên bố novelty.** Đọc sâu hai preprint về stale context, kiểm lịch và cost của revalidation trong Concord; tìm nghiên cứu industrial cache invalidation trong retail, benchmark có partial observability và proof of infeasibility. Tra tiếp IEEE Xplore/ACM/OpenReview bằng `("verification" OR "revalidation") AND ("cost" OR "budget") AND ("tool-using agent" OR "basket")`. Kiểm chứng minh adaptive cover theo đúng phiên bản và đính chính trước khi dùng bất kỳ cận nào. Không tính lượt tra cứu tương lai vào kết quả đã làm.
