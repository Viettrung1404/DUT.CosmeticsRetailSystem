import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "@infrastructure/database/prisma.service";
import { ContentService } from "../customer-experience/application/content.service";
import {
  CmsPolicies,
  documentFor,
  documents,
  hash,
  policySlugs,
  type Document,
} from "./policy-source";
import { shippingPatch, shippingCopy } from "./shipping-copy";
import { KnowledgeIndex } from "./knowledge-index";
import { shippingFee } from "./policy-language";
import { folded } from "./routing";
import { chunks } from "./advanced";

type Status = {
  source_id: string;
  active_version: string | null;
  snapshot: Document;
  indexed: boolean;
  total: number;
  vectors: number;
};
@Injectable()
export class KnowledgeService {
  constructor(
    private db: PrismaService,
    private content: ContentService,
    readonly index: KnowledgeIndex,
  ) {}
  private samples: { ms: number; decision: string }[] = [];
  observe(ms: number, decision: string) {
    this.samples.push({ ms, decision });
    if (this.samples.length > 200) this.samples.shift();
  }
  async backfillVectors() {
    const docs = [...await this.read("policy"), ...await this.read("blog")];
    return this.index.backfill(docs.flatMap(d => chunks(d)), async p =>
      (await this.read(p.scope)).some(d => d.version === p.version),
    );
  }
  async published(scope?: "blog" | "policy") {
    const [cms, posts] = await Promise.all([
      scope === "blog"
        ? []
        : this.content.policySnapshot(policySlugs).then(documents),
      scope === "policy"
        ? ([] as {
            id: string;
            slug: string;
            content: string;
            title: string;
            contentUpdatedAt: Date;
          }[])
        : this.db.blogPost.findMany({
            where: { status: "PUBLISHED", publishedAt: { lte: new Date() } },
            select: {
              id: true,
              slug: true,
              title: true,
              content: true,
              contentUpdatedAt: true,
            },
          }),
    ]);
    return [
      ...cms,
      ...posts
        .filter((p) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug))
        .map((p) =>
          documentFor(
            "blog",
            p.id,
            p.contentUpdatedAt,
            p.title,
            "/blog/" + p.slug,
            p.content,
          ),
        ),
    ];
  }
  // Keep only already reviewed snapshots in memory. Permissions and publication
  // are read on every use, including delivery and replay.
  private versions = new Map<string, Document>();
  reviewedSnapshot(version: string) {
    return this.versions.get(version);
  }
  async read(scope: "blog" | "policy") {
    // One statement snapshot for publication + review. Avoid sending cached HTML
    // across the network. The cache never determines approval or visibility.
    const blog = scope === "blog";
    const cached = new Map(this.versions);
    const rows = await this.db.$queryRaw<
      {
        source: string;
        version: string;
        snapshot: Document | null;
        kind: string | null;
        id: string;
        stamp: Date;
      }[]
    >`WITH published AS (
      SELECT 'blog' AS kind, id::text, content_updated_at AS stamp
        FROM blog_posts WHERE ${blog} AND status='PUBLISHED' AND published_at<=now()
      UNION ALL
      SELECT 'page', id::text, updated_at FROM pages
        WHERE NOT ${blog} AND is_published AND slug=ANY(${[...policySlugs]}::text[])
      UNION ALL
      (SELECT 'faq', id::text, updated_at FROM faqs
        WHERE NOT ${blog} AND is_active ORDER BY sort_order, faqs.id LIMIT 200)
    )
    SELECT d.source_id AS source, v.version,
      CASE WHEN v.version=ANY(${[...cached.keys()]}::text[]) THEN NULL ELSE v.snapshot END AS snapshot,
      NULL::text AS kind, NULL::text AS id, NULL::timestamptz AS stamp
    FROM agent_documents d JOIN agent_versions v
      ON v.version=d.active_version AND d.source_id=v.source_id
    WHERE (d.source_id LIKE 'blog-%')=${blog}
    UNION ALL SELECT NULL,NULL,NULL,kind,id,stamp FROM published`;
    const publicKeys = new Set(
      rows.flatMap(({ kind, id, stamp }) =>
        kind ? [kind + "-" + hash([kind, id]) + ":" + stamp.toISOString()] : [],
      ),
    );
    const active: Document[] = [];
    for (const { source, version, snapshot } of rows) {
      if (!version) continue;
      const d = snapshot ?? cached.get(version);
      if (
        !d ||
        d.version !== version ||
        d.sourceId !== source ||
        !publicKeys.has(source + ":" + d.updatedAt)
      )
        continue;
      if (snapshot) {
        if (
          hash([1, source, d.updatedAt, d.url, d.title, d.category, d.html]) !==
            version ||
          !chunks(d).length
        )
          continue;
        if (this.versions.size >= 500)
          this.versions.delete(this.versions.keys().next().value!);
        this.versions.set(version, d);
      }
      active.push(d);
    }
    return active;
  }
  // Rebuild each document with the same projection as publication. One DB
  // snapshot binds the current review, visibility and actual content together.
  async currentBlog(versions: string[]): Promise<Document[]> {
    if (!versions.length) return [];
    const rows = await this.db.$queryRaw<
      {
        id: string;
        slug: string;
        stamp: Date;
        title: string;
        content: string;
        version: string;
        source: string;
      }[]
    >`
      SELECT b.id::text, b.slug, b.content_updated_at AS stamp,b.title,b.content,
             d.active_version AS version,d.source_id AS source
        FROM agent_documents d
        JOIN agent_versions v ON v.version=d.active_version AND v.source_id=d.source_id
        JOIN blog_posts b ON '/blog/' || b.slug = v.snapshot->>'url'
       WHERE d.active_version=ANY(${versions}::text[]) AND d.source_id LIKE 'blog-%'
         AND b.status='PUBLISHED' AND b.published_at<=now()`;
    return rows.flatMap((r) => {
      const d = documentFor(
        "blog",
        r.id,
        r.stamp,
        r.title,
        "/blog/" + r.slug,
        r.content,
      );
      return d.version === r.version &&
        versions.includes(d.version) &&
        d.sourceId === r.source
        ? [d]
        : [];
    });
  }
  async visible(d: Document) {
    if (d.url.startsWith("/blog/")) {
      const post = await this.content.post(d.url.slice(6));
      return post.title === d.title && post.content === d.html;
    }
    return new CmsPolicies(this.content, new Set([d.version])).visible(d);
  }
  async dashboard() {
    const docs = await this.published();
    const rows = await this.db.$queryRaw<
      Status[]
    >`SELECT d.source_id,d.active_version,v.snapshot,v.indexed,count(c.section_id)::int AS total,count(c.embedding) FILTER (WHERE c.model=${this.index.model})::int AS vectors FROM agent_documents d JOIN LATERAL (SELECT * FROM agent_versions v WHERE v.source_id=d.source_id ORDER BY (v.version=d.active_version) DESC,created_at DESC LIMIT 1) v ON true LEFT JOIN agent_chunks c ON c.version=v.version GROUP BY d.source_id,v.snapshot,v.indexed`;
    const missing = await this.index.missing(
      docs
        .filter((d) =>
          rows.some((r) => r.active_version === d.version && r.indexed),
        )
        .flatMap((d) => chunks(d)),
    );
    const report = (s: typeof this.samples) => ({
      requests: s.length,
      refusals: s.filter((x) => x.decision === "abstain").length,
      p95:
        s.map((x) => x.ms).sort((a, b) => a - b)[
          Math.ceil(s.length * 0.95) - 1
        ] ?? null,
    });
    return {
      recent: report(this.samples.slice(-100)),
      previous: report(this.samples.slice(-200, -100)),
      documents: docs.map((d) => {
        const prev = rows.find((x) => x.source_id === d.sourceId);
        return {
          ...d,
          active: prev?.active_version ?? null,
          previous: prev?.snapshot?.html,
          indexed:
            prev?.active_version === d.version &&
            prev.indexed &&
            !missing.has(d.version),
          total: prev?.total ?? 0,
          vectors: prev?.vectors ?? 0,
          eligible: chunks(d).length > 0,
        };
      }),
      hidden: rows
        .filter(
          (r) =>
            r.active_version && !docs.some((d) => d.sourceId === r.source_id),
        )
        .map((x) => ({ version: x.active_version, title: x.snapshot.title })),
    };
  }
  async review(
    actor: string,
    version: string,
    action: "approve" | "revoke" | "sync",
  ) {
    if (action === "revoke") {
      return this.db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          { source_id: string }[]
        >`UPDATE agent_documents SET active_version=NULL,changed_at=now() WHERE active_version=${version} RETURNING source_id`;
        if (rows[0])
          await tx.$executeRaw`INSERT INTO agent_review_events(actor,action,source_id,version,snapshot) VALUES (${actor}::uuid,'revoke',${rows[0].source_id},${version},'{}')`;
        return { revoked: !!rows.length };
      });
    }
    const d = (await this.published()).find((x) => x.version === version);
    if (!d) throw new ConflictException("Phiên bản đã thay đổi hoặc bị ẩn");
    const ps = chunks(d);
    if (
      ps.some(
        (p) =>
          p.scope === "policy" &&
          shippingFee.test(folded(p.text)) &&
          /\d/.test(p.text) &&
          p.text !== shippingCopy(),
      )
    )
      throw new ConflictException("Điều khoản phí giao khác checkout");
    if (!ps.length) throw new ConflictException("Nội dung không đủ điều kiện");
    await this.db.$transaction(async (tx) => {
      const source = d.sourceId;
      await tx.$executeRaw`INSERT INTO agent_documents(source_id) VALUES(${source}) ON CONFLICT DO NOTHING`;
      const [row] = await tx.$queryRaw<
        { active_version: string }[]
      >`SELECT active_version FROM agent_documents WHERE source_id=${source} FOR UPDATE`;
      if (action === "sync" && row.active_version !== version)
        throw new ConflictException("Chưa duyệt phiên bản này");
      await tx.$executeRaw`INSERT INTO agent_versions(version,source_id,snapshot) VALUES(${version},${source},${JSON.stringify(d)}::jsonb) ON CONFLICT DO NOTHING`;
      const records = ps.map((p) => ({
        section: p.sectionId,
        parent: p.parent,
        scope: p.scope,
        heading: p.headingPath,
        body: p.text,
      }));
      await tx.$executeRaw`INSERT INTO agent_chunks(version,section_id,parent_id,scope,heading_path,content) SELECT ${version},section,parent,scope,heading,body FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) t(section text,parent text,scope text,heading jsonb,body text) ON CONFLICT DO NOTHING`;
      if (action === "approve")
        await tx.$executeRaw`UPDATE agent_documents SET active_version=${version},changed_at=now() WHERE source_id=${source}`;
      await tx.$executeRaw`INSERT INTO agent_review_events(actor,action,source_id,version,snapshot) VALUES(${actor}::uuid,${action},${source},${version},${JSON.stringify({ previous: row.active_version })}::jsonb)`;
    });
    const indexed = await this.index.sync(ps).then(
      () => true,
      () => false,
    );
    return { version, attemptCompleted: indexed };
  }
  async shippingPreview() {
    const { pages, faqs } = await this.content.policySnapshot([
      "chinh-sach-giao-hang",
    ]);
    const matches = faqs.filter(
      (f) =>
        f.question ===
        "Phí vận chuyển toàn quốc và chính sách Freeship tính như thế nào?",
    );
    if (pages.length !== 1 || matches.length !== 1)
      throw new NotFoundException();
    const page = pages[0],
      faq = matches[0];
    const before = { page, faq };
    return {
      before,
      version: hash(before),
      next: {
        page: shippingPatch(page.content, "page"),
        faq: shippingPatch(faq.answer, "faq"),
      },
      rule: shippingCopy(),
    };
  }
  async shipping(actor: string, expected: string) {
    const { version, before, next } = await this.shippingPreview();
    if (expected !== version || !next.page || !next.faq)
      throw new ConflictException("Nguồn đã đổi, cần xem lại");
    const { page, faq } = before;
    if (next.page === page.content && next.faq === faq.answer)
      return { changed: false };
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO agent_review_events(actor,action,source_id,version,snapshot) VALUES(${actor}::uuid,'shipping','checkout',${version},${JSON.stringify(before)}::jsonb)`;
      const a = await tx.page.updateMany({
        where: {
          id: page.id,
          updatedAt: page.updatedAt,
          isPublished: true,
          content: page.content,
        },
        data: { content: next.page! },
      });
      const b = await tx.faq.updateMany({
        where: {
          id: faq.id,
          updatedAt: faq.updatedAt,
          isActive: true,
          answer: faq.answer,
        },
        data: { answer: next.faq! },
      });
      if (a.count !== 1 || b.count !== 1) throw new ConflictException();
    });
    const after = await this.shippingPreview();
    if (
      after.before.page.content !== next.page ||
      after.before.faq.answer !== next.faq
    )
      throw new ConflictException();
    return { changed: true, version: after.version };
  }
}
