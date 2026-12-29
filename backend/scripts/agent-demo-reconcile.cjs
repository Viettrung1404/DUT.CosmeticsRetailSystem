"use strict";
// Reconcile one uncertain local-demo reservation using a unique CloudTrail event.
const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process"),
  { createHash } = require("node:crypto"),
  assert = require("node:assert/strict");
async function main() {
  const root = path.resolve(__dirname, "../.."),
    state = path.join(root, ".tmp/agent-demo"),
    journal = path.join(state, "budget.json");
  assert(!fs.existsSync(journal + ".lock"), "Stop demo before reconciliation");
  const raw = fs.readFileSync(journal, "utf8"),
    book = JSON.parse(raw),
    unknown = book.receipts.filter((r) => r.state === "unknown");
  if (
    process.argv.includes("--reserve-maximum") ||
    process.argv.includes("--close-reviewed")
  ) {
    assert(
      unknown.length > 0 ||
        (process.argv.includes("--close-reviewed") && book.held === 0),
    );
    const digest = createHash("sha256").update(raw).digest("hex"),
      file = "frozen-" + digest + ".json";
    const ceilingPath = path.join(state, "ceiling.json"),
      ceiling = fs.existsSync(ceilingPath)
        ? JSON.parse(fs.readFileSync(ceilingPath, "utf8"))
        : { limitNanoUsd: 5e9, maxCalls: 200, frozen: [] };
    assert.equal(ceiling.limitNanoUsd, 5e9);
    assert(!ceiling.frozen.some((r) => r.sha256 === digest));
    fs.writeFileSync(path.join(state, file), raw, { flag: "wx", flush: true });
    ceiling.frozen.push({
      file,
      sha256: digest,
      spentNanoUsd: book.spent,
      heldNanoUsd: book.held,
      calls: book.receipts.filter((r) => r.state !== "cancelled").length,
      reason: "Usage not confirmed. Maximum remains reserved.",
      ...(unknown.length ? { resumeUntil: book.until } : {}),
    });
    fs.writeFileSync(ceilingPath, JSON.stringify(ceiling, null, 2), {
      flush: true,
    });
    fs.renameSync(journal, journal + ".closed-" + digest);
    console.log(
      JSON.stringify({
        groupFrozen: true,
        measuredNanoUsd: ceiling.frozen.reduce((v, r) => v + r.spentNanoUsd, 0),
        reservedNanoUsd: ceiling.frozen.reduce((v, r) => v + r.heldNanoUsd, 0),
        limitNanoUsd: 5e9,
      }),
    );
    return;
  }
  assert.equal(unknown.length, 1);
  const receipt = unknown[0];
  const home = execFileSync(
    "wsl.exe",
    ["-d", "Ubuntu", "--exec", "cat", "/tmp/glowup-agent-demo-current"],
    { encoding: "utf8", windowsHide: true },
  ).trim();
  assert(/^\/tmp\/glowup-agent-demo\.[A-Za-z0-9]{8}$/.test(home));
  const start = new Date(receipt.at - 5000).toISOString(),
    end = new Date(receipt.at + 15000).toISOString();
  const data = execFileSync(
    "wsl.exe",
    [
      "-d",
      "Ubuntu",
      "--exec",
      "env",
      "-i",
      "HOME=" + home,
      "PATH=/usr/bin:/bin",
      "AWS_MAX_ATTEMPTS=1",
      home + "/aws/dist/aws",
      "--profile",
      "glowup-demo",
      "--region",
      "us-east-2",
      "--no-cli-pager",
      "cloudtrail",
      "lookup-events",
      "--lookup-attributes",
      "AttributeKey=EventName,AttributeValue=Converse",
      "--start-time",
      start,
      "--end-time",
      end,
      "--output",
      "json",
    ],
    { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: 20000 },
  );
  const principal = JSON.parse(
    fs.readFileSync(path.join(state, "preflight.json"), "utf8"),
  ).principalHash;
  const events = JSON.parse(data)
    .Events.map((r) => JSON.parse(r.CloudTrailEvent))
    .filter(
      (e) =>
        e.eventName === "Converse" &&
        e.awsRegion === "us-east-2" &&
        !e.errorCode &&
        e.requestParameters?.modelId === "amazon.nova-lite-v1:0" &&
        e.requestParameters?.inferenceConfig?.maxTokens ===
          (receipt.stage === "route" ? 256 : 1024) &&
        createHash("sha256").update(e.userIdentity.arn).digest("hex") ===
          principal &&
        e.additionalEventData?.inputTokens &&
        e.additionalEventData?.outputTokens >= 0,
    );
  assert.equal(events.length, 1, "No unique authoritative usage yet");
  const event = events[0],
    usage = {
      inputTokens: event.additionalEventData.inputTokens,
      outputTokens: event.additionalEventData.outputTokens,
    };
  usage.totalTokens = usage.inputTokens + usage.outputTokens;
  process.chdir(path.join(root, "backend"));
  require("ts-node/register/transpile-only");
  require("tsconfig-paths").register({
    baseUrl: process.cwd(),
    paths: require("../tsconfig.json").compilerOptions.paths,
    addMatchAll: false,
  });
  const { Ledger } = require("../src/modules/customer-agent/bedrock-budget.ts");
  const ledger = new Ledger(
    {
      async change(fn) {
        const result = fn(book, Date.now());
        assert.equal(fs.readFileSync(journal, "utf8"), raw);
        fs.writeFileSync(journal + ".next", JSON.stringify(book), {
          flush: true,
        });
        fs.renameSync(journal + ".next", journal);
        return result;
      },
    },
    book.plan,
  );
  await ledger.settle(receipt.id, usage);
  const report = {
    source: "CloudTrail",
    eventId: event.eventID,
    utc: event.eventTime,
    stage: receipt.stage,
    model: event.requestParameters.modelId,
    region: event.awsRegion,
    usage,
    spentNanoUsd: book.spent,
    heldNanoUsd: book.held,
    originalBookSha256: createHash("sha256").update(raw).digest("hex"),
  };
  fs.writeFileSync(
    path.join(state, "reconciliation-" + event.eventID + ".json"),
    JSON.stringify(report, null, 2),
    { flag: "wx" },
  );
  console.log(JSON.stringify(report));
}
main().catch(() => {
  console.error("RECONCILIATION_BLOCKED");
  process.exitCode = 1;
});
