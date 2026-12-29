import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { reserveFree } from '../../product-search/free-budget';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
} from '../domain/product-embedding-text.util';

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;
const ESTIMATED_NEURONS_PER_ITEM = 15;

export class FreeBudgetError extends Error {}

@Injectable()
export class EmbeddingClientService {
  private readonly logger = new Logger(EmbeddingClientService.name);
  constructor(private readonly config: ConfigService, private readonly db: PrismaService) {}

  private getEnv(key: string): string {
    return (
      this.config?.get<string>(key) ??
      process.env[key] ??
      ''
    ).trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getEnv('CF_ACCOUNT_ID') && this.getEnv('CF_AI_API_TOKEN'));
  }

  getModelName(): string {
    return this.getEnv('CF_AI_EMBEDDING_MODEL') || DEFAULT_EMBEDDING_MODEL;
  }

  async embedTexts(texts: readonly string[]): Promise<number[][]> {
    if (!texts.length) {
      return [];
    }
    if (!this.isConfigured()) {
      throw new Error('Cloudflare Workers AI credentials are not configured');
    }

    const accountId = this.getEnv('CF_ACCOUNT_ID');
    const apiToken = this.getEnv('CF_AI_API_TOKEN');
    const model = this.getModelName();
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;

    let lastError: Error | null = null;
    if (model !== DEFAULT_EMBEDDING_MODEL) throw Error('Unsupported free embedding model');
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const reserved = await reserveFree(this.db, 'products', texts.length * ESTIMATED_NEURONS_PER_ITEM).catch(() => false);
      if (!reserved) throw new FreeBudgetError('Cloudflare free-tier daily budget unavailable');
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: texts }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (res.status === 429 || res.status >= 500) {
          const retryAfterSec = Number(res.headers.get('retry-after') ?? 0);
          const delayMs =
            retryAfterSec > 0
              ? Math.min(retryAfterSec * 1000, 5000)
              : 300 * Math.pow(2, attempt - 1);
          lastError = new Error(`Cloudflare AI HTTP ${res.status}`);
          if (attempt < MAX_RETRIES) {
            await this.sleep(delayMs);
            continue;
          }
          throw lastError;
        }

        if (!res.ok) {
          throw new Error(`Cloudflare AI HTTP ${res.status}`);
        }

        const json = (await res.json()) as {
          success?: boolean;
          result?: { data?: number[][] };
          errors?: Array<{ message?: string }>;
        };

        const vectors = json?.result?.data;
        if (
          !Array.isArray(vectors) ||
          vectors.length !== texts.length ||
          vectors.some((v) => !Array.isArray(v) || v.length !== EMBEDDING_DIMENSIONS || !v.every(Number.isFinite) || !v.some(n => n !== 0))
        ) {
          throw new Error('Invalid embedding payload returned by Workers AI');
        }

        return vectors;
      } catch (err: any) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (/HTTP 4(?!29)/.test(lastError.message)) throw lastError;
        if (attempt < MAX_RETRIES) {
          await this.sleep(250 * Math.pow(2, attempt - 1));
          continue;
        }
      }
    }

    throw lastError ?? new Error('Cloudflare Workers AI request failed');
  }

  async embedQuery(query: string): Promise<number[] | null> {
    const clean = query.trim();
    if (!clean || !this.isConfigured()) {
      return null;
    }

    try {
      const [vector] = await this.embedTexts([clean]);
      return vector ?? null;
    } catch (error: any) {
      this.logger.warn({
        event: 'semantic_query_embedding_fallback',
        error: error?.message ?? 'unknown',
      });
      return null;
    }
  }

  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
