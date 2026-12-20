"""Claim state derived only from observed tool projections and active goal bindings."""

import json
from dataclasses import dataclass, field

# MVP uses conjunctive support. Each role takes the reference supplied by the common executor.
REQUIRED = {
    "product_name": ("search", "detail"),
    "available_quantity": ("search", "detail", "availability"),
    "merchandise_total_vnd": ("preview",),
    "coupon_accepted": ("coupon",),
    "order_status": ("tracking",),
    "line_return_eligible": ("eligibility",),
}
FIELDS = {
    "product_name": ("product_id",),
    "available_quantity": ("product_id", "variant_id", "store_id"),
    "merchandise_total_vnd": ("principal_ref", "store_id", "selection_ref"),
    "coupon_accepted": ("principal_ref", "selection_ref", "coupon_code"),
    "order_status": ("principal_ref", "order_id"),
    "line_return_eligible": ("principal_ref", "order_id", "order_item_id"),
}


@dataclass(frozen=True)
class Source:
    tool: str
    observation_id: str
    observed_at: str
    source_revision: str | None
    scope: str


@dataclass(frozen=True)
class Fact:
    branch: str
    goal: str
    predicate: str
    binding: tuple
    parameters: tuple
    value: object
    status: str
    sources: tuple[Source, ...]
    dependencies: tuple[str, ...]
    validity: str = "same session, matching scope, current observed source"


