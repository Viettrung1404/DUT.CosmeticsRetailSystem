import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { KnowledgeService } from "./customer-agent/knowledge.service";
import { OrderStateAggregator } from "./oms/application/services/order-state-aggregator";
import { SearchProfiles } from "./product-search/profiles.service";
import { SyncProductEmbeddingsUseCase } from "./recommendations/application/use-cases/sync-product-embeddings.use-case";
import { RecommendationCacheService } from "./recommendations/infrastructure/recommendation-cache.service";
import { RmaWorkflowService } from "./returns/application/services/rma-workflow.service";

@Injectable()
export class MaintenanceScheduler {
  private readonly logger = new Logger(MaintenanceScheduler.name);
  private running = false;
  private nextRun = 0;
  constructor(
    private orders: OrderStateAggregator,
    private returns: RmaWorkflowService,
    private profiles: SearchProfiles,
    private knowledge: KnowledgeService,
    private products: SyncProductEmbeddingsUseCase,
    private cache: RecommendationCacheService,
  ) {}

  // Scan overdue records on the first minute after wake, then hourly while awake.
  @Cron("20 * * * * *", { name: "free-maintenance", timeZone: "UTC" })
  async tick() {
    if (
      process.env.MAINTENANCE_ENABLED !== "true" ||
      this.running ||
      Date.now() < this.nextRun
    )
      return;
    this.running = true;
    let failed = false;
    const run = async (name: string, job: () => Promise<string>) => {
      try {
        this.logger.log(`maintenance ${name} ${await job()}`);
      } catch {
        failed = true;
        this.logger.warn(`maintenance ${name} failed`);
      }
    };
    try {
      await run(
        "orders",
        async () => "completed=" + (await this.orders.processAutoCompletion()),
      );
      await run(
        "returns",
        async () =>
          "expired=" +
          (await this.returns.expireStaleApprovedRmas()).expiredCount,
      );
      await run(
        "qc",
        async () =>
          "alerts=" + (await this.returns.checkQcSlaBreaches()).breachCount,
      );
      if (process.env.SEARCH_PROFILE_SYNC === "true") {
        await run("profiles", async () => {
          const r = await this.profiles.scheduled();
          if (r === null) throw Error("Profile sync failed");
          if (!r) return "busy";
          return (
            "total=" +
            r.products +
            " changed=" +
            r.changed +
            " embedded=" +
            r.embedded
          );
        });
      }
      if (process.env.VECTOR_BACKFILL_ENABLED === "true") {
        await run("knowledge", async () => {
          const lock = await this.cache.withJobLock(
            "knowledge-vectors",
            600,
            () => this.knowledge.backfillVectors(),
          );
          return lock.acquired
            ? "saved=" + lock.result.saved + " deferred=" + lock.result.deferred
            : "busy";
        });
        await run("products", async () => {
          const r = await this.products.execute();
          return (
            "processed=" +
            (r.processed ?? 0) +
            " batches=" +
            (r.batches ?? 0) +
            " result=" +
            (r.reason ?? (r.skipped ? "busy" : "ok"))
          );
        });
      }
    } finally {
      this.nextRun = Date.now() + (failed ? 5 : 60) * 60000;
      this.running = false;
    }
  }
}
