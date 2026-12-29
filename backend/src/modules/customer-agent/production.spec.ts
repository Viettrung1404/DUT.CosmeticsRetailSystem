import { scheduledProductionPort, productionPort, target } from "./production";
import { ConversePort } from "./bedrock-transport";

function setup() {
  const now = Date.UTC(2026, 11, 29, 5);
  const approval = {
    ...target,
    expires: now + 60000,
    iam: true,
    privacy: true,
    pricing: true,
    quota: true,
    any: true,
    converse: true,
    tools: true,
    account: true,
  };
  const book = {
    day: Math.floor(now / 86400000),
    until: approval.expires,
    limit: 5000000,
    spent: 0,
    held: 0,
    blocked: false,
    receipts: [],
    plan: {
      key: JSON.stringify(target),
      input: 16384,
      output: 1024,
      groupLimit: 30,
      guestLimit: 6,
      perMillionIn: 60000000,
      perMillionOut: 240000000,
    },
  };
  const env: Record<string, string> = {
    AGENT_RAG_MODE: "serve",
    AGENT_ADVISOR: "1",
    AGENT_PUBLIC_ORIGIN: "https://shop.example",
    PUBLIC_WEB_URL: "https://shop.example",
    AGENT_BEDROCK_POOL: "shop",
    AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/shop",
    AWS_WEB_IDENTITY_TOKEN_FILE: "/tmp/example",
  };
  const db = {
    $queryRaw: jest.fn(async () => [{ approval, book, now: new Date(now) }]),
  };
  const open = () =>
    productionPort(
      db as any,
      (k) => env[k],
      () => {},
    );
  return { open, book, approval, env, db };
}
test("SP1 no authorization from defaults, shell or an expired book", async () => {
  for (const bad of [
    "origin",
    "mode",
    "pool",
    "identity",
    "approval",
    "region",
    "day",
    "mismatch",
    "blocked",
    "empty",
    "receipt",
  ]) {
    const { open, env, db, book, approval } = setup();
    if (bad === "origin") env.AGENT_PUBLIC_ORIGIN = "http://shop.example";
    if (bad === "mode") env.AGENT_RAG_MODE = "internal";
    if (bad === "pool") delete env.AGENT_BEDROCK_POOL;
    if (bad === "identity") delete env.AWS_ROLE_ARN;
    if (bad === "approval") approval.iam = false;
    if (bad === "region") approval.region = "wrong";
    if (bad === "day") book.day--;
    if (bad === "mismatch") book.plan.key = "invalid";
    if (bad === "blocked") book.blocked = true;
    if (bad === "empty") db.$queryRaw.mockResolvedValueOnce([]);
    if (bad === "receipt") book.held = 100;
    await expect(open()).rejects.toThrow();
  }
});
test("SP1 valid configuration constructs an SDK port without a model call", async () => {
  const { open } = setup();
  const port = await open();
  expect(port).toBeInstanceOf(ConversePort);
  expect(port.compactQuotes).toBe(true);
});
test("Nova Pro requires the complete APAC grant and Singapore rates", async () => {
  const { open, env, book, approval } = setup();
  env.AGENT_BEDROCK_TARGET = "nova-pro-apac";
  await expect(open()).rejects.toThrow();
  const pro = {
    model: "amazon.nova-pro-v1:0",
    region: "ap-southeast-1",
    project: "default",
    profile: "apac.amazon.nova-pro-v1:0",
    destinations: [
      "ap-southeast-2",
      "ap-northeast-1",
      "ap-south-1",
      "ap-northeast-2",
      "ap-southeast-1",
      "ap-northeast-3",
    ],
  };
  Object.assign(approval, pro);
  book.plan.key = JSON.stringify(pro);
  await expect(open()).rejects.toThrow();
  book.limit = 45000000;
  book.plan.perMillionIn = 1080000000;
  book.plan.perMillionOut = 4320000000;
  await expect(open()).resolves.toBeInstanceOf(ConversePort);
  approval.destinations = ["ap-southeast-1"];
  await expect(open()).rejects.toThrow();
});

test("DW1 switches only to pre-approved books on a warm process or cold start", async () => {
  const { db, env, book, approval } = setup();
  const midnight = Date.UTC(2026, 11, 30);
  const windows = [0, 1].map((i) => ({
    day: new Date(midnight + i * 86400000).toISOString().slice(0, 10),
    until: midnight + (i ? 41 : 24) * 3600000,
    pool: "demo-" + i,
    freeVerified: true,
  }));
  env.DEPLOYMENT_TIER = "demo";
  env.AI_DEMO_WINDOWS = JSON.stringify(windows);
  const calls: string[] = [];
  const clockDb = {
    $queryRaw: async (_sql: unknown, pool: string) => {
      calls.push(pool);
      const at = Date.now();
      const until =
        pool === "shop"
          ? midnight
          : windows.find((w) => w.pool === pool)!.until;
      return [
        {
          approval: { ...approval, expires: until },
          book: { ...book, day: Math.floor(at / 86400000), until },
          now: new Date(at),
        },
      ];
    },
  };
  const open = () =>
    scheduledProductionPort(
      clockDb as never,
      (k) => env[k],
      () => {},
    );
  const send = jest
    .spyOn(ConversePort.prototype, "send")
    .mockResolvedValue({} as never);
  jest.useFakeTimers();
  try {
    jest.setSystemTime(midnight - 5000);
    const port = await open();
    const run = () => port.send({} as never, "route", {} as never);
    await run();
    jest.setSystemTime(midnight);
    await Promise.all([run(), run()]);
    await open();
    jest.setSystemTime(midnight + 86400000);
    await run();
    expect(calls).toEqual(["shop", "demo-0", "demo-0", "demo-1"]);
    jest.setSystemTime(windows[1].until);
    await expect(run()).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(4);
    jest.setSystemTime(midnight);
    db.$queryRaw.mockResolvedValue([]);
    await expect(
      scheduledProductionPort(
        db as never,
        (k) => env[k],
        () => {},
      ),
    ).rejects.toThrow();
  } finally {
    jest.useRealTimers();
    send.mockRestore();
  }
});
