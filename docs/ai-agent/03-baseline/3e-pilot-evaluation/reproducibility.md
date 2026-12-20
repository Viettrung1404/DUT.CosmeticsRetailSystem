# Tái lập, ledger và ngân sách thực nghiệm

## Chạy development

Từ thư mục ai-service với CPython và lock của repository:

~~~powershell
uv run --offline --locked python -m research.phase3e --limit-new 37
uv run --offline --locked python -m research.phase3e
uv run --offline --locked python -m research.phase3e
uv run --offline --no-project --with matplotlib==3.10.8 python scripts/plot_phase3e.py
uv run --offline --locked ruff check .
uv run --offline --locked ruff format --check .
uv run --offline --locked pytest -q --junitxml=../docs/ai-agent/03-baseline/3e-pilot-evaluation/results/tests.xml
~~~

Lệnh vẽ cần matplotlib 3.10.8 cục bộ, cài riêng vào uv cache nếu thiếu. Lệnh phân tích và tests dùng lock có sẵn. Chọn file checkpoint mới qua --checkpoint và thư mục kết quả qua --output để chạy độc lập. Runner chỉ mở manifest development cố định; không có tham số nhập split khác. [Runner Phase 3E](../../../../ai-service/research/phase3e.py) · [Plotting script](../../../../ai-service/scripts/plot_phase3e.py)

Ledger SQLite mặc định tại ai-service/.runs/phase3e.sqlite3. Khóa mỗi hàng gồm block hash, arm, cap và task, kèm family và terminal payload. Block hash bao phủ source/lock, dev manifest, fit, backend audit và cấu hình. Mỗi lượt hoàn tất commit riêng. Khi resume, lượt đã commit được đọc lại, lượt chưa commit được tính từ đầu. Resume ở granularity task, cho driver offline tuần tự, chưa dùng để phục hồi một request API vật lý đang bay. Đổi code hoặc config tạo block mới. [Manifest](results/manifest.json)

Chạy với checkpoint mới đã dừng sau 37 lượt, tiếp tục thêm 463 lượt và tái sử dụng 37 lượt. Chạy thứ ba đọc lại cả 500 hàng. Gzip raw lưu stage observations, kết quả, oracle, logical budget, simulated/physical counters và mock gateway events. Dữ liệu gồm các ca phát triển có canary tổng hợp. Chỉ artifacts dành cho fixture được lưu tại docs. Thời gian chạy thay đổi giữa máy, còn checkpoint replay xuất lại đúng payload đã commit. [Raw results](results/raw.jsonl.gz) · [Test report](results/tests.xml)

## Dự toán final experiment, điều kiện ngân sách 0 đồng

| Block dự kiến | Worst-case calls | Quỹ và điều kiện |
|---|---:|---|
| Phase 3E đã chạy | 500 lượt runner, 0 HTTP vật lý | Local offline. 0 đồng. |
| Capability pilot | 5 logical probes/provider, tối đa 15 lượt probe toàn shortlist | Chưa chạy. Kịch bản dự toán dùng retry=0. Có quota/billing-off/license/privacy đã xác minh trước khi gọi. |
| Dev tuning một model | Tối đa 100 attempts cho 25 ca × (B0-LLM 1 + B1 1 + B2 2), thêm cap 5 của B2 tối đa 125 | Worst-case 225 attempts để lập quỹ. Requests retry nếu được phép vẫn nằm trong cap. So cùng model, fixture và protocol. |
| Held-out mô tả block verification | 96 family × 5 arm A/F/H/E-static/E-adaptive × 14 logical tool calls = **6.720** | B0 gold slots, **0 LLM attempts**. Dự trù biên adapter tối đa 13.440 attempts theo giả định mọi logical call fan-out tối đa 2, không retry và chưa tính HTTP nội bộ dependency. Đo lại trước block thật. |
| Held-out mô tả block parser/RAG/ReAct | 96 family × (1 + 1 + 2) = **384 LLM attempts**, và tối đa 96 × 3 × 14 = **4.032 logical tools** | Một model/ một revision, một lần lặp. 2.227.200 input token reserve và 196.608 output token reserve ở trần 5.800/512 mỗi request. B0-rule có thể bổ sung 1.344 logical tool calls, không dùng LLM. |
| Tham chiếu NI 437 family đủ điều kiện | 30.590 logical tool calls cho năm policy. B0-LLM/B1/B2 tốn tối đa 1.748 attempts nếu chạy cả block model ở 437 family | Kịch bản power, chưa cam kết chạy. Tính lại theo tỷ lệ family đủ điều kiện, quota thật và số lần lặp. |

Trần 5.800 input là reserve bảo thủ phía client, dựa trên kích thước body gửi (bao gồm tool schema, observation và padding). Mock cap 2 cho dải observed reserve 2.944–5.759; đây không phải số token thực. Phải pin revision và kiểm payload/token usage thật trước khi dùng trần này. Ba lần lặp sẽ nhân ngân sách khoảng ba lần và vẫn phân cụm theo family. [Raw gateway events](results/raw.jsonl.gz) · [Gateway accounting](../../../../ai-service/app/llm_gateway.py)

**Quota tài khoản thực chưa xác minh.** Dùng 20% headroom dựa trên lượng còn lại trong chính account/project. Mỗi ngày chạy không vượt min của RPD, RPM × số phút lập lịch, TPD chia reserve/request và TPM theo cửa sổ. Tách input/output buckets khi provider cung cấp. Với bảng công khai Groq GPT-OSS 20B là 30 RPM, 1.000 RPD, 8.000 TPM, 200.000 TPD, kịch bản bảo thủ giữ 80% quota và reserve tối đa 6.312 token/attempt cho phép **1 request/phút và 25 request/ngày** nếu quota được ghi nhận theo tổng vào/ra. 384 attempts cần ít nhất 16 ngày kể cả với quỹ công khai nguyên vẹn. Cộng 5 probe cho model được chọn và 225 attempts dev tuning thành 614, khoảng 25 ngày ở kịch bản này. Đây là dự toán theo trần công khai, không phải SLA hay số dư tài khoản. [Groq quota công khai](https://console.groq.com/docs/rate-limits) · [Groq account limits](https://console.groq.com/settings/limits)

Gemini 3.1 Flash-Lite có Free Tier theo tài liệu; dùng quota thực của project trong AI Studio để lập lịch, quy đổi mốc reset Pacific Time. Hiện chưa thể tính số ngày cho tài khoản Gemini. Chỉ gửi payload synthetic đã duyệt. Ollama chưa có runtime/digest local khả dụng để đo throughput. Nếu 429 không có Retry-After tin cậy, dừng block, đối soát số dư và ghi trạng thái trước resume. Khi môi trường chưa hỗ trợ ledger quota vật lý bền vững, mỗi đợt live phải lưu riêng attempt, kết quả, quota window, retry disposition và kết nối với gateway, gồm attempt timeout chưa xác định tính phí. Chưa bật billing, chưa cấp API credentials cho pilot và chưa gọi API thật. [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Gemini quota theo project](https://ai.google.dev/gemini-api/docs/rate-limits) · [Hồ sơ 3C](../3c-llm-baselines/results/real-pilot-status.json)
