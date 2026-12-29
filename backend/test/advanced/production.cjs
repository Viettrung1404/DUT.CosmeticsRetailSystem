// Only run from backend. The database lives in memory, with no network provider.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
require("ts-node/register/transpile-only");
require("tsconfig-paths/register");
const {
  PostgresAccounts,
} = require("../../src/modules/customer-agent/bedrock-accounts");
const { Ledger } = require("../../src/modules/customer-agent/bedrock-budget");
const {
  productionPort,
  target,
} = require("../../src/modules/customer-agent/production");
const {
  LiveAgentRuntime,
} = require("../../src/modules/customer-agent/live-runtime");

const sql = (parts) => parts.reduce((s, p, i) => s + "$" + i + p);
const prisma = (connection) => ({
  $queryRaw: async (strings, ...params) =>
    (await connection.query(sql(strings), params)).rows,
  $executeRaw: async (strings, ...params) =>
    (await connection.query(sql(strings), params)).affectedRows,
  $transaction: async (fn) => connection.transaction((tx) => fn(prisma(tx))),
});

async function run() {
  const db = new PGlite();
  try {
    await db.exec(
      fs.readFileSync(
        "prisma/migrations/20261229120000_bedrock_budget/migration.sql",
        "utf8",
      ),
    );
    const store = prisma(db);
    const env = {
      AGENT_PUBLIC_ENABLED: "1",
      AGENT_PUBLIC_KEY: "a".repeat(64),
      AGENT_PUBLIC_ORIGIN: "https://shop.example",
      PUBLIC_WEB_URL: "https://shop.example",
      AGENT_RAG_MODE: "serve",
      AGENT_ADVISOR: "1",
      AGENT_BEDROCK_POOL: "test",
      AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/synthetic",
      AWS_WEB_IDENTITY_TOKEN_FILE: "/nonexistent",
    };
    const get = (k) => env[k];
    await assert.rejects(productionPort(store, get, () => {}));
    assert.equal(
      (await db.query("select * from bedrock_budget")).rows.length,
      0,
    );
    const day = Math.floor(Date.now() / 86400000);
    const until = (day + 1) * 86400000;
    const approval = {
      ...target,
      expires: until,
      iam: true,
      privacy: true,
      pricing: true,
      quota: true,
      any: true,
      converse: true,
      tools: true,
      account: true,
    };
    const plan = {
      key: JSON.stringify(target),
      input: 16384,
      output: 1024,
      perMillionIn: 60000000,
      perMillionOut: 240000000,
      groupLimit: 30,
      guestLimit: 6,
    };
    const book = {
      day,
      until,
      plan,
      limit: 5000000,
      spent: 0,
      held: 0,
      blocked: false,
      receipts: [],
    };
    await db.query(
      "insert into bedrock_budget(pool,approval,book) values ('test',$1,$2)",
      [JSON.stringify(approval), JSON.stringify(book)],
    );
    const sdk = await productionPort(store, get, () => {});
    const scope = {
      current: async () => false,
      deadline: Date.now() + 6000,
      id: "turn",
      guest: "sample",
    };
    await assert.rejects(sdk.send(scope, "route", { messages: [] }));
    const read = async () =>
      (await db.query("select book from bedrock_budget")).rows[0].book;
    assert.equal((await read()).receipts.length, 0);
    process.env.NODE_ENV = "production";
    const redis = {
      configured: true,
      command: async ([cmd]) => {
        assert.equal(cmd, "PING");
        return "PONG";
      },
    };
    const runtime = new LiveAgentRuntime({ get }, store, redis, {}, {}, {});
    await runtime.onModuleInit();
    assert.equal(runtime.ready, true);
    assert.equal(runtime.child, undefined);
    await runtime.onApplicationShutdown();
    const ledger = new Ledger(
      new PostgresAccounts(store, "test", approval),
      plan,
    );
    const deadline = Date.now() + 15000;
    const id = await ledger.reserve("turn", "sample", "route", 512, deadline);
    assert.equal(await ledger.start(id, deadline), true);
    await ledger.confirm(id, deadline);
    await ledger.settle(id, {
      inputTokens: 100,
      outputTokens: 10,
      totalTokens: 110,
    });
    assert.equal((await read()).spent, 8400);
    await assert.rejects(
      ledger.reserve("turn", "sample", "route", 512, deadline),
    );
    const second = await ledger.reserve(
      "another",
      "sample",
      "route",
      512,
      deadline,
    );
    await ledger.start(second, deadline);
    await ledger.uncertain(second);
    assert.ok((await read()).held > 0);
    await db.exec(
      "update bedrock_budget set approval=jsonb_set(approval,'{iam}','false')",
    );
    await assert.rejects(
      ledger.reserve("blocked", "sample", "route", 512, deadline),
    );
    await assert.rejects(productionPort(store, get, () => {}));
    assert.equal((await read()).receipts.length, 2);
    console.log(
      "PASS production composition, PGlite ledger, replay, uncertainty, revocation. No AWS calls.",
    );
  } finally {
    await db.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
