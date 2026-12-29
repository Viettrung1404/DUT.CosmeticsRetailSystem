import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Client } from "@opensearch-project/opensearch";
import { PrismaService } from "@infrastructure/database/prisma.service";
import { SearchAI } from "../product-search/search-ai.service";
import {
  formatHalfvecLiteral,
  DEFAULT_EMBEDDING_MODEL,
} from "../recommendations/domain/product-embedding-text.util";
import { folded } from "./routing";
import { mergeCandidates, type Chunk } from "./advanced";
import { hash, rank } from "./policy-source";
import { loadLocalScores, localScores } from "./local-cache";
const model = DEFAULT_EMBEDDING_MODEL + ":cf-v1";

const key = (p: Chunk) => p.version + "-" + p.sectionId;
const input = (p: Chunk) => p.headingPath.join(" > ") + " " + p.text;
export const enabled = (name: string) =>
  process.env["AGENT_RAG_" + name] === "1";
@Injectable()
export class KnowledgeIndex {
  private readonly localBge = loadLocalScores();
  private os?: Client;
  private readonly index = "glowup-approved-knowledge-v1";
  constructor(
    private db: PrismaService,
    private ai: SearchAI,
    config: ConfigService,
  ) {
    const node =
      config.get<string>("OPENSEARCH_NODE") ||
      config.get<string>("ELASTICSEARCH_NODE");
    if (node)
      this.os = new Client({ node, requestTimeout: 1300, maxRetries: 0 });
  }
  readonly model = model;
  async missing(ps: Chunk[]) {
    const missing = new Set<string>();
    if (!ps.length) return missing;
    if (!this.os || !enabled("BM25")) return new Set(ps.map((p) => p.version));
    for (let offset = 0; offset < ps.length; offset += 500) {
      const batch = ps.slice(offset, offset + 500);
      try {
        const res = await this.os.mget({
          index: this.index,
          _source: false,
          body: { ids: batch.map(key) },
        });
        batch.forEach((p, i) => {
          const item = res.body.docs?.[i];
          if (!item || !("found" in item) || !item.found)
            missing.add(p.version);
        });
      } catch {
        batch.forEach((p) => missing.add(p.version));
      }
    }
    return missing;
  }
  async backfill(ps: Chunk[], stillPublished: (p: Chunk) => Promise<boolean>) {
    if (!enabled("DENSE") || !ps.length) return { saved: 0, deferred: 0 };
    const rows = await this.db.$queryRaw<{version:string;section_id:string}[]>`
      SELECT c.version,c.section_id FROM agent_chunks c
      JOIN agent_documents d ON d.active_version=c.version
      WHERE c.version=ANY(${[...new Set(ps.map(p => p.version))]}::text[])
      AND (c.embedding IS NULL OR c.model IS DISTINCT FROM ${model})`;
    const missing = new Set(rows.map(r => r.version + "-" + r.section_id));
    let saved = 0;
    for (const p of ps.filter(p => missing.has(key(p))).slice(0, 20)) {
      if (!(await stillPublished(p))) continue;
      const vector = await this.ai.embed(input(p), "profile");
      if (!vector) break;
      if (!(await stillPublished(p))) continue;
      saved += await this.db.$executeRaw`
        UPDATE agent_chunks c SET embedding=${formatHalfvecLiteral(vector)}::halfvec(1024), model=${model}
        WHERE c.version=${p.version} AND c.section_id=${p.sectionId} AND c.content=${p.text}
        AND (c.embedding IS NULL OR c.model IS DISTINCT FROM ${model})
        AND EXISTS (SELECT 1 FROM agent_documents d WHERE d.active_version=c.version)`;
    }
    return { saved, deferred: missing.size - saved };
  }
  async sync(ps: Chunk[]) {
    if (!ps.length) return;
    const index = this.index,
      v = ps[0].version;
    const cached = await this.db.$queryRaw<
      { section_id: string }[]
    >`SELECT section_id FROM agent_chunks WHERE version=${v} AND model=${model} AND embedding IS NOT NULL`;
    for (const p of ps) {
      if (!enabled("DENSE") || cached.some((x) => x.section_id === p.sectionId))
        continue;
      const vector = await this.ai.embed(input(p), "profile").catch(() => null);
      if (vector)
        await this.db
          .$executeRaw`UPDATE agent_chunks SET embedding=${formatHalfvecLiteral(vector)}::halfvec(1024),model=${model} WHERE version=${v} AND section_id=${p.sectionId} AND content=${p.text}`;
    }
    if (!this.os || !enabled("BM25")) return;
    await this.db
      .$executeRaw`UPDATE agent_versions SET indexed=false WHERE version=${v}`;
    if (!(await this.os.indices.exists({ index })).body)
      await this.os.indices.create(
        {
          index,
          body: {
            mappings: {
              properties: {
                version: { type: "keyword" },
                scope: { type: "keyword" },
                text: { type: "text" },
              },
            },
          },
        },
        { requestTimeout: 8000 },
      );
    const r = await this.os.bulk(
      {
        refresh: "wait_for",
        body: ps.flatMap((p) => [
          { index: { _index: index, _id: key(p) } },
          { text: folded(input(p)), scope: p.scope, version: p.version },
        ]),
      },
      { requestTimeout: 8000 },
    );
    if (r.body.errors) throw Error("INCOMPLETE_INDEX");
    await this.db
      .$executeRaw`UPDATE agent_versions SET indexed=true WHERE version=${v}`;
  }
  async search(q: string, ps: Chunk[], observe: (event: object) => void) {
    if (!ps.length) return [];
    const index = this.index,
      started = Date.now(),
      allowed = [...new Set(ps.map((x) => x.version))],
      map = new Map(ps.map((x) => [key(x), x]));
    const errors: string[] = [];
    let localDense = false,
      localRerank = false;
    const fingerprint = (p: Chunk) => hash([p.version, p.sectionId, input(p)]);
    const words = async () => {
      if (!enabled("BM25")) return null;
      if (!this.os) throw Error("disabled");
      const res = await this.os.search({
        index,
        body: {
          size: 50,
          _source: false,
          query: {
            bool: {
              filter: [
                { terms: { version: allowed } },
                { term: { scope: ps[0].scope } },
              ],
              must: [{ match: { text: folded(q) } }],
            },
          },
        },
      });
      if (res.body.timed_out || res.body._shards?.failed)
        throw Error("partial");
      return res.body.hits.hits.map((h: { _id: string }) => h._id) as string[];
    };
    const dense = async () => {
      if (!enabled("DENSE")) return null;
      const cached =
        this.localBge && localScores(this.localBge, q, ps.map(fingerprint), 0);
      if (cached) {
        localDense = true;
        return ps
          .map((p, i) => ({ id: key(p), score: cached[i] }))
          .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
          .slice(0, 50)
          .map((p) => p.id);
      }
      const vec = await this.ai.embed(q);
      if (!vec) throw Error("embedding");
      const v = formatHalfvecLiteral(vec);
      const rows = await this.db.$queryRaw<
        { id: string }[]
      >`SELECT c.version||'-'||section_id AS id FROM agent_chunks c JOIN agent_documents d ON d.active_version=c.version WHERE c.version=ANY(${allowed}::text[]) AND scope=${ps[0].scope} AND model=${model} AND embedding IS NOT NULL ORDER BY embedding <=> ${v}::halfvec(1024),section_id LIMIT 50`;
      return rows.map((x) => x.id);
    };
    const [lex, vec] = await Promise.all([
      words().catch(() => {
        errors.push("opensearch");
        return null;
      }),
      dense().catch(() => {
        errors.push("dense");
        return null;
      }),
    ]);
    const local = () => rank(q, ps).map((p) => key(p as Chunk));
    let reranked = false;
    const ids = await mergeCandidates(
      lex?.length ? lex : local(),
      vec ?? [],
      new Set(map.keys()),
      process.env.AGENT_RAG_TOP === "5" ? 5 : 10,
      enabled("RERANK")
        ? async (ids) => {
            const local =
              this.localBge &&
              localScores(
                this.localBge,
                q,
                ids.map((i) => fingerprint(map.get(i)!)),
                1,
              );
            localRerank = !!local;
            const scores =
              local ??
              (await this.ai
                .rerank(
                  q,
                  ids.map((i) => input(map.get(i)!)),
                )
                .catch(() => null));
            if (!scores || scores.length !== ids.length) errors.push("rerank");
            else reranked = true;
            return scores;
          }
        : undefined,
      enabled("DENSE_PRIORITY"),
    );
    observe({
      stage: "knowledge",
      scope: ps[0].scope,
      ms: Date.now() - started,
      bm25: lex?.length,
      dense: vec?.length,
      denseProvider: localDense
        ? "local-bge-cache"
        : vec
          ? "cloudflare-adapter"
          : undefined,
      rerankProvider: localRerank
        ? "local-bge-cache"
        : reranked
          ? "cloudflare-adapter"
          : undefined,
      top: ids.slice(0, 5).map((id) => map.get(id)!.version),
      candidates: ids.length,
      reranked,
      errors,
    });
    return ids.map((i) => map.get(i)!);
  }
}
