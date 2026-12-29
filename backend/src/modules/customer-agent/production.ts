import { demoWindow } from "@core/config/demo-window";
import type { PrismaClient } from "@prisma/client";
import { PostgresAccounts } from "./bedrock-accounts";
import { Ledger, type Book } from "./bedrock-budget";
import { admission, type Approval, type Access } from "./bedrock-mode";
import { ConversePort, type Settings } from "./bedrock-transport";

export const target = {
  model: "amazon.nova-lite-v1:0",
  region: "us-east-2",
  project: "default",
  profile: "",
  destinations: ["us-east-2"],
};

export const novaPro = {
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

function requireReady(ok: unknown): asserts ok {
  if (!ok) throw Error("AGENT_NOT_READY");
}

// The service never issues its own approval or funding. Look up the
// operator-provisioned pool with the database clock, even after restarts.
export async function productionPort(
  db: PrismaClient,
  get: (key: string) => string | undefined,
  observe: Settings["observe"],
  authorizedUntil?: number,
) {
  const pool = get("AGENT_BEDROCK_POOL");
  const origin = get("AGENT_PUBLIC_ORIGIN");
  const role = get("AWS_ROLE_ARN");
  const token = get("AWS_WEB_IDENTITY_TOKEN_FILE");
  const key = get("AWS_ACCESS_KEY_ID");
  const secret = get("AWS_SECRET_ACCESS_KEY");
  requireReady(
    pool &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(pool) &&
      origin &&
      origin === get("PUBLIC_WEB_URL") &&
      new URL(origin).origin === origin &&
      origin.startsWith("https://") &&
      get("AGENT_RAG_MODE") === "serve" &&
      get("AGENT_ADVISOR") === "1" &&
      !get("AWS_PROFILE") &&
      !get("AWS_BEARER_TOKEN_BEDROCK") &&
      ((role && token && !key && !secret && !get("AWS_SESSION_TOKEN")) ||
        (key && secret && !role && !token)),
  );
  const [row] = await db.$queryRaw<
    { approval: Approval; book: Book; now: Date }[]
  >`SELECT approval,book,clock_timestamp() AS now FROM bedrock_budget WHERE pool=${pool}`;
  requireReady(row?.approval && row.book?.plan);
  const { approval, book } = row;
  const now = row.now.getTime();
  const selection = get("AGENT_BEDROCK_TARGET");
  requireReady(selection === undefined || selection === "nova-pro-apac");
  const selected = selection ? novaPro : target;
  const access: Access = {
    mode: "live",
    smoke: true,
    target: selected,
    approval,
  };
  const plan = book.plan;
  requireReady(
    admission(access, now, () => true) &&
      book.until <= approval.expires &&
      (authorizedUntil === undefined || book.until <= authorizedUntil) &&
      book.until <= (book.day + 1) * 86400000 &&
      plan.key === JSON.stringify(selected) &&
      (selected !== novaPro ||
        (plan.perMillionIn >= 1_080_000_000 &&
          plan.perMillionOut >= 4_320_000_000)) &&
      plan.input === 16384 &&
      plan.output === 1024 &&
      plan.groupLimit <= 30 &&
      plan.guestLimit <= 6 &&
      book.limit <= 5_000_000_000,
  );
  const ledger = new Ledger(new PostgresAccounts(db, pool, approval), plan);
  ledger.checkBook(book, now);
  return new ConversePort({
    ledger,
    access: () => access,
    observe,
    storefront: true,
    deterministic: true,
    compactQuotes: true,
    describeTools: true,
  });
}

// Resolve the current pre-funded adapter on startup and again on each model stage.
// Concurrent first calls share one readiness check. Each dispatch still locks and verifies its book.
export async function scheduledProductionPort(
  db: PrismaClient,
  get: (key: string) => string | undefined,
  observe: Settings["observe"],
): Promise<Pick<ConversePort, "send">> {
  let cached:
    | { pool: string | undefined; until?: number; port: Promise<ConversePort> }
    | undefined;
  const current = () => {
    const window = demoWindow(get);
    const pool = window?.pool ?? get("AGENT_BEDROCK_POOL");
    if (cached && cached.pool === pool && cached.until === window?.until)
      return cached.port;
    requireReady(!cached?.until || window);
    const port = productionPort(
      db,
      (key) => (key === "AGENT_BEDROCK_POOL" ? pool : get(key)),
      observe,
      window?.until,
    );
    cached = { pool, until: window?.until, port };
    port.catch(() => {
      if (cached?.port === port) cached = undefined;
    });
    return port;
  };
  await current();
  return { send: async (...args) => (await current()).send(...args) };
}
