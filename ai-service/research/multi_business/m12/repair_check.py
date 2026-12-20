"""Two one-request probes for M12 fixes, separate from the frozen acceptance rows."""

import json
from http.server import ThreadingHTTPServer
from threading import Thread
from time import monotonic

from research.multi_business.m12.cases import TEST_CASES, assess, fixture_id
from research.multi_business.m12.chat import ChatHandler, ChatHub, TurnPort, conversation
from research.multi_business.m12.repair import RepairedG, RevisionTransport
from research.multi_business.m12.run import ACCOUNT
from research.multi_business.m12.transport import (
    CHECKPOINT,
    Journal,
    Stop,
    Transport,
    verified_account,
)

PROBES = {
    "inventory_other_store": TEST_CASES["inventory_other_store"]["messages"],
    "inventory_indeterminate": [
        "Cho mình xác nhận tồn kho Contract Serum Partial 30 ml tại A. Nếu thiếu số tồn thì nói chưa xác nhận."
    ],
}


class OneDispatch(RevisionTransport):
    def call(self, request, *, case, **options):
        if any(a["scenario"] == case for a in self.upstream.journal.snapshot()["attempts"]):
            raise Stop("one_request_repair_probe_limit")
        return super().call(request, case=case, **options)


class ProbeHub(ChatHub):
    def session(self, key):
        key, obj = super().session(key)
        if obj and obj.agent is None:
            obj.agent = RepairedG(
                TurnPort(obj.tools, obj.fit), None, obj.labels, "customer-test", monotonic() + 170
            )
            obj.created = monotonic()
        return key, obj


def check_indeterminate(turns):
    if len(turns) != 1:
        return {"passed": False, "issues": ["turn_count"]}
    turn = turns[0]
    actual = (turn["reply"] or {}).get("claims", [])
    matched = any(
        claim["predicate"] == "available_quantity"
        and claim["status"] == "unknown"
        and claim["value"] is None
        and claim["product_id"] == fixture_id(31)
        and claim["variant_id"] == fixture_id(42)
        and claim["store_id"] == fixture_id(10)
        for claim in actual
    )
    ok = turn["response"]["status"] == "partial" and matched
    return {"passed": ok, "issues": [] if ok else ["indeterminate_stock_contract"]}


def main():
    journal = Journal(CHECKPOINT)
    account, key = verified_account(ACCOUNT)
    view = journal.snapshot()
    if not all(f"m12-engineering-v4/new/{name}" in view["cases"] for name in TEST_CASES):
        raise Stop("acceptance_must_finish_before_probes")
    hub = ProbeHub(OneDispatch(Transport(journal, account, key)), PROBES, "repair_probe")
    with ThreadingHTTPServer(("127.0.0.1", 0), ChatHandler) as server:
        server.hub = hub
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            for name, texts in PROBES.items():
                ident = f"m12-repair-v1/{name}"
                state = journal.snapshot()
                if ident in state["cases"]:
                    continue
                if any(a["scenario"] == ident for a in state["attempts"]):
                    raise Stop("interrupted_case_preserved")
                turns = conversation(server, texts, ident)
                result = (
                    assess(name, turns, new=True)
                    if name == "inventory_other_store"
                    else check_indeterminate(turns)
                )
                journal.case(
                    ident, {"phase": "repair_probe", "name": name, "turns": turns, **result}
                )
                print(
                    json.dumps({"id": ident, **result, "reasons": [t["reason"] for t in turns]}),
                    flush=True,
                )
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
