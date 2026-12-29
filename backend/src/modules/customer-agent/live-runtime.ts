import {
  Injectable,
  Logger,
  OnModuleInit,
  OnApplicationShutdown,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "@infrastructure/database/prisma.service";
import { UpstashRedisService } from "@core/cache/upstash-redis.service";
import { PublicCatalogService } from "@modules/products/application/services/public-catalog.service";
import { ContentService } from "@modules/customer-experience/application/content.service";
import { Advisor } from "./advisor";
import { KnowledgeService } from "./knowledge.service";
import { KnowledgeAnswer } from "./knowledge-answer";
import { enabled } from "./knowledge-index";
import { chunks, knowledgePlan } from "./advanced";
import { unsafe } from "./advisor-language";
import { StorefrontSource } from "./advisor-catalog";
import { verifiedVariantPrice } from "@modules/products/application/services/public-catalog.service";
import { scheduledProductionPort } from "./production";
import { fork, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { fail, type ChatDto, type Runtime } from "./chat.controller";
import { Conversations } from "./conversations";
import { ShoppingCatalog } from "./catalog";
import { Shopping } from "./shopping";
import { PolicySearch } from "./policy";
import { CmsPolicies, documents, policySlugs } from "./policy-source";
import { bedrockTimeouts, type ModelPort } from "./bedrock-transport";

type Observation = {
  requestId: string;
  list: number;
  byIds: number;
  stock: number;
  model: unknown[];
  ioMs?: Record<string, number>;
  [key: string]: unknown;
};
@Injectable()
export class LiveAgentRuntime
  implements Runtime, OnModuleInit, OnApplicationShutdown
{
  readonly mode = "live" as const;
  key = "";
  private shopping?: Shopping;
  private child?: ChildProcess;
  private ready = false;
  private obs = new AsyncLocalStorage<Observation>();
  private pending = new Map<
    string,
    {
      resolve: (v: any) => void;
      reject: () => void;
      timer: NodeJS.Timeout;
      observation?: Observation;
      stage: string;
    }
  >();
  private logger = new Logger(LiveAgentRuntime.name);
  private async measure<T>(stage: string, read: () => Promise<T>): Promise<T> {
    const o = this.obs.getStore(),
      started = Date.now();
    try {
      return await read();
    } finally {
      if (o) {
        o.ioMs ??= {};
        o.ioMs[stage] = (o.ioMs[stage] ?? 0) + Date.now() - started;
      }
    }
  }
  constructor(
    private config: ConfigService,
    private db: PrismaService,
    private redis: UpstashRedisService,
    private catalog: PublicCatalogService,
    private content: ContentService,
    private knowledge: KnowledgeService,
  ) {}
  private readonly production = process.env.NODE_ENV === "production";
  private get logDir() {
    return resolve(process.cwd(), "../.tmp/agent-main");
  }
  private record(value: object) {
    if (this.production) return;
    try {
      appendFileSync(
        resolve(this.logDir, "runtime.jsonl"),
        JSON.stringify(value) + "\n",
      );
    } catch {}
  }
  async onModuleInit() {
    if (this.config.get("AGENT_PUBLIC_ENABLED") !== "1") return;
    try {
      this.key = this.config.get("AGENT_PUBLIC_KEY", "");
      if (!/^[a-f0-9]{64}$/.test(this.key) || !this.redis.configured)
        throw Error("CONFIG");
      if (!this.production) mkdirSync(this.logDir, { recursive: true });
      const namespace =
        "agent:live:" +
        createHash("sha256").update(this.key).digest("hex").slice(0, 16) +
        ":";
      const sessions = new Conversations(
        {
          read: (g) =>
            this.measure("sessionRead", () =>
              this.redis.command<string | null>(["GET", namespace + g]),
            ),
          swap: async (g, old, next, until) =>
            1 ===
            (await this.redis.command<number>([
              "EVAL",
              "if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'PX',ARGV[3]) return 1",
              1,
              namespace + g,
              old ?? "",
              next,
              Math.max(1, until - Date.now()),
            ])),
        },
        Date.now,
        { mode: "live", turnMs: 12000 },
      );
      await this.redis.command(["PING"]);
      const sdk = this.production
        ? await scheduledProductionPort(
            this.db,
            (key) => this.config.get<string>(key),
            (stage, event, value) => {
              if (
                [
                  "ms",
                  "transfer",
                  "inputTokens",
                  "outputTokens",
                  "blocked",
                  "failure",
                  "throttled",
                ].includes(event)
              )
                this.logger.log({
                  event: "agent_model",
                  stage,
                  metric: event,
                  value,
                });
            },
          )
        : undefined;
      const approvedVersions = new Set<string>(
        this.production
          ? []
          : documents(await this.content.policySnapshot(policySlugs)).map(
              (d) => d.version,
            ),
      );
      const mode = this.config.get<string>("AGENT_RAG_MODE");
      const serve =
        mode === "serve" ||
        (mode === "internal" &&
          process.env.NODE_ENV === "development" &&
          this.config.get("AGENT_PUBLIC_ORIGIN") === "http://localhost:3001");
      const observe = (event: object) => {
        const o = this.obs.getStore();
        if (o) ((o.rag ??= []) as object[]).push(event);
      };
      const cms = serve
        ? {
            read: () => this.knowledge.read("policy"),
            visible: (d: Parameters<CmsPolicies["visible"]>[0]) =>
              this.knowledge.visible(d),
          }
        : new CmsPolicies(this.content, approvedVersions);
      const source = {
        ...(serve
          ? { cached: (v: string) => this.knowledge.reviewedSnapshot(v) }
          : {}),
        read: () => this.measure("policySnapshot", () => cms.read()),
        visible: (d: Parameters<CmsPolicies["visible"]>[0]) =>
          this.measure("policyPublicVisibility", () => cms.visible(d)),
      };
      const policy = new PolicySearch(
        source,
        undefined,
        undefined,
        true,
        2000,
        (trace) => {
          const request = this.obs.getStore();
          if (request) request.policyEvidence = trace;
        },
      );
      if (serve)
        policy.split = (d) => chunks(d).map(({ parent, scope, ...p }) => p);
      if (serve || mode === "shadow")
        policy.prefer = async (question, all) => {
          const q = knowledgePlan(question)[0];
          if (!q || unsafe(question)) return [];
          const pool = serve
            ? all
            : (await this.knowledge.read("policy")).flatMap((d) =>
                all.filter((p) => p.version === d.version),
              );
          const rows = await this.knowledge.index.search(
            q,
            pool.map((p) => ({ ...p, parent: p.version, scope: "policy" })),
            observe,
          );
          return serve ? rows.map((p) => p.sectionId) : [];
        };
      const projected = new ShoppingCatalog(this.catalog, this.db, () => {
        const flag = this.config.get("PUBLIC_STORE_DIRECTORY_ENABLED");
        return flag === undefined || flag === ""
          ? process.env.NODE_ENV !== "production"
          : flag === "true";
      });
      const routed = new WeakSet<object>();
      const port: ModelPort = {
        hasRouted: (scope) => routed.has(scope),
        compactQuotes: true,
        describeTools: true,
        publicSources: true,
        timeouts: {
          ...bedrockTimeouts,
          decision: 5500,
          policy: 9500,
          deliveryReserve: 700,
        },
        send: async (scope, stage, body, allowed = async () => true) => {
          if (sdk) {
            if (!this.ready) throw Error("DISABLED");
            const value = await sdk.send(scope, stage, body, allowed);
            if (!this.ready) throw Error("STALE");
            if (stage === "route") routed.add(scope);
            return value;
          }
          if (
            !this.ready ||
            !this.child?.connected ||
            !(await Promise.all([scope.current(), allowed()])).every(Boolean) ||
            scope.enabled?.(stage) === false
          )
            throw Error("DISABLED");
          const id = randomUUID();
          const value = await new Promise<any>((resolve, reject) => {
            const timer = setTimeout(
              () => {
                this.pending.delete(id);
                reject(Error("MODEL_TIMEOUT"));
              },
              Math.max(1, scope.deadline - Date.now()),
            );
            this.pending.set(id, {
              resolve,
              reject: () => reject(Error("MODEL_UNAVAILABLE")),
              timer,
              observation: this.obs.getStore(),
              stage,
            });
            this.child!.send({
              type: "model",
              id,
              stage,
              body,
              scope: {
                id: scope.id,
                guest: scope.guest,
                deadline: scope.deadline,
              },
            });
          });
          if (
            !this.ready ||
            !(await Promise.all([scope.current(), allowed()])).every(Boolean) ||
            scope.enabled?.(stage) === false
          )
            throw Error("STALE");
          if (stage === "route") routed.add(scope);
          return value;
        },
      };
      this.shopping = new Shopping(
        sessions,
        {
          route: async () => {
            throw Error("MODEL_REQUIRED");
          },
        },
        {
          list: async (q, p) => {
            const o = this.obs.getStore();
            if (o) o.list++;
            return this.measure("catalogList", () => projected.list(q, p));
          },
          byIds: async (ids) => {
            const o = this.obs.getStore();
            if (o) o.byIds++;
            return this.measure("catalogByIds", () => projected.byIds(ids));
          },
          stock: async (p, v, city) => {
            const o = this.obs.getStore();
            if (o) {
              o.stock++;
              o.target = { productId: p, variantId: v, city };
            }
            return this.measure("storeStock", () =>
              projected.stock(p, v, city),
            );
          },
        },
        undefined,
        policy,
        () =>
          this.ready
            ? {
                port,
                explain: true,
                observeSearch: (trace) => {
                  const o = this.obs.getStore();
                  if (o) o.search = trace;
                },
              }
            : undefined,
      );
      if (this.config.get("AGENT_ADVISOR") === "1") {
        const source = new StorefrontSource(
          this.catalog,
          this.db,
          verifiedVariantPrice,
          enabled("PRODUCTS")
            ? serve
              ? "serve"
              : mode === "shadow"
                ? "shadow"
                : "off"
            : "off",
          observe,
        );
        this.shopping.advisor = new Advisor(
          {
            ...(serve && enabled("PRODUCTS")
              ? { titles: () => source.titles() }
              : {}),
            dictionary: () => source.dictionary(),
            products: (f, ids) => {
              const o = this.obs.getStore();
              if (o) {
                if (ids) o.byIds++;
                else o.list++;
              }
              return this.measure("advisorProducts", () =>
                source.products(f, ids),
              );
            },
          },
          (p, v, city) => {
            const o = this.obs.getStore();
            if (o) {
              o.stock++;
              o.target = { productId: p, variantId: v, city };
            }
            return this.measure("storeStock", () =>
              projected.stock(p, v, city),
            );
          },
          port,
          (a) => Object.assign(this.obs.getStore() ?? {}, a),
        );
        if (serve)
          this.shopping.knowledge = new KnowledgeAnswer(
            this.knowledge,
            policy,
            source,
            this.shopping.advisor,
            port,
            enabled,
            observe,
          );
      }
      if (sdk) {
        this.ready = true;
        this.logger.log({
          event: "public_agent_ready",
          mode: "production",
          sessionStore: "redis",
          businessWrites: false,
        });
        return;
      }
      const env: NodeJS.ProcessEnv = {};
      for (const name of [
        "Path",
        "PATH",
        "SystemRoot",
        "WINDIR",
        "ComSpec",
        "TEMP",
        "TMP",
        "LOCALAPPDATA",
        "USERPROFILE",
      ])
        if (process.env[name]) env[name] = process.env[name];
      Object.assign(env, {
        NODE_ENV: "staging",
        AGENT_DEMO_LIVE: "1",
        AGENT_DEMO_CLI: this.config.get("AGENT_AWS_CLI_HOME"),
        AGENT_DEMO_BUDGET: resolve(
          process.cwd(),
          "../.tmp/agent-demo/budget.json",
        ),
        AGENT_MAX_CALLS: "storefront",
        AGENT_BROKER_TURN_MAX_MS: "15000",
        AWS_EC2_METADATA_DISABLED: "true",
        AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: "true",
        AWS_CONFIG_FILE: "NUL",
        AWS_SHARED_CREDENTIALS_FILE: "NUL",
      });
      const child = (this.child = fork(
        resolve(process.cwd(), "scripts/agent-demo-broker.cjs"),
        [],
        { env, execArgv: [], silent: true, windowsHide: true },
      ));
      child.stdout?.resume();
      child.stderr?.resume();
      await new Promise<void>((resolveReady, reject) => {
        const timer = setTimeout(
          () => reject(Error("PREFLIGHT_TIMEOUT")),
          60000,
        );
        child.on("message", (m: any) => {
          if (m.type === "ready") {
            clearTimeout(timer);
            this.record({ event: "bedrock-ready", ...m });
            resolveReady();
          }
          if (m.type === "error") {
            clearTimeout(timer);
            this.ready = false;
            reject(Error("PREFLIGHT_FAILED"));
          }
          if (m.type === "model-result") {
            const e = this.pending.get(m.id);
            if (e) {
              clearTimeout(e.timer);
              this.pending.delete(m.id);
              e.observation?.model.push({
                stage: e.stage,
                trace: m.trace,
                error: !!m.error,
              });
              m.error ? e.reject() : e.resolve(m.value);
            }
          }
          if (m.type === "usage")
            writeFileSync(
              resolve(this.logDir, "usage.json"),
              JSON.stringify(m),
            );
        });
        child.once("exit", () => {
          clearTimeout(timer);
          this.ready = false;
          reject(Error("BROKER_EXIT"));
        });
      });
      this.ready = true;
      this.logger.log({
        event: "public_agent_ready",
        mode: "live",
        sourceCount: approvedVersions.size,
        sessionStore: "redis",
        businessWrites: false,
      });
      writeFileSync(
        resolve(this.logDir, "ready.json"),
        JSON.stringify({
          ready: true,
          mode: "live",
          sources: approvedVersions.size,
          at: new Date().toISOString(),
        }),
      );
    } catch {
      this.ready = false;
      this.logger.warn({ event: "public_agent_unavailable" });
    }
  }
  run = async (guest: string, input: ChatDto) => {
    if (!this.ready || !this.shopping) fail(503, "AGENT_DISABLED");
    const o: Observation = {
      requestId: input.requestId,
      list: 0,
      byIds: 0,
      stock: 0,
      model: [],
    };
    const start = Date.now();
    return this.obs.run(o, async () => {
      try {
        const result = await this.shopping!.run(guest, input);
        this.knowledge.observe(
          Date.now() - start,
          result.abstain || ["unknown", "decline"].includes(result.kind)
            ? "abstain"
            : result.kind,
        );
        this.record({
          ...o,
          kind: result.kind,
          elapsedMs: Date.now() - start,
          at: Date.now(),
        });
        return result;
      } catch (e) {
        this.record({
          ...o,
          error: "REQUEST_FAILED",
          elapsedMs: Date.now() - start,
          at: Date.now(),
        });
        throw e;
      }
    });
  };
  async onApplicationShutdown() {
    this.ready = false;
    for (const e of this.pending.values()) {
      clearTimeout(e.timer);
      e.reject();
    }
    if (this.child?.connected) {
      this.child.disconnect();
      await new Promise((r) => {
        this.child!.once("exit", r);
        setTimeout(r, 3000).unref();
      });
    }
  }
}
