"use strict";
// Prediction process reads only inputs; use --score in a separate process afterwards.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  base = "http://127.0.0.1:3118";
const output = path.resolve(
  process.argv.find((x) => x.startsWith("--out="))?.slice(6) ??
    path.join(
      root,
      "docs/3-planning/customer-agent/evidence/harden-agent-demo/run-1",
    ),
);
if (process.argv.includes("--score")) score();
else
  predict().catch(() => {
    console.error("CHECK_FAILED");
    process.exitCode = 1;
  });
async function predict() {
  fs.mkdirSync(output, { recursive: true });
  const predictions = path.join(output, "predictions.jsonl");
  assert(!fs.existsSync(predictions));
  const warmStarted = Date.now();
  const page = await fetch(base + "/faq", {
    signal: AbortSignal.timeout(60000),
  });
  assert(page.ok);
  await page.arrayBuffer();
  const route = await fetch(base + "/api/agent/public/chat", {
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(route.status, 405);
  await route.arrayBuffer();
  const inputs = fs.readFileSync(
    path.join(__dirname, "agent-demo-inputs.json"),
  );
  fs.writeFileSync(
    path.join(output, "manifest.json"),
    JSON.stringify(
      {
        synthetic: true,
        model: "amazon.nova-lite-v1:0",
        region: "us-east-2",
        started: new Date().toISOString(),
        inputSha256: createHash("sha256").update(inputs).digest("hex"),
        labelsRead: false,
        warmup: {
          method: "GET",
          paths: ["/faq", "/api/agent/public/chat"],
          elapsedMs: Date.now() - warmStarted,
          modelCalls: 0,
        },
      },
      null,
      2,
    ),
    { flag: "wx" },
  );
  for (const scenario of JSON.parse(inputs)) {
    let cookie = "",
      last;
    for (let step = 0; step < scenario.turns.length; step++) {
      const turn = scenario.turns[step],
        before = Date.now();
      let row = { id: scenario.id, step: step + 1, input: turn };
      try {
        const choice = turn.choice
          ? last?.choices?.find((c) => c.label === turn.choice)
          : undefined;
        if (turn.choice && !choice) throw Error("CHOICE_MISSING");
        const body = {
          requestId: randomUUID(),
          ...(last ? { threadId: last.threadId, version: last.version } : {}),
          ...(choice ? { choiceId: choice.id } : { message: turn.message }),
        };
        async function post() {
          const res = await fetch(base + "/api/agent/public/chat", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: base,
              ...(cookie ? { cookie } : {}),
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(15000),
          });
          const set = res.headers.getSetCookie();
          if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
          return { status: res.status, data: await res.json() };
        }
        let res = await post();
        if (res.status === 428 && res.data.code === "SESSION_REQUIRED")
          res = await post();
        row = {
          ...row,
          status: res.status,
          result: res.data,
          elapsedMs: Date.now() - before,
        };
        if (res.status === 200) last = res.data;
      } catch (e) {
        row = {
          ...row,
          error:
            e.message === "CHOICE_MISSING"
              ? "CHOICE_MISSING"
              : "REQUEST_FAILED",
          elapsedMs: Date.now() - before,
        };
      }
      fs.appendFileSync(predictions, JSON.stringify(row) + "\n", {
        flush: true,
      });
      console.log(
        JSON.stringify({
          id: row.id,
          step: row.step,
          kind: row.result?.kind,
          error: row.error,
          ms: row.elapsedMs,
        }),
      );
      // Real policies can use two calls; keep under the shared 30/min ceiling.
      await new Promise((r) => setTimeout(r, 4500));
    }
  }
  const bytes = fs.readFileSync(predictions);
  fs.writeFileSync(
    path.join(output, "sealed.sha256"),
    createHash("sha256").update(bytes).digest("hex"),
    { flag: "wx" },
  );
}
function score() {
  const bytes = fs.readFileSync(path.join(output, "predictions.jsonl"));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    fs.readFileSync(path.join(output, "sealed.sha256"), "utf8"),
  );
  const expected = JSON.parse(
    fs.readFileSync(path.join(__dirname, "agent-demo-expected.json"), "utf8"),
  );
  const predictions = bytes.toString().trim().split("\n").map(JSON.parse);
  const rows = [];
  for (const [id, turns] of Object.entries(expected))
    for (let i = 0; i < turns.length; i++) {
      const got = predictions.find((p) => p.id === id && p.step === i + 1),
        e = turns[i],
        r = got?.result;
      const failures = [];
      if (got?.status !== 200) failures.push("HTTP");
      for (const [key, value] of Object.entries(e)) {
        const actual = ["cards", "rows"].includes(key)
          ? r?.[key]?.length
          : key === "contains"
            ? r?.text?.includes(value)
            : r?.[key];
        if (actual !== (key === "contains" ? true : value)) failures.push(key);
      }
      if (
        r?.kind === "policy" &&
        !r.abstain &&
        (!r.citations?.length || !r.claims?.length)
      )
        failures.push("citations");
      rows.push({
        id,
        step: i + 1,
        pass: !failures.length,
        failures,
        elapsedMs: got?.elapsedMs,
      });
    }
  const report = {
    synthetic: true,
    independentBenchmark: false,
    total: rows.length,
    passed: rows.filter((r) => r.pass).length,
    failed: rows.filter((r) => !r.pass),
    rows,
  };
  fs.writeFileSync(
    path.join(output, "report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify({
      total: report.total,
      passed: report.passed,
      failed: report.failed,
    }),
  );
  if (report.failed.length) process.exitCode = 1;
}
