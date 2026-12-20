"""M13 admission, including previous work in the account's quota window."""

from datetime import datetime
from pathlib import Path

from research.multi_business.m11.provider import account_settings
from research.multi_business.m12.run import ACCOUNT
from research.multi_business.m12.transport import (
    CHECKPOINT as M12_CHECKPOINT,
)
from research.multi_business.m12.transport import (
    ROOT,
    Journal,
    liability,
    m11_observed,
)

CHECKPOINT = ROOT / "ai-service/.runs/m13-development.sqlite"
CAP = 80


def prior_window(marked):
    # Read the settled archive in read-only mode, independent of the M13 journal.
    import sqlite3
    from contextlib import closing

    with closing(sqlite3.connect(f"{M12_CHECKPOINT.as_uri()}?mode=ro", uri=True)) as db:
        m12 = [r for r in Journal.read_attempts(db) if r["started"] >= marked]
    m11 = [
        r
        for r in m11_observed()
        if r["started_unix_s"] >= marked and r.get("dispatched") is not False
    ]
    return m11 + m12


def admit(path: Path = ACCOUNT):
    import json

    account, key = account_settings(path, ROOT / "ai-service/.env")
    evidence = json.loads(path.read_text("utf-8-sig"))
    marked = datetime.fromisoformat(evidence["observed_utc"]).timestamp()
    prior = prior_window(marked)
    units = sum(liability(r) for r in prior)
    requests = evidence["rpd_remaining"] - len(prior)
    account["requests"] = max(0, min(CAP, requests))
    account["daily_units"] = max(0, account["daily_units"] - units)
    receipt = {
        "source": "user Free/billing confirmation, console model limits, local ledgers",
        "prior_requests": len(prior),
        "prior_token_liability": units,
        "admitted_request_cap": account["requests"],
        "admitted_daily_token_liability": account["daily_units"],
        "rpm": account["rpm"],
        "tpm": account["tpm"],
        "valid_until": account["expires"],
    }
    return account, key, receipt
