import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@infrastructure/database/prisma.service';
import {
  DEFAULT_EMBEDDING_MODEL,
  formatHalfvecLiteral,
} from '../recommendations/domain/product-embedding-text.util';
import { hash, numberSetting } from './ranking';
import { count, fallback } from './monitor';

type Task = 'query' | 'profile' | 'rerank';
const caps = { query: 1500, profile: 500, rerank: 2000 };
const reranker = '@cf/baai/bge-reranker-base';
export function scores(result: any, n: number): number[] {
  const list = result?.response;
  if (!Array.isArray(list) || list.length !== n) throw Error('missing scores');
  const out: number[] = [];
  for (const { id, score } of list) {
    if (
      !Number.isInteger(id) ||
      id < 0 ||
      id >= n ||
      out[id] !== undefined ||
      !Number.isFinite(score)
    )
      throw Error('invalid scores');
    out[id] = score;
  }
  return out;
}
@Injectable()
export class SearchAI {
  private logger = new Logger(SearchAI.name);
  private openUntil = 0;
  private cache = new Map<string, { until: number; data: number[] }>();
  private pending = new Map<string, Promise<number[] | null>>();
  constructor(private db: PrismaService) {}
  async shadowAvailable() {
    const day = new Date().toISOString().slice(0, 10);
    const limit = Number(process.env.SEARCH_AI_DAILY_NEURON_LIMIT);
    if (
      process.env.SEARCH_AI_FREE_ONLY !== 'true' ||
      process.env.SEARCH_FREE_VERIFIED_UTC !== day ||
      !Number.isInteger(limit) ||
      limit < 15 ||
      limit > 4000 ||
      Date.now() < this.openUntil
    )
      return false;
    try {
      const rows = await this.db.$queryRaw<
        { task: string; reserved: number }[]
      >`SELECT task,reserved FROM product_search_budget WHERE day=${day}::date`;
      const used = (task: string) => Number(rows.find((r) => r.task === task)?.reserved ?? 0);
      const query = process.env.SEARCH_DENSE_ENABLED === 'true' ? 15 : 0;
      const rank =
        process.env.SEARCH_RERANK_ENABLED === 'true'
          ? 15 * numberSetting('SEARCH_RERANK_TOP_K', 5, 20)
          : 0;
      return (
        used('all') + Math.max(15, query + rank) <= limit &&
        used('query') + query <= caps.query &&
        used('rerank') + rank <= caps.rerank
      );
    } catch {
      return false;
    }
  }
  private async reserve(task: Task, amount: number) {
    // Fail closed. The day-specific allowance is granted only after checking the account.
    const day = new Date().toISOString().slice(0, 10);
    const limit = Number(process.env.SEARCH_AI_DAILY_NEURON_LIMIT);
    if (
      process.env.SEARCH_AI_FREE_ONLY !== 'true' ||
      process.env.SEARCH_FREE_VERIFIED_UTC !== day ||
      !Number.isInteger(limit) ||
      limit < amount ||
      limit > 4000 ||
      amount > caps[task]
    )
      return false;
    return this.db.$transaction(async (tx) => {
      for (const [bucket, cap] of [
        ['all', limit],
        [task, caps[task]],
      ] as const) {
        const count = await tx.$executeRaw`INSERT INTO product_search_budget(day,task,reserved)
     VALUES (${day}::date,${bucket},${amount})
     ON CONFLICT(day,task) DO UPDATE SET reserved=product_search_budget.reserved+excluded.reserved
     WHERE product_search_budget.reserved+excluded.reserved<=${cap}`;
        if (count !== 1) throw Error('quota');
      }
      return true;
    });
  }
  private async run(
    task: Task,
    payload: any,
    parse: (r: any) => number[],
  ): Promise<number[] | null> {
    const { CF_ACCOUNT_ID: account, CF_AI_API_TOKEN: token } = process.env;
    const model = task === 'rerank' ? reranker : DEFAULT_EMBEDDING_MODEL;
    const body = JSON.stringify(payload);
    const key = hash('cf-v1:' + task + model + body);
    count('lookups');
    try {
      const hit = this.cache.get(key);
      if (hit && hit.until > Date.now()) {
        count('hits');
        return hit.data;
      }
    } catch {
      fallback('cache_read');
    }
    if (!account || !token || Date.now() < this.openUntil) {
      fallback(!account || !token ? 'credentials' : 'circuit');
      return null;
    }
    const existing = this.pending.get(key);
    if (existing) return existing;
    const call = async () => {
      const start = Date.now();
      try {
        // Conservative reservation per request. No refunds on provider failure.
        const amount = task === 'rerank' ? 15 * payload.contexts.length : 15;
        if (
          !(await this.reserve(task, amount).catch((error) => {
            fallback(
              error instanceof Error && error.message === 'quota' ? 'quota' : 'budget_store',
            );
            throw error;
          }))
        ) {
          fallback('budget_unverified');
          return null;
        }
        count('reserved', amount);
        const timeout =
          task === 'profile'
            ? 15000
            : task === 'query'
              ? numberSetting('SEARCH_EMBEDDING_TIMEOUT_MS', 700, 1200)
              : numberSetting('SEARCH_RERANK_TIMEOUT_MS', 800, 1200);
        count('cloudflare_calls');
        count('calls_' + task);
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${model}`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body,
            signal: AbortSignal.timeout(timeout),
            redirect: 'error',
          },
        );
        if (!res.ok) {
          fallback(
            res.status === 429
              ? 'provider_429'
              : res.status >= 500
                ? 'provider_5xx'
                : 'provider_http',
          );
          throw Error(String(res.status));
        }
        const data = parse((await res.json()).result);
        try {
          if (this.cache.size >= 500) this.cache.delete(this.cache.keys().next().value!);
          this.cache.set(key, { until: Date.now() + 300000, data });
        } catch {
          fallback('cache_write');
        }
        this.logger.log({ task, ms: Date.now() - start, reserved: amount });
        return data;
      } catch (e) {
        if (e instanceof Error && ['AbortError', 'TimeoutError'].includes(e.name))
          fallback('timeout');
        this.openUntil = Date.now() + 60000;
        this.logger.warn({
          task,
          fallback: true,
          reason:
            e instanceof Error && /^(quota|\d{3})$/.test(e.message) ? e.message : 'unavailable',
        });
        return null;
      } finally {
        this.pending.delete(key);
      }
    };
    const result = call();
    this.pending.set(key, result);
    return result;
  }
  embed(text: string, task: 'query' | 'profile' = 'query') {
    return this.run(task, { text: [text] }, (r) => {
      const v = r?.data?.[0];
      formatHalfvecLiteral(v);
      if (!v.some((x: number) => x !== 0)) throw Error('zero vector');
      return v;
    });
  }
  rerank(query: string, contexts: string[]) {
    return this.run(
      'rerank',
      {
        query,
        contexts: contexts.map((text) => ({ text: text.slice(0, 600) })),
        top_k: contexts.length,
      },
      (r) => scores(r, contexts.length),
    );
  }
}
