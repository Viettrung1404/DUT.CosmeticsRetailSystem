"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { fork, spawn, execFileSync } = require("node:child_process"),
  { randomBytes } = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  state = path.join(root, ".tmp/agent-main");
fs.mkdirSync(state, { recursive: true });
if (process.argv.includes("--stop")) {
  fs.writeFileSync(path.join(state, "stop"), "stop");
  console.log("Stopping main agent runtime.");
} else
  main().catch(() => {
    console.error("MAIN_LAUNCH_FAILED");
    process.exitCode = 1;
  });
async function main() {
  const stopPath = path.join(state, "stop"),
    runPath = path.join(state, "run.json");
  if (fs.existsSync(runPath)) {
    const old = JSON.parse(fs.readFileSync(runPath));
    if (old.pid > 0)
      try {
        process.kill(old.pid, 0);
        throw Error("RUNNING");
      } catch (e) {
        if (e.message === "RUNNING") throw e;
      }
  }
  fs.rmSync(stopPath, { force: true });
  const cli = execFileSync(
    "wsl.exe",
    ["-d", "Ubuntu", "--exec", "cat", "/tmp/glowup-agent-demo-current"],
    { encoding: "utf8", windowsHide: true },
  ).trim();
  if (!/^\/tmp\/glowup-agent-demo\.[A-Za-z0-9]{8}$/.test(cli))
    throw Error("CLI");
  const key = randomBytes(32).toString("hex"),
    env = {};
  for (const k of [
    "Path",
    "PATH",
    "SystemRoot",
    "WINDIR",
    "ComSpec",
    "TEMP",
    "TMP",
    "PATHEXT",
    "LOCALAPPDATA",
    "APPDATA",
    "USERPROFILE",
  ])
    if (process.env[k]) env[k] = process.env[k];
  Object.assign(env, {
    AGENT_PUBLIC_ENABLED: "1", AGENT_ADVISOR: process.argv.includes("--legacy")?"0":"1",
    AGENT_PUBLIC_KEY: key,
    AGENT_PUBLIC_ORIGIN: "http://localhost:3001",
    AGENT_AWS_CLI_HOME: cli,
    NEXT_TELEMETRY_DISABLED: "1",
  });
  const backend = path.join(root, "backend"),
    frontend = path.join(root, "frontend");
  const out = fs.openSync(path.join(state, "backend.log"), "a");
  const rag = require("./agent-main-search.cjs")(process.argv, process.env);
  for(const flag of ["MODE","LOCAL","DENSE_PRIORITY","BM25","DENSE","RERANK","TOP","PRODUCTS","BLOG","DECOMPOSE","ITERATE","SYNTHESIS"]){
    const name="AGENT_RAG_"+flag;
    if(process.env[name])rag[name]=process.env[name];
  }
  const server = fork(path.join(backend, "scripts/agent-main-server.ts"), [], {
    cwd: backend,
    execArgv: [
      "-r",
      "ts-node/register/transpile-only",
      "-r",
      "tsconfig-paths/register",
    ],
    env: { ...env,...rag, NODE_ENV: "development", PORT: "3000" },
    windowsHide: true,
    stdio: ["ignore", out, out, "ipc"],
  });
  let web,
    stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    if (server.connected) server.send({ type: "stop" });
    if (web?.pid)
      spawn("taskkill.exe", ["/PID", String(web.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    fs.writeFileSync(runPath, JSON.stringify({ pid: 0, stopped: true }));
    setTimeout(() => process.exit(), 6000).unref();
  }
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  server.once("exit", () => {
    if (!stopping) stop();
  });
  const timer = setInterval(() => {
    if (fs.existsSync(stopPath)) stop();
  }, 500);
  timer.unref();
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Error("TIMEOUT")), 120000);
    server.on("message", (m) => {
      if (m.type === "ready") {
        clearTimeout(t);
        resolve();
      }
      if (m.type === "error") {
        clearTimeout(t);
        reject(Error("BACKEND"));
      }
    });
    server.once("exit", () => reject(Error("BACKEND")));
  });
  const webLog = fs.openSync(path.join(state, "frontend.log"), "a");
  web = spawn(
    process.execPath,
    [
      path.join(frontend, "node_modules/next/dist/bin/next"),
      "dev",
      "--webpack",
      "-p",
      "3001",
    ],
    {
      cwd: frontend,
      env: {
        ...env,
        NODE_ENV: "development",
        SITE_URL: "http://localhost:3001",
        BACKEND_API_BASE_URL: "http://localhost:3000/api/v1",
        BACKEND_TIMEOUT_MS: "15000",
      },
      windowsHide: true,
      stdio: ["ignore", webLog, webLog],
    },
  );
  web.once("exit", () => {
    if (!stopping) stop();
  });
  fs.writeFileSync(
    runPath,
    JSON.stringify(
      {
        pid: process.pid,
        backendPid: server.pid,
        frontendPid: web.pid,
        origin: "http://localhost:3001",
        mode: "live",
        started: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch("http://localhost:3001/faq", {
        signal: AbortSignal.timeout(60000),
      });
      if (r.ok) {
        await r.arrayBuffer();
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  try {
    await require("./agent-main-warm.cjs")();
  } catch (error) {
    stop();
    throw error;
  }
  console.log("MAIN_READY http://localhost:3001");
}
