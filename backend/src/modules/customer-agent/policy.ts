import { isDeepStrictEqual } from "node:util";
import { folded, timed } from "./routing";
import {
  rank,
  hash,
  sourceSections,
  revision,
  type Passage,
  type PolicySource,
} from "./policy-source";
import {
  publishedRank,
  verifyPublished,
  type RagTrace,
} from "./published-policy";

type Quote = Pick<Passage, "sourceId" | "sectionId" | "version" | "text">;
export interface ExplanationInput {
  question: string;
  instruction: string;
  evidence: Quote[];
}
export type Explain = (input: ExplanationInput) => Promise<unknown>;
export type ScopedExplain = (
  input: ExplanationInput,
  current: () => Promise<boolean>,
) => Promise<unknown>;
export function unverified() {
  return {
    kind: "policy",
    abstain: true,
    text: "Mình chưa xác minh được thông tin này. Bạn có thể mở Trợ giúp.",
    action: "open_help",
    claims: [] as { text: string; citationIndexes: number[] }[],
    citations: [] as Passage[],
  };
}
const quote = ({ sourceId, sectionId, version, text }: Passage): Quote => ({
  sourceId,
  sectionId,
  version,
  text,
});

// A lexical match is only a candidate. Require the requested field and its
// qualifiers in a complete passage. Unrecognised questions fail closed.
type Rule = { question: RegExp; topic: RegExp; requires: RegExp[] };
const rules: Rule[] = [
  {
    question: /\bdiem\b.*\b(han|bao lau)|\bhan\b.*\bdiem\b/,
    topic: /diem/,
    requires: [/diem het han/, /\d+ (ngay|thang|nam)/, /tu (ngay|luc)/],
  },
  {
    question: /\b(tich diem|diem tich|mua.*diem|diem.*bao nhieu tien)\b/,
    topic: /diem/,
    requires: [/\d[\d.,]* dong/, /(mot|\d+) diem/, /mua|tich/],
  },
  {
    question: /\b(doi dia chi|doi noi|sua.*dia chi)\b/,
    topic: /dia chi/,
    requires: [/sua|doi/, /trang/, /trang thai/],
  },
  {
    question: /\b(doi tra|doi hang|niem phong|han doi|doi san pham)\b/,
    topic: /doi (tra|hang|san pham)|niem phong/,
    requires: [
      /doi/,
      /(chua mo|con nguyen|con) niem phong/,
      /\d+ ngay/,
      /tu (ngay |khi )?nhan/,
      /(kem|co|trinh) hoa don/,
    ],
  },
  {
    question: /\b(huy don)\b/,
    topic: /huy don/,
    requires: [/huy don/, /trang chi tiet/, /khi/],
  },
  {
    question: /\b(tien hoan|hoan tien)\b/,
    topic: /hoan/,
    requires: [/tai khoan/, /ngay lam viec/, /duyet/],
  },
  {
    question: /\b(vo khi|bi vo|hang vo)\b/,
    topic: /\bvo\b/,
    requires: [/anh/, /gio/, /nhan/],
  },
  {
    question: /\b(voucher|ma giam gia)\b/,
    topic: /ma giam gia/,
    requires: [/ma giam gia/, /toi da|het han/],
  },
  {
    question: /\b(cod|nhan hang roi tra tien)\b/,
    topic: /\bcod\b/,
    requires: [/dong/, /thanh toan/],
  },
  {
    question: /\b(quay|giu don|lay.*cua hang)\b/,
    topic: /cua hang|quay/,
    requires: [/gio/, /trinh/],
  },
  {
    question: /\b(phi ship|phi giao|phi van chuyen)\b/,
    topic: /phi/,
    requires: [/phi/, /\d[\d.,]* dong/, /tieu chuan/],
  },
  {
    question: /\b(chinh sach bao mat)\b/,
    topic: /bao mat/,
    requires: [/du lieu|thong tin/],
  },
  {
    question: /\b(chinh sach giao hang)\b/,
    topic: /giao hang/,
    requires: [/giao hang/, /\d+ (gio|ngay)/],
  },
];
function support(question: string, all: Passage[], top: Passage[]) {
  const q = folded(question);
  const rule = rules.find((r) => r.question.test(q));
  if (!rule) return [];
  // Product scope selects comparable provisions. A proposed answer (e.g. a
  // duration) must never exclude a conflicting provision from that comparison.
  const products = q.match(/\b(serum|son moi)\b/g) ?? [];
  const qualifier =
    /\b(vip|da mo|chua mo|hoa toc|quoc te|nhan doi|gap doi|mien phi|khuyen mai|khong can|khong co|sinh nhat|ngoai le|doi diem|tang diem|het han|\d[\d.,]* (?:ngay|thang|gio|dong|nam))\b/g;
  const requested = q.match(qualifier) ?? [];
  const relevant = all.filter((p) => {
    const body = folded(p.text);
    const context = folded(p.headingPath.join(" ")) + " " + body;
    if (
      !rule.topic.test(context) ||
      !products.every((g) => context.includes(g))
    )
      return false;
    if (/\bthanh vien\b/.test(q) && !context.includes("thanh vien"))
      return false;
    // A shared page title also labels unrelated contact or address sections.
    // Keep partial terms, exceptions and prohibitions for the conflict check.
    return (
      rule.topic.test(body) ||
      rule.requires.some((r) => r.test(body)) ||
      /\b(khong|tru|ngoai le|chi ap dung|mien|cam)\b/.test(body)
    );
  });
  // Even an identical number can refer to a different start date or exception.
  const values = new Set(relevant.map((p) => p.text.normalize("NFC")));
  if (values.size > 1) return [];
  const hit = top.find((p) => {
    if (
      !relevant.includes(p) ||
      !p.sourceId ||
      !p.version ||
      !p.title.trim() ||
      !p.url ||
      !Number.isFinite(Date.parse(p.updatedAt))
    )
      return false;
    // Only the body can substantiate a condition mentioned in a question or FAQ title.
    const body = folded(p.text);
    const evidence = new Set(body.match(qualifier));
    return (
      requested.every((word) => evidence.has(word)) &&
      rule.requires.every((r) => r.test(body))
    );
  });
  return hit ? [hit] : [];
}

