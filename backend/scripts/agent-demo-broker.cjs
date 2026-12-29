"use strict";
// Only an IPC child of agent-demo.cjs. Temporary CLI credentials stay in this process.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, execFile } = require("node:child_process");
const { Agent } = require("node:https");
const { connect } = require("node:tls");
const { once } = require("node:events");
const { createHash } = require("node:crypto");
const backend = path.resolve(__dirname, "..");
const target = {
  model: "amazon.nova-lite-v1:0",
  region: "us-east-2",
  project: "default",
  profile: "",
  destinations: ["us-east-2"],
};
function check(ok) {
  if (!ok) throw Error("DEMO_DENIED");
}
async function main() {
  check(
    process.send &&
      process.env.AGENT_DEMO_LIVE === "1" &&
      process.env.NODE_ENV === "staging",
  );
  const home = process.env.AGENT_DEMO_CLI;
  check(/^\/tmp\/glowup-agent-demo\.[A-Za-z0-9]{8}$/.test(home));
  const journal = process.env.AGENT_DEMO_BUDGET;
  check(path.isAbsolute(journal));
  const cli = (args) => {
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
        "AWS_EC2_METADATA_DISABLED=true",
        "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS=true",
        home + "/aws/dist/aws",
        "--profile",
        "glowup-demo",
        "--region",
        target.region,
        "--no-cli-pager",
        "--output",
        "json",
        ...args,
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: 20000 },
    );
    try {
      return JSON.parse(data.toString());
    } finally {
      data.fill(0);
    }
  };
  let session = cli(["configure", "export-credentials", "--format", "process"]);
  check(
    session.SessionToken &&
      Date.parse(session.Expiration) > Date.now() + 120000,
  );
  const identity = cli(["sts", "get-caller-identity"]);
  const availability = cli([
    "bedrock",
    "get-foundation-model-availability",
    "--model-id",
    target.model,
  ]);
  check(
    availability.authorizationStatus === "AUTHORIZED" &&
      availability.regionAvailability === "AVAILABLE" &&
      availability.entitlementAvailability === "AVAILABLE" &&
      availability.agreementAvailability.status === "AVAILABLE",
  );
  const logging = cli([
    "bedrock",
    "get-model-invocation-logging-configuration",
    "--query",
    "{enabled:loggingConfig.textDataDeliveryEnabled}",
  ]);
  check(logging.enabled === null || logging.enabled === false);
  // Verify the current Ohio public on-demand rate before admitting paid requests.
  const pricingUrl =
    "https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/us-east-2/index.json";
  const prices = await fetch(pricingUrl, {
    signal: AbortSignal.timeout(15000),
  }).then((r) => {
    check(r.ok);
    return r.json();
  });
  function rate(kind) {
    const p = Object.values(prices.products).find(
      (p) =>
        p.attributes.model === "Nova Lite" &&
        p.attributes.feature === "On-demand Inference" &&
        p.attributes.inferenceType === kind &&
        p.attributes.regionCode === "us-east-2",
    );
    check(p);
    const term = Object.values(prices.terms.OnDemand[p.sku])[0];
    const d = Object.values(term.priceDimensions)[0];
    check(d.unit === "1K tokens");
    return Math.round(Number(d.pricePerUnit.USD) * 1000 * 1e9);
  }
  const perMillionIn = rate("Input tokens"),
    perMillionOut = rate("Output tokens");
  require("ts-node/register/transpile-only");
  require("tsconfig-paths").register({
    baseUrl: backend,
    paths: require("../tsconfig.json").compilerOptions.paths,
    addMatchAll: false,
  });
  const { Ledger } = require("../src/modules/customer-agent/bedrock-budget.ts");
  const {
    ConversePort,
  } = require("../src/modules/customer-agent/bedrock-transport.ts");
  const { BedrockRuntimeClient } = require("@aws-sdk/client-bedrock-runtime");
  const { NodeHttpHandler } = require("@smithy/node-http-handler");
  const plan = {
    key: JSON.stringify(target),
    input: 16384,
    output: 1024,
    perMillionIn,
    perMillionOut,
    groupLimit: 30,
    guestLimit: 6,
  };
  const tier = process.env.AGENT_MAX_CALLS;
  const ceiling = require("./agent-demo-ceiling.cjs").readCeiling(
    journal, tier === "storefront" ? tier : Number(tier ?? 200)
  );
  const reviewedMaxCalls = ceiling.maxCalls;
  const { allowance, callAllowance } = ceiling;
  let book;
  if (fs.existsSync(journal)) {
    book = JSON.parse(fs.readFileSync(journal, "utf8"));
    check(
      JSON.stringify(book.plan) === JSON.stringify(plan) &&
        book.limit === allowance &&
        book.until > Date.now() &&
        !book.blocked &&
        book.held === 0 &&
        book.receipts.length < callAllowance,
    );
  } else {
    book = {
      plan,
      day: Math.floor(Date.now() / 86400000),
      until: Math.min(Date.now() + 3 * 3600000, ceiling.resumeUntil ?? Infinity),
      limit: allowance,
      spent: 0,
      held: 0,
      blocked: false,
      receipts: [],
    };
    fs.writeFileSync(journal, JSON.stringify(book), {
      flag: "wx",
      flush: true,
    });
  }
  let expected = fs.readFileSync(journal, "utf8"),
    active = true;
  const lock = journal + ".lock";
  const lockFd = fs.openSync(lock, "wx");
  fs.closeSync(lockFd);
  const ledger = new Ledger(
    {
      async change(fn) {
        check(active && fs.readFileSync(journal, "utf8") === expected);
        ceiling.verify();
        const next = structuredClone(book);
        const value = fn(next, Date.now());
        check(
          next.receipts.length <= callAllowance &&
            next.spent + next.held <= allowance,
        );
        const data = JSON.stringify(next);
        fs.writeFileSync(journal + ".next", data, { flush: true });
        // Windows readers can transiently hold the destination. Retry only the
        // atomic rename, never the model invocation or a failed integrity check.
        for (let retry = 0; ; retry++) {
          try {
            fs.renameSync(journal + ".next", journal);
            break;
          } catch (error) {
            if (!["EPERM", "EBUSY", "EACCES"].includes(error.code) || retry >= 4)
              throw error;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
            check(active && fs.readFileSync(journal, "utf8") === expected);
            ceiling.verify();
          }
        }
        expected = data;
        book = next;
        return value;
      },
    },
    plan,
  );
  const auth = new BedrockRuntimeClient({
    region: target.region,
    maxAttempts: 1,
    credentials: async () => ({
      accessKeyId: session.AccessKeyId,
      secretAccessKey: session.SecretAccessKey,
      sessionToken: session.SessionToken,
      expiration: new Date(session.Expiration),
    }),
  });
  const signer = await auth.config.signer();
  const refreshCli = (args) =>
    new Promise((resolve, reject) => {
      execFile(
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
          "AWS_EC2_METADATA_DISABLED=true",
          home + "/aws/dist/aws",
          "--profile",
          "glowup-demo",
          "--region",
          target.region,
          "--no-cli-pager",
          "--output",
          "json",
          ...args,
        ],
        { windowsHide: true, encoding: "buffer", timeout: 20000 },
        (error, stdout) => {
          try {
            if (error) return reject(Error("CREDENTIAL_REFRESH_FAILED"));
            resolve(JSON.parse(stdout.toString()));
          } catch {
            reject(Error("CREDENTIAL_REFRESH_FAILED"));
          } finally {
            if (Buffer.isBuffer(stdout)) stdout.fill(0);
          }
        },
      );
    });
  let refreshing = false;
  const credentialTimer = setInterval(() => {
    if (Date.now() >= book.until) {
      active = false;
      clearInterval(credentialTimer);
      return;
    }
    if (refreshing || Date.parse(session.Expiration) > Date.now() + 300000)
      return;
    refreshing = true;
    require("./agent-demo-credentials.cjs")
      .refreshDemoCredentials(refreshCli, identity.Arn)
      .then((fresh) => {
        session = fresh;
      })
      .catch(() => {
        active = false;
        process.send?.({ type: "error", code: "CREDENTIAL_REFRESH_FAILED" });
      })
      .finally(() => {
        refreshing = false;
      });
  }, 30000);
  credentialTimer.unref();
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  // Warm TLS before accepting turns; no HTTP or model request is sent here.
  const warm = connect({
    host: "bedrock-runtime.us-east-2.amazonaws.com",
    port: 443,
    servername: "bedrock-runtime.us-east-2.amazonaws.com",
    rejectUnauthorized: true,
  });
  await once(warm, "secureConnect", { signal: AbortSignal.timeout(10000) });
  check(warm.authorized);
  let warmed = false;
  agent.createConnection = (options, callback) => {
    if (!warmed && !warm.destroyed) {
      warmed = true;
      return warm;
    }
    return connect(options, callback);
  };
  const handler = new NodeHttpHandler({
    httpsAgent: agent,
    connectionTimeout: 5000,
    requestTimeout: reviewedMaxCalls >= 1000 ? 5200 : 3000,
  });
  const events = journal + ".events.jsonl";
  const eventBuffer = [];
  const port = new ConversePort({
    storefront: reviewedMaxCalls >= 1000,
    compactQuotes: true,
    deterministic: true,
    access: () => ({
      mode: "live",
      smoke: true,
      target,
      approval: {
        ...target,
        expires: book.until,
        iam: true,
        privacy: true,
        pricing: true,
        quota: true,
        any: true,
        converse: true,
        tools: true,
        account: true,
      },
    }),
    ledger,
    staging: () => ({
      signer: {
        async sign(request, options) {
          check(
            active &&
              Date.parse(session.Expiration) > Date.now() + 5000 &&
              request.hostname === "bedrock-runtime.us-east-2.amazonaws.com" &&
              request.path === "/model/amazon.nova-lite-v1%3A0/converse" &&
              request.method === "POST" &&
              request.protocol === "https:" &&
              !Object.keys(request.query ?? {}).length,
          );
          return signer.sign(request, {
            ...options,
            signingRegion: target.region,
            signingService: "bedrock",
          });
        },
      },
      requestHandler: {
        metadata: handler.metadata,
        handle: handler.handle.bind(handler),
      },
    }),
    observe: (stage, event, value) =>
      eventBuffer.push({ at: Date.now(), stage, event, value }),
  });
  process.send({
    type: "ready",
    model: target.model,
    region: target.region,
    limitUsd: 5,
    maxCalls: reviewedMaxCalls,
    expiresAt: new Date(book.until).toISOString(),
    inputRate: perMillionIn / 1e9,
    outputRate: perMillionOut / 1e9,
    principalHash: createHash("sha256").update(identity.Arn).digest("hex"),
  });
  let queue = Promise.resolve();
  process.on("message", (m) => {
    if (m.type !== "model") return;
    queue = queue
      .then(async () => {
        const trace=()=>({transfers:eventBuffer.filter(e=>e.event==='transfer').length,inputTokens:eventBuffer.find(e=>e.event==='inputTokens')?.value,outputTokens:eventBuffer.find(e=>e.event==='outputTokens')?.value});
        try {
          check(
            active &&
              ["route", "explain"].includes(m.stage) &&
              m.scope.deadline > Date.now() &&
              m.scope.deadline < Date.now() + Number(process.env.AGENT_BROKER_TURN_MAX_MS ?? 5000),
          );
          const value = await port.send(
            {
              ...m.scope,
              current: async () => active && Date.now() < m.scope.deadline,
            },
            m.stage,
            m.body,
          );
          process.send?.({ type: "model-result", id: m.id, value, trace:trace() });
        } catch {
          process.send?.({ type: "model-result", id: m.id, error: true, trace:trace() });
        }
        if (eventBuffer.length)
          fs.appendFileSync(
            events,
            eventBuffer
              .splice(0)
              .map((e) => JSON.stringify(e))
              .join("\n") + "\n",
          );
        process.send?.({
          type: "usage",
          calls: book.receipts.filter((r) =>
            ["sending", "unknown", "paid"].includes(r.state),
          ).length,
          spentNanoUsd: book.spent,
          heldNanoUsd: book.held,
          blocked: book.blocked,
        });
      })
      .catch(() => {
        active = false;
      });
  });
  process.once("disconnect", async () => {
    clearInterval(credentialTimer);
    await queue;
    active = false;
    handler.destroy();
    auth.destroy();
    agent.destroy();
    fs.unlinkSync(lock);
    process.exit();
  });
}
main().catch(() => {
  process.send?.({ type: "error", code: "BEDROCK_PREFLIGHT_FAILED" });
  process.exit(1);
});
module.exports = { target };
