import { PrismaService } from "@infrastructure/database/prisma.service";

type Bucket = "query" | "profile" | "rerank" | "products";

// Operators set the matching account only after checking the Workers Free plan.
// On that plan Cloudflare enforces the free allocation without paid overages.
export function providerFreeLimits() {
  const account = process.env.CF_ACCOUNT_ID;
  return process.env.DEPLOYMENT_TIER === "demo" &&
    process.env.SEARCH_AI_FREE_ONLY === "true" &&
    !!account && /^[a-f0-9]{32}$/i.test(account) &&
    process.env.CF_WORKERS_FREE_ACCOUNT_ID === account;
}

export function allowance(day: string) {
  const transfer = process.env.SEARCH_PROFILE_TRANSFER_UTC === day ? 150 : 0;
  const limit = Number(process.env.SEARCH_AI_DAILY_NEURON_LIMIT);
  const productLimit = Number(process.env.CF_AI_MAX_NEURONS_PER_DAY || "9500");
  const verified =
    process.env.SEARCH_AI_FREE_ONLY === "true" &&
    process.env.SEARCH_FREE_VERIFIED_UTC === day &&
    Number.isSafeInteger(limit) &&
    limit > 0 &&
    limit <= 4000;
  return {
    all: verified ? limit : 0,
    query: 1500 - transfer,
    profile: 500 + transfer,
    rerank: 2000,
    products:
      Number.isSafeInteger(productLimit) && productLimit > 0
        ? Math.min(productLimit, 9500)
        : 0,
  };
}

// Reserve before every provider attempt. Failure of either bucket rolls back both.
export async function reserveFree(
  db: PrismaService,
  task: Bucket,
  amount: number,
) {
  if (providerFreeLimits()) return true;
  const day = new Date().toISOString().slice(0, 10);
  const caps = allowance(day);
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount > caps.all ||
    amount > caps[task]
  )
    return false;
  return db.$transaction(async (tx) => {
    for (const bucket of ["all", task] as const) {
      const count =
        await tx.$executeRaw`INSERT INTO product_search_budget(day,task,reserved)
        VALUES (${day}::date,${bucket},${amount})
        ON CONFLICT(day,task) DO UPDATE SET reserved=product_search_budget.reserved+excluded.reserved
        WHERE product_search_budget.reserved+excluded.reserved<=${caps[bucket]}`;
      if (count !== 1) throw Error("quota");
    }
    return new Date().toISOString().slice(0, 10) === day;
  });
}
