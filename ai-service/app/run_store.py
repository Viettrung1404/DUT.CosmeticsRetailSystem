"""Durable clarification boundary and fail-closed request deduplication."""

import json
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from secrets import compare_digest, token_urlsafe
from uuid import uuid4

from app.execution_contract import identity


class RunConflict(Exception):
    """A request cannot be admitted under its current run binding."""


class RunStore:
    def __init__(self, path: Path):
        self.path = path
        with self.transaction() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS agent_runs (
                id TEXT PRIMARY KEY, owner TEXT NOT NULL, conversation TEXT NOT NULL,
                scope TEXT NOT NULL, plan TEXT NOT NULL, deadline INTEGER NOT NULL,
                phase TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
                questions TEXT, challenge TEXT, expires INTEGER,
                meters TEXT NOT NULL DEFAULT '{}'
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS agent_requests (
                conversation TEXT NOT NULL, request TEXT NOT NULL, run TEXT NOT NULL,
                PRIMARY KEY (conversation, request),
                FOREIGN KEY (run) REFERENCES agent_runs(id)
            )""")

    @contextmanager
    def transaction(self):
        with closing(sqlite3.connect(self.path, timeout=5)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN IMMEDIATE")
            with db:
                yield db

    def _record_request(self, db, conversation, request, run):
        existing = db.execute(
            "SELECT run FROM agent_requests WHERE conversation=? AND request=?",
            (conversation, request),
        ).fetchone()
        if existing:
            raise RunConflict("duplicate_requires_fresh_request")
        db.execute("INSERT INTO agent_requests VALUES (?, ?, ?)", (conversation, request, run))

    def start(self, binding, request, plan, deadline):
        owner, conversation, scope = binding
        run = uuid4().hex
        with self.transaction() as db:
            bound = db.execute(
                "SELECT owner FROM agent_runs WHERE conversation=? LIMIT 1", (conversation,)
            ).fetchone()
            if bound and bound["owner"] != owner:
                raise RunConflict("conversation_scope_denied")
            db.execute(
                """INSERT INTO agent_runs (id,owner,conversation,scope,plan,deadline,phase)
                   VALUES (?, ?, ?, ?, ?, ?, 'running')""",
                (run, owner, conversation, scope, plan, deadline),
            )
            self._record_request(db, conversation, request, run)
        return run

    def resume(self, binding, request, run, previous_plan, token, now, validate):
        owner, conversation, scope = binding
        with self.transaction() as db:
            row = db.execute("SELECT * FROM agent_runs WHERE id=?", (run,)).fetchone()
            if row is None or (row["owner"], row["conversation"]) != (owner, conversation):
                raise RunConflict("run_scope_denied")
            if row["scope"] != scope:
                raise RunConflict("run_context_changed")
            if row["phase"] != "waiting":
                raise RunConflict("run_not_waiting")
            if row["plan"] != previous_plan:
                raise RunConflict("run_context_changed")
            if now >= min(row["deadline"], row["expires"]):
                raise RunConflict("challenge_expired")
            if not compare_digest(row["challenge"], identity(token)):
                raise RunConflict("invalid_challenge")
            if row["revision"] >= 2:
                raise RunConflict("clarification_limit")
            updated, new_plan = validate(tuple(json.loads(row["questions"])))
            self._record_request(db, conversation, request, run)
            db.execute(
                """UPDATE agent_runs SET phase='running', plan=?, revision=revision+1,
                   challenge=NULL, questions=NULL, expires=NULL WHERE id=?""",
                (new_plan, run),
            )
            return updated, row["deadline"], row["revision"] + 1, json.loads(row["meters"])

    def meters(self, run, meters):
        with self.transaction() as db:
            cursor = db.execute(
                "UPDATE agent_runs SET meters=? WHERE id=? AND phase='running'",
                (json.dumps(meters, sort_keys=True), run),
            )
            if cursor.rowcount != 1:
                raise RunConflict("run_not_running")

    def pause(self, run, questions, expiry):
        token = token_urlsafe(24)
        with self.transaction() as db:
            cursor = db.execute(
                """UPDATE agent_runs SET phase='waiting', questions=?, expires=?, challenge=?
                   WHERE id=? AND phase='running'""",
                (json.dumps(questions), expiry, identity(token), run),
            )
            if cursor.rowcount != 1:
                raise RunConflict("run_not_running")
        return token

    def close(self, run):
        with self.transaction() as db:
            db.execute(
                "UPDATE agent_runs SET phase='terminal' WHERE id=? AND phase='running'", (run,)
            )