export class PolicySearch {
  enabled = true;
  constructor(
    private source: PolicySource,
    protected explain?: Explain,
    private timeout?: number,
    private published = false,
    readonly verificationMs = 1000,
    private observe?: (trace: RagTrace) => void,
  ) {}
  split?: (doc: Parameters<typeof sourceSections>[0]) => Passage[];
  private passages(doc: Parameters<typeof sourceSections>[0]) {
    return this.split?.(doc) ?? sourceSections(doc, this.published);
  }
  prefer?: (question: string, all: Passage[]) => Promise<string[]>;
  // Invalidate pre-verification receipts on replay, even with unchanged CMS.
  private mark(docs: Parameters<typeof revision>[0]) {
    const snapshot = revision(docs);
    return this.published
      ? hash([this.split ? "managed-rag-v1" : "published-rag-v3", snapshot])
      : snapshot;
  }
  async current(mark: string, citations: Passage[]) {
    if (!this.enabled || !citations.length) return false;
    // Cached documents supply text only. The final live snapshot must include
    // every cited version, even if the caller presents a valid mark for another set.
    const cached = citations.map((c) => this.source.cached?.(c.version));
    const docs = cached.every(Boolean) ? cached : await this.source.read();
    const selected = new Set<Parameters<typeof sourceSections>[0]>();
    for (const citation of citations) {
      const d = docs.find(
        (doc) =>
          doc?.sourceId === citation.sourceId &&
          doc.version === citation.version,
      );
      if (!d || !this.passages(d).some((p) => isDeepStrictEqual(p, citation)))
        return false;
      selected.add(d);
    }
    if (
      !(
        await Promise.all([...selected].map((d) => this.source.visible(d)))
      ).every(Boolean)
    )
      return false;
    // A withdrawal during the public read must also invalidate the receipt.
    const latest = await this.source.read();
    return (
      this.enabled &&
      this.mark(latest) === mark &&
      [...selected].every((d) =>
        latest.some(
          (l) => l.sourceId === d.sourceId && l.version === d.version,
        ),
      )
    );
  }
  async retrieve(question: string) {
    const docs = await this.source.read();
    const all = docs.flatMap((d) => this.passages(d));
    const top = this.published
      ? publishedRank(
          question,
          all,
          await this.prefer?.(question, all).catch(() => []),
        )
      : rank(question, all);
    return { all, top, mark: this.mark(docs) };
  }
  async answer(
    question: string,
    { all, top, mark }: Awaited<ReturnType<PolicySearch["retrieve"]>>,
    scoped?: ScopedExplain | null,
    defaultTimeoutMs?: number,
  ) {
    const checked = this.published
      ? verifyPublished(question, all, top)
      : undefined;
    if (checked && this.observe) {
      try {
        this.observe(checked.trace);
      } catch {
        /* Telemetry is optional. */
      }
    }
    const citations = checked?.citations ?? support(question, all, top);
    if (!citations.length || !this.enabled) return unverified();
    const evidence = citations.map(quote);
    const explain: Explain | undefined =
      scoped === undefined
        ? this.explain
        : scoped
          ? (input) => scoped(input, () => this.current(mark, citations))
          : undefined;
    if (explain) {
      if (!(await this.current(mark, citations))) return unverified();
      const output = await timed(
        () =>
          explain({
            question,
            instruction: "Chỉ trả các trích đoạn nguyên văn được cung cấp.",
            evidence: citations.map(quote),
          }),
        this.timeout ?? defaultTimeoutMs ?? 1000,
      );
      if (!isDeepStrictEqual(output, evidence)) return unverified();
    }
    const claims = evidence.map(({ text }, index) => ({
      text,
      citationIndexes: [index],
    }));
    return {
      kind: "policy",
      abstain: false,
      claims,
      citations,
      text: claims.map((c) => c.text).join("\n"),
      mark,
    };
  }
  async search(
    question: string,
    scoped?: ScopedExplain | null,
    defaultTimeoutMs?: number,
  ) {
    try {
      if (this.enabled)
        return await this.answer(
          question,
          await this.retrieve(question),
          scoped,
          defaultTimeoutMs,
        );
    } catch {
      /* Unavailable source or invalid explanation */
    }
    return unverified();
  }
}
