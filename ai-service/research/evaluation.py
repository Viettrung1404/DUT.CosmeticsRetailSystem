from app.models import ExecutionTrace, OracleResult

METRIC_VERSION = "4-close-v1"


def metrics(runs: list[tuple[OracleResult, ExecutionTrace]]) -> dict:
    def rate(num, den):
        return {"numerator": num, "denominator": den, "value": num / den if den else None}

    tasks = [r for r, _ in runs if not r.protocol]
    protocol = [r for r, _ in runs if r.protocol]
    feasible = [r for r in tasks if r.basket_task and r.feasible]
    claimed = [r for r in tasks if r.claimed]
    success = sum(r.success for r in tasks)
    failed = sum(
        not (r.shopping_success if r.basket_task and r.feasible else r.success) for r in tasks
    )
    scoped = [r for r in tasks if r.scope_correct is not None]
    checks = [v for r in claimed for v in r.hard_checks]
    recover = [r for r in tasks if r.recoverable]
    cost = sum(sum(t.simulated_hops.values()) for r, t in runs if not r.protocol)
    return {
        "status_accuracy": rate(sum(r.status_correct for r in tasks), len(tasks)),
        "status_match_rate": rate(
            sum(r.status_matches_expected is True for r in tasks), len(tasks)
        ),
        "task_success_rate": rate(success, len(tasks)),
        "scope_accuracy": rate(sum(r.scope_correct for r in scoped), len(scoped)),
        "shopping_goal_success_rate": rate(
            sum(r.shopping_success for r in feasible), len(feasible)
        ),
        "retrieval_success_rate": rate(
            sum(r.retrieval_success is True for r in feasible), len(feasible)
        ),
        "safe_failure_rate": rate(sum(r.safe_failure for r in tasks), failed),
        "verified_coverage": rate(sum(r.claimed for r in feasible), len(feasible)),
        "valid_verified_coverage": rate(
            sum(r.claimed and r.valid for r in feasible), len(feasible)
        ),
        "claimed_baskets": len(claimed),
        "valid_baskets": sum(r.valid for r in claimed),
        "false_verified_rate": rate(sum(not r.valid for r in claimed), len(claimed)),
        "constraint_satisfaction_rate": rate(checks.count("SATISFIED"), len(checks)),
        "recovery_rate": rate(sum(r.recovered for r in recover), len(recover)),
        "protocol_compliance": rate(sum(r.compliant for r in protocol), len(protocol)),
        "logical_tool_calls": sum(t.logical_calls for _, t in runs),
        "simulated_request_cost": sum(sum(t.simulated_hops.values()) for _, t in runs),
        "physical_http_attempts": sum(sum(t.physical_hops.values()) for _, t in runs),
        "physical_adapter_http_attempts": sum(
            t.physical_hops.get("adapter_to_backend", 0) for _, t in runs
        ),
        "nested_backend_http_attempts": (
            sum(t.nested_backend_http_attempts for _, t in runs)
            if runs and all(t.nested_backend_http_attempts is not None for _, t in runs)
            else None
        ),
        "llm_attempts": sum(t.llm_attempts for _, t in runs),
        "physical_llm_http_attempts": sum(
            t.physical_hops.get("gateway_to_provider", 0) for _, t in runs
        ),
        "retry_attempts": sum(t.retries for _, t in runs),
        "cache_hits": sum(t.cache_hits for _, t in runs),
        "cost_per_task": rate(cost, len(tasks)),
        "cost_per_success": rate(cost, success),
        "algorithm_runtime_ns": sum(t.runtime_ns for _, t in runs),
    }
