"use strict";
// Run from the repository: node backend/scripts/agent-demo.cjs [--live --cli=/tmp/...]
const fs = require("node:fs");
const path = require("node:path");
const { spawn, fork } = require("node:child_process");
const { randomBytes, randomUUID } = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  state = path.join(root, ".tmp/agent-demo");
fs.mkdirSync(state, { recursive: true });
if (process.argv.includes("--stop")) {
  fs.writeFileSync(path.join(state, "stop"), "stop");
  console.log("Đã gửi lệnh dừng demo.");
} else
  main().catch(() => {
    console.error(
      "Demo không khởi động được. Xem .tmp/agent-demo/launcher.log.",
    );
    process.exitCode = 1;
  });
async function main() {
  const live = process.argv.includes("--live"),
    cli = process.argv.find((x) => x.startsWith("--cli="))?.slice(6);
  if (live && !/^\/tmp\/glowup-agent-demo\.[A-Za-z0-9]{8}$/.test(cli ?? ""))
    throw Error("CLI_REQUIRED");
  if (fs.existsSync(path.join(state, "run.json"))) {
    const old = JSON.parse(
      fs.readFileSync(path.join(state, "run.json"), "utf8"),
    );
    if (old.pid > 0)
      try {
        process.kill(old.pid, 0);
        throw Error("ALREADY_RUNNING");
      } catch (e) {
        if (e.message === "ALREADY_RUNNING") throw e;
      }
  }
  fs.rmSync(path.join(state, "stop"), { force: true });
  const lab = path.join(
    path.dirname(root),
    "glowup-demo-" + randomUUID().replaceAll("-", ""),
  );
  const work = path.join(lab, "backend"),
    front = path.join(lab, "frontend");
  const env = {};
  for (const k of [
    "Path",
    "PATH",
    "SystemRoot",
    "ComSpec",
    "TEMP",
    "TMP",
    "PATHEXT",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "SystemDrive",
    "WINDIR",
  ])
    if (process.env[k]) env[k] = process.env[k];
  Object.assign(env, {
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: "true",
    AWS_CONFIG_FILE: "NUL",
    AWS_SHARED_CREDENTIALS_FILE: "NUL",
    NEXT_TELEMETRY_DISABLED: "1",
  });
  const key = randomBytes(32).toString("hex");
  const children = [];
  let stopping = false,
    broker,
    server;
  const log = (message) =>
    fs.appendFileSync(
      path.join(state, "launcher.log"),
      new Date().toISOString() + " " + message + "\n",
    );
  function stop() {
    if (stopping) return;
    stopping = true;
    log("STOP");
    for (const c of children) {
      if (c.connected) c.disconnect();
      else if (c.pid)
        spawn("taskkill.exe", ["/PID", String(c.pid), "/T", "/F"], {
          windowsHide: true,
          stdio: "ignore",
        });
    }
    fs.writeFileSync(
      path.join(state, "run.json"),
      JSON.stringify({ pid: 0, stopped: true, lab }),
    );
    setTimeout(() => process.exit(), 7000).unref();
  }
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, stop);
  const timer = setInterval(() => {
    if (fs.existsSync(path.join(state, "stop"))) stop();
  }, 500);
  timer.unref();
  fs.mkdirSync(path.join(work, "node_modules/@prisma"), { recursive: true });
  fs.mkdirSync(front, { recursive: true });
  fs.symlinkSync(
    path.join(root, "backend/node_modules"),
    path.join(lab, "node_modules"),
    "junction",
  );
  fs.symlinkSync(
    path.join(root, "frontend/node_modules"),
    path.join(front, "node_modules"),
    "junction",
  );
  for (const name of [
    "src",
    "test",
    "scripts",
    "package.json",
    "tsconfig.json",
    "tsconfig.build.json",
    "prisma",
  ])
    fs.cpSync(path.join(root, "backend", name), path.join(work, name), {
      recursive: true,
      filter: (p) => !path.basename(p).startsWith(".env"),
    });
  for (const name of ["@prisma/client", ".prisma"])
    fs.cpSync(
      path.join(root, "backend/node_modules", name),
      path.join(work, "node_modules", name),
      { recursive: true },
    );
  for (const name of [
    "src",
    "tests",
    "package.json",
    "tsconfig.json",
    "next.config.ts",
    "next-env.d.ts",
    "postcss.config.mjs",
  ])
    fs.cpSync(path.join(root, "frontend", name), path.join(front, name), {
      recursive: true,
      filter: (p) => !path.basename(p).startsWith(".env"),
    });
  fs.mkdirSync(path.join(front, "public/images/stitch"), { recursive: true });
  fs.copyFileSync(
    path.join(root, "frontend/public/images/stitch/glowup-logo.webp"),
    path.join(front, "public/images/stitch/glowup-logo.webp"),
  );
  const tsArgs = [
    "-r",
    "ts-node/register/transpile-only",
    "-r",
    "tsconfig-paths/register",
  ];
  function child(file, options) {
    const c = fork(file, [], {
      cwd: work,
      windowsHide: true,
      execArgv: [],
      silent: true,
      ...options,
    });
    children.push(c);
    c.stderr.on("data", (data) => {
      log("CHILD_STDERR " + path.basename(file));
      if (file.endsWith("agent-demo-server.ts"))
        fs.appendFileSync(path.join(state, "lab-errors.log"), data);
    });
    c.stdout.resume();
    c.on("exit", (code) => {
      log(path.basename(file) + " EXIT " + code);
      if (!stopping) stop();
    });
    return c;
  }
  const ready = (c) =>
    new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Error("START_TIMEOUT")), 120000);
      c.on("message", (m) => {
        if (m.type === "ready") {
          clearTimeout(t);
          resolve(m);
        }
        if (m.type === "error") {
          clearTimeout(t);
          reject(Error(m.code));
        }
      });
      c.once("exit", () => reject(Error("CHILD_EXIT")));
    });
  try {
    if (live) {
      broker = child(path.join(work, "scripts/agent-demo-broker.cjs"), {
        env: {
          ...env,
          NODE_ENV: "staging",
          AGENT_DEMO_LIVE: "1",
          AGENT_DEMO_CLI: cli,
          AGENT_DEMO_BUDGET: path.join(state, "budget.json"),
        },
      });
      const verified = await ready(broker);
      log(JSON.stringify(verified));
      fs.writeFileSync(
        path.join(state, "preflight.json"),
        JSON.stringify(verified, null, 2),
      );
    }
    server = child(path.join(work, "scripts/agent-demo-server.ts"), {
      execArgv: tsArgs,
      env: {
        ...env,
        NODE_ENV: "test",
        AGENT_TEST_KEY: key,
        AGENT_DEMO_LIVE: live ? "1" : "0",
        NODE_OPTIONS:
          '--require="' +
          path.join(work, "test/agent-offline.cjs").replaceAll("\\", "/") +
          '"',
      },
    });
    server.on("message", (m) => {
      if (m.type === "model") broker?.send(m);
      if (m.type === "search-trace")
        fs.appendFileSync(
          path.join(state, "search-traces.jsonl"),
          JSON.stringify({ at: Date.now(), trace: m.trace }) + "\n",
        );
    });
    broker?.on("message", (m) => {
      if (m.type === "model-result" && server.connected) server.send(m);
      if (m.type === "usage")
        fs.writeFileSync(
          path.join(state, "usage.json"),
          JSON.stringify(m, null, 2),
        );
    });
    await ready(server);
    const output = fs.openSync(path.join(state, "web.log"), "a");
    const web = spawn(
      process.execPath,
      [
        path.join(root, "frontend/node_modules/next/dist/bin/next"),
        "dev",
        "--webpack",
        "-H",
        "127.0.0.1",
        "-p",
        "3118",
      ],
      {
        cwd: front,
        windowsHide: true,
        stdio: ["ignore", output, output],
        env: {
          ...env,
          NODE_ENV: "development",
          NEXT_DIST_DIR: ".next-demo",
          SITE_URL: "http://127.0.0.1:3118",
          BACKEND_API_BASE_URL: "http://127.0.0.1:3117/api/v1",
          NEXT_FONT_GOOGLE_MOCKED_RESPONSES: path.join(
            front,
            "tests/fixtures/agent-fonts.cjs",
          ),
          AGENT_TEST_KEY: key,
        },
      },
    );
    children.push(web);
    web.on("exit", () => {
      if (!stopping) stop();
    });
    fs.writeFileSync(
      path.join(state, "run.json"),
      JSON.stringify(
        {
          pid: process.pid,
          lab,
          live,
          url: "http://127.0.0.1:3118/faq",
          started: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    // Compile the dev routes before READY so the first demo question is not a build wait.
    let webReady = false;
    for (let attempt = 0; attempt < 30 && !stopping; attempt++) {
      try {
        const response = await fetch("http://127.0.0.1:3118/faq", {
          signal: AbortSignal.timeout(60000),
        });
        if (response.ok) {
          await response.arrayBuffer();
          webReady = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!webReady) throw Error("WEB_NOT_READY");
    const route = await fetch("http://127.0.0.1:3118/api/agent/public/chat", {
      signal: AbortSignal.timeout(60000),
    });
    if (route.status !== 405) throw Error("WEB_ROUTE_NOT_READY");
    await route.arrayBuffer();
    log("READY " + (live ? "BEDROCK" : "LOCAL_ONLY"));
    console.log("Demo: http://127.0.0.1:3118/faq");
  } catch (e) {
    log(
      "START_FAILED " +
        (e.message === "BEDROCK_PREFLIGHT_FAILED"
          ? e.message
          : "LOCAL_START_FAILED"),
    );
    stop();
  }
}
