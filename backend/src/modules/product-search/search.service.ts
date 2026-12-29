import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@infrastructure/database/prisma.service';
import {
  DEFAULT_EMBEDDING_MODEL as model,
  formatHalfvecLiteral,
} from '../recommendations/domain/product-embedding-text.util';
import { Candidate, Intent, fuse, hash, normalize, numberSetting, prioritize } from './ranking';
import { SearchAI } from './search-ai.service';
import { catalogIntent } from './query-intent';
import { apiHealth, fallback, measure, timing, trace } from './monitor';

export type Lexical = (q: string, size: number) => Promise<{ ids: string[]; total: number } | null>;
export type Retrieval = {
  ids: string[];
  intent: Intent;
  query: string;
  dense: boolean;
  lexical: boolean;
  startedAt?: number;
};
export function route(identity: string | undefined, _q: string) {
  const state = trace.getStore();
  const mode = decide(identity, state?.session);
  if (state) state.mode = mode;
  return mode;
}
function decide(identity?: string, session?: string) {
  const mode = process.env.SEARCH_ENGINE_MODE;
  if (mode === 'internal')
    return identity &&
      process.env.SEARCH_INTERNAL_IDS?.split(',')
        .map((s) => s.trim())
        .includes(identity)
      ? 'serve'
      : 'legacy';
  if (mode !== 'shadow' && mode !== 'hybrid') return 'legacy';
  const percent = Number(process.env.SEARCH_ROLLOUT_PERCENT);
  if (mode === 'shadow' && (!trace.getStore() || apiHealth.disabled)) return 'legacy';
  if (!/^\d{1,3}$/.test(process.env.SEARCH_ROLLOUT_PERCENT ?? '')) return 'legacy';
  if (!identity && !session && percent !== 100) return 'legacy';
  if (!identity && !session && mode === 'shadow') return 'legacy';
  const bucket = parseInt(hash(identity || 'guest:' + session).slice(0, 8), 16) % 100;
  return Number.isInteger(percent) &&
    percent <= 100 &&
    bucket < Math.min(mode === 'shadow' ? 5 : 100, percent)
    ? mode === 'shadow'
      ? 'shadow'
      : 'serve'
    : 'legacy';
}
export function privateText(q: string) {
  return /@|(?:\d[\s.-]*){9}|https?:\/\/|địa chỉ|số điện thoại/i.test(q);
}
@Injectable()
export class ProductSearch {
  private log = new Logger(ProductSearch.name);
  constructor(
    private db: PrismaService,
    private ai: SearchAI,
  ) {}
  async dense(q: string, limit: number) {
    if (process.env.SEARCH_DENSE_ENABLED !== 'true' || privateText(q)) return null;
    const vector = await this.ai.embed(q);
    if (!vector) return null;
    const v = formatHalfvecLiteral(vector);
    const threshold = Number(process.env.SEARCH_MIN_COSINE || 0.55);
    if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) return null;
    const onlyV2 = process.env.SEARCH_VECTOR_VERSION === '2';
    const rows = await this.db.$queryRaw<{ id: string }[]>`WITH vectors AS (
    SELECT p.id,CASE WHEN sp.embedding IS NOT NULL AND sp.embedding_model=${model} THEN sp.embedding
      WHEN NOT ${onlyV2} AND p.embedding_model=${model} AND p.embedding_updated_at>=p.updated_at THEN p.embedding END AS v
    FROM products p LEFT JOIN product_search_profiles sp ON sp.product_id=p.id AND sp.source_updated_at=p.updated_at AND sp.profile_version=3
    WHERE p.is_active)
   SELECT id FROM vectors WHERE v IS NOT NULL AND (v <=> ${v}::halfvec(1024))<=1-${threshold}::float8
   ORDER BY v <=> ${v}::halfvec(1024),id LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }
  async retrieve(raw: string, lexical: Lexical): Promise<Retrieval> {
    if (apiHealth.disabled) {
      fallback('breaker');
      throw Error('Search breaker open');
    }
    if (trace.getStore()?.mode === 'shadow' && !(await this.ai.shadowAvailable?.())) {
      fallback('shadow_budget');
      throw Error('Shadow budget unavailable');
    }
    const start = Date.now();
    const query = normalize(raw);
    const intent = catalogIntent(process.env.SEARCH_CONSTRAINTS_ENABLED === 'true' ? query : '');
    if (intent.literal) {
      return { ids: [], intent, query, dense: false, lexical: false };
    }
    const retrieveWords = async () => {
      const result = await lexical(query, 10000);
      if (!result || result.ids.length || process.env.SEARCH_CONSTRAINTS_ENABLED !== 'true')
        return result;
      const category = normalize(query).match(
        /kem chống nắng|sữa rửa mặt|kem dưỡng|phấn phủ|dầu gội|nước tẩy trang|serum|son môi/i,
      )?.[0];
      return category && category !== query ? lexical(category, 10000) : result;
    };
    const [lex, dense] = await Promise.all([
      measure('lexical', retrieveWords).catch(() => null),
      measure('dense', () => this.dense(query, numberSetting('SEARCH_DENSE_TOP_K', 50, 100))).catch(
        () => null,
      ),
    ]);
    if (!lex) fallback('lexical');
    if (!dense && process.env.SEARCH_DENSE_ENABLED === 'true') fallback('dense');
    if (!lex && !dense) fallback('sql');
    if (lex && lex.total > lex.ids.length) {
      fallback('candidate_limit');
      throw Error('lexical candidate limit');
    }
    const fusionStart = performance.now();
    const lexicalIds = lex?.ids || [];
    const top = numberSetting('SEARCH_LEXICAL_TOP_K', 50, 100);
    const ranked = fuse(
      lexicalIds.slice(0, top),
      dense || [],
      numberSetting('SEARCH_RRF_K', 60, 1000),
    );
    const ids = [...new Set([...ranked, ...lexicalIds])];
    timing('fusion', fusionStart);
    this.log.log({
      event: 'retrieval',
      ms: Date.now() - start,
      lexical: lex !== null,
      dense: dense !== null,
      candidates: ids.length,
    });
    return { ids, intent, query, dense: dense !== null, lexical: lex !== null, startedAt: start };
  }
  async rank<T extends Candidate>(rows: T[], result: Retrieval, relevance: boolean) {
    const ordered = relevance ? prioritize(rows, result.intent) : rows;
    if (
      !relevance ||
      process.env.SEARCH_RERANK_ENABLED !== 'true' ||
      privateText(result.query) ||
      ordered.length < 2
    )
      return ordered;
    // Leave 200 ms for catalog hydration within the 2 s reranked search target.
    const timeout = numberSetting('SEARCH_RERANK_TIMEOUT_MS', 800, 1200);
    if (result.startedAt !== undefined && Date.now() - result.startedAt + timeout > 1800) {
      fallback('rerank_latency');
      return ordered;
    }
    const n = numberSetting('SEARCH_RERANK_TOP_K', 5, 20);
    const head = ordered.slice(0, n);
    const contexts = head.map((r) => r.context || '');
    if (contexts.some((t) => !t || privateText(t))) return ordered;
    const scores = await measure('rerank', () => this.ai.rerank(result.query, contexts)).catch(
      () => null,
    );
    if (!scores) {
      fallback('rerank');
      this.log.warn({ event: 'reranker_fallback' });
      return ordered;
    }
    return [
      ...head
        .map((row, i) => ({ row, score: scores[i] }))
        .sort((a, b) => b.score - a.score)
        .map((r) => r.row),
      ...ordered.slice(n),
    ];
  }
}
