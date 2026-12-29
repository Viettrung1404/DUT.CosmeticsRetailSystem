import { SearchAI } from "./search-ai.service";
import { allowance, reserveFree } from "./free-budget";
import { MaintenanceScheduler } from "../maintenance.scheduler";
import { EmbeddingClientService } from "../recommendations/infrastructure/embedding-client.service";
import { KnowledgeIndex } from "../customer-agent/knowledge-index";
const env = process.env;
beforeEach(() => {
  process.env = {
    ...env,
    CF_ACCOUNT_ID: "mock",
    CF_AI_API_TOKEN: "mock",
    SEARCH_AI_DAILY_NEURON_LIMIT: "4000",
    AGENT_RAG_DENSE: "1",
  };
});
afterEach(() => {
  process.env = env;
  jest.restoreAllMocks();
});
it("never sends a recommendation request without a verified free day", async () => {
  const fetchMock = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 400 }));
  const client = new EmbeddingClientService(
    { get: () => undefined } as never,
    {} as never,
  );
  jest.spyOn(client as any, "sleep").mockResolvedValue(undefined);
  await expect(client.embedTexts(["sample"])).rejects.toThrow(/budget/i);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("defers missing vectors on denial, leaves existing vectors and approvals alone", async () => {
  const ai = { embed: jest.fn().mockResolvedValue(null) };
  const db = {
    $queryRaw: jest.fn().mockResolvedValue([{ version: "v", section_id: "2" }]),
    $executeRaw: jest.fn(),
  };
  const index = new KnowledgeIndex(
    db as never,
    ai as never,
    { get: () => null } as never,
  );
  const ps = ["1", "2"].map((sectionId) => ({
    version: "v",
    sectionId,
    headingPath: ["FAQ"],
    text: sectionId,
  }));
  const result = await (index as any).backfill(ps, async () => true);
  expect(result).toEqual({ saved: 0, deferred: 1 });
  expect(ai.embed).toHaveBeenCalledWith("FAQ 2", "profile");
  expect(db.$executeRaw).not.toHaveBeenCalled();
});
it("does not send revoked documents", async () => {
  const ai = { embed: jest.fn() };
  const db = {
    $queryRaw: jest.fn().mockResolvedValue([{ version: "v", section_id: "2" }]),
    $executeRaw: jest.fn(),
  };
  const index = new KnowledgeIndex(
    db as never,
    ai as never,
    { get: () => null } as never,
  );
  await (index as any).backfill(
    [{ version: "v", sectionId: "2" }],
    async () => false,
  );
  expect(ai.embed).not.toHaveBeenCalled();
  expect(db.$executeRaw).not.toHaveBeenCalled();
});

it("transfers 150 for one verified day only and refuses excess limits", async () => {
  const today = new Date().toISOString().slice(0, 10);
  Object.assign(process.env, {
    SEARCH_FREE_VERIFIED_UTC: today,
    SEARCH_AI_FREE_ONLY: "true",
    SEARCH_PROFILE_TRANSFER_UTC: today,
  });
  expect(allowance(today)).toMatchObject({
    all: 4000,
    query: 1350,
    profile: 650,
  });
  expect(allowance("other")).toMatchObject({
    all: 0,
    query: 1500,
    profile: 500,
  });
  const db = { $transaction: jest.fn() };
  expect(await reserveFree(db as never, "query", 1351)).toBe(false);
  process.env.SEARCH_AI_DAILY_NEURON_LIMIT = "4001";
  expect(await reserveFree(db as never, "products", 15)).toBe(false);
  expect(db.$transaction).not.toHaveBeenCalled();
});
it("runs only enabled work, isolates failures and suppresses concurrent and premature sweeps", async () => {
  const orders = {
    processAutoCompletion: jest.fn().mockRejectedValue(Error("mock")),
  };
  const returns = {
    expireStaleApprovedRmas: jest.fn().mockResolvedValue({ expiredCount: 0 }),
    checkQcSlaBreaches: jest.fn().mockResolvedValue({ breachCount: 0 }),
  };
  const products = { execute: jest.fn() };
  const job = new MaintenanceScheduler(
    orders as never,
    returns as never,
    {} as never,
    {} as never,
    products as never,
    {} as never,
  );
  await job.tick();
  expect(orders.processAutoCompletion).not.toHaveBeenCalled();
  process.env.MAINTENANCE_ENABLED = "true";
  await Promise.all([job.tick(), job.tick()]);
  await job.tick();
  expect(orders.processAutoCompletion).toHaveBeenCalledTimes(1);
  expect(returns.checkQcSlaBreaches).toHaveBeenCalledTimes(1);
  expect(products.execute).not.toHaveBeenCalled();
});

