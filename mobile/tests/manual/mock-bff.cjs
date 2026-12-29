// Windows lab only. No upstream, HTTP controls, persistence or request dumps.
const { createServer } = require("node:http");
const { createHash } = require("node:crypto");
const { reply } = require("./reply.cjs");

function mockBff(samples, sequence, report) {
  const steps = [...sequence];
  let previous;
  return createServer(async (req, res) => {
    const reject = () => {
      report({ status: 400 });
      res.writeHead(400).end();
    };
    const { headers, url } = req;
    if (
      req.method !== "POST" ||
      headers.host !== "127.0.0.1:" + req.socket.localPort ||
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
        headers["content-type"],
      ) ||
      !/^\/api\/agent\/(public\/chat|chat|wishlist\/chat|confirm|cancel)$/.test(
        url,
      ) ||
      Object.keys(headers).some((k) =>
        /authorization|cookie|token|proof|api-key|amz|aws/i.test(k),
      )
    )
      return reject();
    const path = url.slice("/api/agent/".length);
    let body,
      raw = "";
    try {
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 8192) return reject();
      }
      body = JSON.parse(raw);
    } catch {
      return reject();
    }
    const button = path === "confirm" || path === "cancel";
    const allowed = button
      ? ["draftId"]
      : ["requestId", "threadId", "version", "message", "choiceId"];
    if (
      !body ||
      typeof body[button ? "draftId" : "requestId"] !== "string" ||
      Object.keys(body).some((k) => !allowed.includes(k)) ||
      /Bearer\s|(?:AKIA|ASIA)[A-Z0-9]{16}|AWS_SECRET|x-amz-|agent-proof/i.test(
        raw,
      )
    )
      return reject();

    const key = steps[0];
    const sample = samples[key];
    let status, data;
    if (key === "disabled") {
      status = 503;
      data = { code: "AGENT_DISABLED" };
    } else if (key === "unauthorized") {
      status = 401;
      data = {};
    } else {
      if (!sample || sample.path !== path) return reject();
      status = sample.status;
      data = reply(sample, body);
    }
    steps.shift();
    const digest = createHash("sha256")
      .update(path + raw)
      .digest("hex");
    report({ path, status, repeat: previous === digest });
    previous = digest;
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  });
}

module.exports = { mockBff };
if (require.main === module) {
  const { samples } = require("./samples.ts");
  const steps = process.argv.slice(2);
  if (
    !steps.length ||
    steps.some(
      (k) =>
        !Object.hasOwn(samples, k) && !["unauthorized", "disabled"].includes(k),
    )
  )
    throw Error("Expected fixture names");
  mockBff(samples, steps, (row) => console.log(JSON.stringify(row))).listen(
    3118,
    "127.0.0.1",
    () => console.log("Mock BFF ready"),
  );
}
