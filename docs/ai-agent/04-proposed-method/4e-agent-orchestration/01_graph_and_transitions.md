# Graph specification · Phase 4E

`app.agent_runtime.AgentRuntime` là public Python boundary cho host đã xác thực. Luồng task dùng LangGraph StateGraph phiên bản 1.2.24, pin trong project và uv.lock, chạy trên CPython 3.14. Các modules router, planner, evidence state, verification selector, gateway và solver 4A–4D đã chuyển vào app. Simulator chỉ triển khai read port và fixture timeline ở research. Cả simulator và backend bridge đều đi qua ReadExecutor, Ledger và final admission chung. [Graph API](https://docs.langchain.com/oss/python/langgraph/graph-api) · [Version](https://pypi.org/project/langgraph/1.2.24/) · [Runtime](../../../../ai-service/app/agent_runtime.py) · [Executor](../../../../ai-service/app/executor.py)

```mermaid
flowchart TD
  A[Admit request in SQLite] --> P[Bind server scope and project public input]
  P --> R[Route]
  R --> Q{Input missing or refused}
  Q -->|yes| B[Build response and pause or close run]
  Q -->|no| T[Prepare task and initial reads]
  T --> E[Shared executor at final stage]
  E --> F{Final gate}
  F -->|hard violation with reserve| J[Screen one replacement]
  J --> F
  F -->|verified or terminal cause| B
  B -->|authorized pending answer| A
```

Nhánh lookup/hậu mãi đi thẳng tới read path sau scope guard; reserve cho giỏ được nhả ở nhánh đó. Graph chạy bốn node với recursion limit 12 và trả kết quả qua response builder ở biên invoke. Read, preview, final admission và repair là các bước của executor chung. Graph không cấu hình node retries hoặc telemetry từ ứng dụng ra LangSmith.

| Transition | Điều kiện | reasonCode hoặc receipt |
|---|---|---|
| Request → authority | Unique request trong conversation đã xác thực, config và deadline đã khóa | host_session_bound |
| Authority → privacy → routing | Host xác nhận principal và grants. Chỉ catalog ID hợp lệ được dùng làm public prompt projection | catalog_ids_only và route reason của 4D |
| Routing → clarify hoặc refuse | Thiếu field quyết định, mutation, scope thiếu, gateway lỗi | route reason, provider code đã lọc, hoặc authorization status |
| Routing → planning/direct | Có đủ slots và finite C, hoặc lookup được cấp scope | finite_plan / direct_read |
| Planning → read | Key được phép, tiến triển theo candidate frontier, còn deadline/cap và reserve | tool:HTTP-code. Ledger charge trước dispatch |
| Read → final | B0 có ứng viên đủ điều kiện, selection đúng C, T1 và reserve hợp lệ | final_admitted |
| Final → repair | Final thấy hard violation có chứng cứ, còn cap cho screen và final, repair count bằng 0 | replacement_screened |
| Final → terminal | Final SAT, chứng chỉ có witness, hết cap, source lỗi hoặc thiếu evidence | Một trong bảy runtime statuses và reasonCode |
| Clarify → resume | Đúng owner/conversation/scope/hash/config, challenge hợp lệ và còn TTL | challenge_consumed_fresh_evidence |

E-static/E-adaptive giữ cơ chế 4B/4C. B0 runtime 4E chỉ thử sửa khi final có VIOLATED đã quan sát và còn sức chứa cho stock screening cùng mandatory stock/preview. UNKNOWN hoặc lỗi nguồn không tự kích repair. Repair dùng lại B0 và gate; mọi giỏ mới đều được xác minh ở T1. Historical harness 4C/4D giữ chế độ cũ để so archive. [Handoff 4C](../4c-e-adaptive/01_policy_specification.md) · [Handoff 4D](../4d-routing-and-planning/02_constraint_planner_and_repair.md) · [Solver](../../../../ai-service/app/deterministic.py)

