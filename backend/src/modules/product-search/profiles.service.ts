import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '@infrastructure/database/prisma.service';
import {
  DEFAULT_EMBEDDING_MODEL as model,
  formatHalfvecLiteral,
} from '../recommendations/domain/product-embedding-text.util';
import { hash } from './ranking';
import { extract } from './attributes';
import { SearchAI } from './search-ai.service';

export type Source = {
  id: string;
  name: string;
  category: string;
  brand: string | null;
  details: string | null;
  specs: Record<string, unknown> | null;
  ingredients: string[];
  tags: string[];
  stamp: string;
  fresh: boolean;
};
export function profile(p: Source, verifiedFragrance = false) {
  const { text, attrs, provenance } = extract(p);
  // Search filter metadata only. Keep the embedding and reranker input text stable.
  if (verifiedFragrance && p.category === 'Kem dưỡng da' && attrs.fragranceFree === undefined) {
    const brand = p.brand?.toLowerCase();
    const code = p.specs?.barcode;
    let evidence: string | undefined;
    if (
      code === '3337875597395' &&
      brand === 'cerave' &&
      /moisturising lotion for normal to dry skin/i.test(p.name)
    ) {
      evidence =
        'https://www.superdrug.com/skin/body-care/body-lotions/cerave-moisturising-lotion-with-ceramides-for-dry-very-dry-skin-473ml/p/774877 | https://www.dischem.co.za/promotions/cerave-moisturising-lotion-236ml-357';
    }
    if (
      code === '3337875816847' &&
      brand === 'la roche-posay' &&
      /cicaplast baume b5\+/i.test(p.name)
    ) {
      evidence =
        'https://www.laroche-posay.co.uk/en_GB/cicaplast-baume-b5-repairing-balm/LRP_035.html | https://www.vidal.fr/parapharmacie/cicaplast-la-roche-posay-baume-b5-reparateur-apaisant-237504.html';
    }
    if (evidence && !/\b(?:parfum|fragrance)\b(?![- ]free)/i.test(p.ingredients.join(' '))) {
      attrs.fragranceFree = true;
      provenance.fragranceFree = evidence;
    }
  }
  return { text, attrs, provenance, digest: hash(JSON.stringify([3, text, attrs, provenance])) };
}
@Injectable()
export class SearchProfiles {
  private running = false;
  private log = new Logger(SearchProfiles.name);
  constructor(
    private db: PrismaService,
    private ai: SearchAI,
  ) {}
  @Cron('23 * * * *', { timeZone: 'UTC' })
  async coverage() {
    if (process.env.SEARCH_MONITOR_COVERAGE !== 'true') return;
    const onlyProfiles = process.env.SEARCH_VECTOR_VERSION === '2';
    try {
      const [row] = await this.db.$queryRaw<{ total: number; fresh: number; stale: number }[]>`
        WITH coverage AS (
          SELECT coalesce((s.embedding IS NOT NULL AND s.embedding_model=${model}
            AND s.profile_version=3 AND s.source_updated_at=p.updated_at)
            OR (NOT ${onlyProfiles} AND p.embedding IS NOT NULL AND p.embedding_model=${model}
            AND p.embedding_updated_at>=p.updated_at),false) AS ready,
            (s.embedding IS NOT NULL OR (NOT ${onlyProfiles} AND p.embedding IS NOT NULL)) AS present
          FROM products p LEFT JOIN product_search_profiles s ON p.id=s.product_id
          WHERE p.is_active
        ) SELECT count(*)::int AS total, count(*) FILTER (WHERE ready)::int AS fresh,
          count(*) FILTER (WHERE present AND NOT ready)::int AS stale FROM coverage`;
      this.log.log({
        event: 'search_coverage',
        ...row,
        ratio: row.total ? row.fresh / row.total : null,
      });
      return row;
    } catch {
      this.log.warn('Search coverage unavailable');
    }
  }
  @Cron('17 */6 * * *', { timeZone: 'UTC' })
  async scheduled() {
    if (process.env.SEARCH_PROFILE_SYNC !== 'true' || this.running) return;
    this.running = true;
    try {
      const result = await this.sync();
      this.log.log(result);
      return result;
    } catch {
      this.log.warn('Search profile sync unavailable');
      return null;
    } finally {
      this.running = false;
    }
  }
  async sources() {
    return this.db.$queryRaw<Source[]>`SELECT p.id,p.name,c.name AS category,b.name AS brand,
   p.updated_at::text AS stamp,p.specifications AS specs,concat_ws(' ',p.short_description,p.description,p.how_to_use) AS details,
   ARRAY(SELECT ingredient_name FROM product_ingredients WHERE product_id=p.id ORDER BY ingredient_name) AS ingredients,
   ARRAY(SELECT tag_name FROM product_tags WHERE product_id=p.id ORDER BY tag_name) AS tags,
   coalesce(p.embedding IS NOT NULL AND p.embedding_model=${model} AND p.embedding_updated_at>=p.updated_at,false) AS fresh
   FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN brands b ON b.id=p.brand_id
   WHERE p.is_active ORDER BY p.id`;
  }
  async sync() {
    const sources = await this.sources();
    let changed = 0,
      embedded = 0;
    const stored = await this.db.$queryRaw<
      { id: string; digest: string; ready: boolean; stamp: string }[]
    >`SELECT product_id AS id,source_hash AS digest,source_updated_at::text AS stamp,
    embedding IS NOT NULL AND embedding_model=${model} AS ready FROM product_search_profiles`;
    const current = new Map(stored.map((p) => [p.id, p]));
    let allowAI = process.env.SEARCH_PROFILE_EMBED === 'true';
    for (const p of sources) {
      const { text, attrs, provenance, digest } = profile(
        p,
        process.env.SEARCH_VERIFIED_FRAGRANCE === 'true',
      );
      const last = current.get(p.id);
      const stale = last?.digest !== digest;
      if (stale || last.stamp !== p.stamp) {
        changed += await this.db.$executeRaw`INSERT INTO product_search_profiles AS old
      (product_id,search_text,attributes,provenance,source_hash,source_updated_at,profile_version)
      SELECT id,${text},${JSON.stringify(attrs)}::jsonb,${JSON.stringify(provenance)}::jsonb,${digest},updated_at,3
      FROM products WHERE id=${p.id}::uuid AND updated_at=${p.stamp}::timestamptz
      ON CONFLICT(product_id) DO UPDATE SET search_text=excluded.search_text,
      attributes=excluded.attributes,provenance=excluded.provenance,source_hash=excluded.source_hash,
      source_updated_at=excluded.source_updated_at,profile_version=3,
      embedding=CASE WHEN old.source_hash=excluded.source_hash THEN old.embedding END,
      embedding_model=CASE WHEN old.source_hash=excluded.source_hash THEN old.embedding_model END,
      embedding_updated_at=CASE WHEN old.source_hash=excluded.source_hash THEN old.embedding_updated_at END
      WHERE old.source_hash<>excluded.source_hash OR old.source_updated_at<>excluded.source_updated_at`;
      }
      if (
        !allowAI ||
        (!stale && last.ready) ||
        (p.fresh && process.env.SEARCH_VECTOR_VERSION !== '2')
      )
        continue;
      const v = await this.ai.embed(text, 'profile');
      if (!v) {
        allowAI = false;
        continue;
      }
      embedded += await this.db
        .$executeRaw`UPDATE product_search_profiles SET embedding=${formatHalfvecLiteral(v)}::halfvec(1024),embedding_model=${model},embedding_updated_at=now()
    WHERE product_id=${p.id}::uuid AND source_hash=${digest}`;
    }
    return { products: sources.length, changed, embedded };
  }
}