@dataclass
class SupportBook:
    active: dict = field(default_factory=dict)
    history: dict = field(default_factory=dict)
    trace: list = field(default_factory=list)
    branch_status: dict = field(default_factory=dict)

    def retire(self, branch, reason):
        for key in tuple(self.active):
            if key[0] == branch:
                self.active.pop(key)
        self.branch_status[branch] = "unconfirmed"
        self.trace.append({"branch": branch, "decision": "unconfirmed", "reason": reason})

    def update(self, branch, claims, observations, stale, params, principal, final_quotes):
        previous = {key[1]: fact for key, fact in self.active.items() if key[0] == branch}
        desired = {c["goal_id"] for c in claims}
        if "total" in desired and "budget" in params and "budget" in previous:
            desired.add("budget")
        for goal in previous.keys() - desired:
            self.active.pop((branch, goal))
        result = []
        affected = set()
        for claim in sorted(claims, key=lambda c: c["goal_id"] != "product"):
            c = dict(claim)
            goal, predicate = c["goal_id"], c["predicate"]
            scope = tuple((k, c[k]) for k in FIELDS[predicate])
            binding = dict(scope)
            dependencies = (
                ("product",) if predicate == "available_quantity" and "product" in desired else ()
            )
            refs = [observations.get(ref) for ref in c["evidence_refs"]]
            sources = tuple(
                Source(
                    o["tool"],
                    o["observation_id"],
                    o["observed_at"],
                    o["source_revision"],
                    json.dumps(o["requested"], sort_keys=True),
                )
                for o in refs
                if o is not None
            )
            parameters = tuple(params.get(goal, ()))
            key = (branch, goal)
            history_key = (branch, goal, predicate, scope, parameters)
            existing = previous.get(goal)
            registered = self.history.get(history_key)
            fact = Fact(
                branch,
                goal,
                predicate,
                scope,
                parameters,
                c["value"],
                c["status"],
                sources,
                dependencies,
            )
            valid = (
                all(o is not None and o["observation_id"] not in stale for o in refs)
                and tuple(o.tool for o in sources) == REQUIRED[predicate]
                and binding.get("principal_ref", principal) == principal
                and (predicate != "merchandise_total_vnd" or c["evidence_refs"][-1] in final_quotes)
                and all(
                    self.active.get((branch, d)) is not None
                    and self.active[(branch, d)].status == "known"
                    and dict(self.active[(branch, d)].binding).get("product_id")
                    == binding.get("product_id")
                    for d in dependencies
                )
            )
            same_proof = registered == fact and not affected.intersection(dependencies)
            if valid and (not same_proof or c["status"] == "unknown"):
                valid = self.matches(c, refs, parameters)
            if not valid:
                c.update(status="unknown", value=None, reason="unsupported_claim", evidence_refs=[])
                fact = Fact(
                    branch, goal, predicate, scope, parameters, None, "unknown", (), dependencies
                )
            if not valid:
                decision, reason = "unconfirmed", "missing_stale_or_mismatched_support"
            elif existing == fact and not affected.intersection(dependencies):
                decision, reason = "keep", "same_binding_and_support"
            elif registered == fact and not affected.intersection(dependencies):
                decision, reason = "reactivate", "retained_binding_and_support"
            else:
                decision, reason = "compute", "changed_binding_or_support"
            if existing != fact or affected.intersection(dependencies):
                affected.add(goal)
            self.active[key] = fact
            if valid:
                self.history[history_key] = fact
            self.trace.append(
                {
                    "branch": branch,
                    "goal": goal,
                    "predicate": predicate,
                    "binding": scope,
                    "parameters": parameters,
                    "refs": c["evidence_refs"],
                    "decision": decision,
                    "reason": reason,
                    "depends": dependencies,
                    "status": c["status"],
                    "value": c["value"],
                }
            )
            result.append(c)
        self.branch_status[branch] = (
            "known" if all(c["status"] == "known" for c in result) else "unconfirmed"
        )
        return result

    def project_budget(self, branch, limit):
        total = self.active[branch, "total"]
        current = Fact(
            branch,
            "budget",
            "within_budget",
            total.binding,
            (limit,),
            total.value <= limit if total.status == "known" else None,
            total.status,
            total.sources,
            ("total",),
        )
        key = branch, "budget"
        decision = "keep" if self.active.get(key) == current else "compute"
        self.active[key] = current
        self.trace.append(
            {
                "branch": branch,
                "goal": "budget",
                "predicate": "within_budget",
                "binding": total.binding,
                "parameters": (limit,),
                "refs": [s.observation_id for s in total.sources],
                "decision": decision,
                "reason": "signed_budget_comparison",
                "depends": ("total",),
                "status": current.status,
                "value": current.value,
            }
        )

    @staticmethod
    def matches(c, refs, parameters):
        p, value = c["predicate"], c["value"]
        last = refs[-1]
        data, request = last["data"], last["requested"]
        if any(o["status"] != "ok" for o in refs[:-1]):
            return False
        if c["status"] == "known" and last["status"] != "ok":
            return False
        if p in {"product_name", "available_quantity"}:
            q = refs[0]
            if q["requested"].get("query") != parameters[0] or not any(
                hit["product_id"] == c["product_id"] for hit in q["data"].get("candidates", ())
            ):
                return False
            detail = refs[1]["data"]
            if detail.get("product_id") != c["product_id"]:
                return False
            if p == "product_name":
                return value is not None and detail.get("name") == value
            scoped = all(request.get(k) == c[k] for k in ("product_id", "variant_id", "store_id"))
            member = any(
                v["variant_id"] == c["variant_id"] and v["active"] for v in detail["variants"]
            )
            supported = (
                data.get("store_id") == c["store_id"] and data.get("available") == value
                if value is not None
                else last["status"] == "unknown" and last["reason"] == c.get("reason")
            )
            return scoped and member and supported
        if p == "merchandise_total_vnd":
            return (
                value is not None
                and data.get("amount") == value
                and data.get("store_id") == c["store_id"]
                and request.get("selection_ref") == c["selection_ref"]
                and bool(last["source_revision"])
            )
        if p == "coupon_accepted":
            return (
                value is not None
                and data.get("valid") is value
                and request.get("selection_ref") == c["selection_ref"]
                and request.get("selection", {}).get("coupon") == c["coupon_code"]
            )
        if data.get("order_id") != c["order_id"] or request.get("order_id") != c["order_id"]:
            return False
        if p == "order_status":
            return value is not None and data.get("status") == value
        return value is not None and any(
            r["order_item_id"] == c["order_item_id"] and r["eligible"] is value
            for r in data["items"]
        )