it("persists only a still-public version, even if publication changes during inference", async () => {
  const ai = { embed: jest.fn().mockResolvedValue(Array(1024).fill(0.25)) };
  const db = {
    $queryRaw: jest.fn().mockResolvedValue([{ version: "v", section_id: "2" }]),
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  const index = new KnowledgeIndex(
    db as never,
    ai as never,
    { get: () => null } as never,
  );
  const ps = [
    { version: "v", sectionId: "2", text: "test", headingPath: ["FAQ"] },
  ] as never;
  const revoked = jest
    .fn()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  expect(await index.backfill(ps, revoked)).toEqual({ saved: 0, deferred: 1 });
  expect(db.$executeRaw).not.toHaveBeenCalled();
  expect(await index.backfill(ps, async () => true)).toEqual({
    saved: 1,
    deferred: 0,
  });
  expect(db.$executeRaw).toHaveBeenCalledTimes(1);
});


it("DW2 allows only the verified demo account to rely on the provider Free limits", async () => {
  const db = {$transaction:jest.fn()};
  const id = "a".repeat(32);
  Object.assign(process.env,{DEPLOYMENT_TIER:'demo',CF_ACCOUNT_ID:id,CF_WORKERS_FREE_ACCOUNT_ID:id,
    SEARCH_AI_FREE_ONLY:'true',SEARCH_FREE_VERIFIED_UTC:'expired'});
  for (const bucket of ['query','rerank','products','profile'] as const)
    expect(await reserveFree(db as never,bucket,15)).toBe(true);
  expect(db.$transaction).not.toHaveBeenCalled();
  process.env.CF_ACCOUNT_ID = "b".repeat(32);
  expect(await reserveFree(db as never,'query',15)).toBe(false);
  process.env.CF_ACCOUNT_ID=id;
  process.env.SEARCH_AI_FREE_ONLY='false';
  expect(await reserveFree(db as never,'query',15)).toBe(false);
});
it("DW3 permits 201 short questions, then honors a provider 429", async () => {
  const id = "a".repeat(32);
  Object.assign(process.env,{DEPLOYMENT_TIER:'demo',CF_ACCOUNT_ID:id,CF_WORKERS_FREE_ACCOUNT_ID:id,
    SEARCH_AI_FREE_ONLY:'true',SEARCH_FREE_VERIFIED_UTC:'expired'});
  const provider=jest.spyOn(globalThis,'fetch').mockImplementation(async () => ({
    ok:true, json:async()=>({result:{data:[Array(1024).fill(0.1)],response:Array.from({length:10},(_,id)=>({id,score:0.1}))}}),
  }) as Response);
  const ai=new SearchAI({} as never);
  const passages=Array(10).fill("Kem chống nắng cho da dầu. ".repeat(30));
  expect(await ai.shadowAvailable()).toBe(true);
  for(let i=0;i<201;i++){
    const q="Tìm kem chống nắng cho da dầu "+i;
    expect(await ai.embed(q)).toHaveLength(1024);
    expect(await ai.rerank(q,passages)).toHaveLength(10);
  }
  expect(provider).toHaveBeenCalledTimes(402);
  provider.mockResolvedValueOnce(new Response(null,{status:429}));
  expect(await ai.embed('limited')).toBeNull();
  expect(await ai.embed('during outage')).toBeNull();
  expect(provider).toHaveBeenCalledTimes(403);
});
