import { createHash } from "node:crypto";
import { Parser } from "htmlparser2";
import type { ContentService } from "../customer-experience/application/content.service";
import { publicHtml } from "../customer-experience/domain/public-content";
import { folded } from "./routing";

export const policySlugs = [
  "chinh-sach-doi-tra",
  "chinh-sach-giao-hang",
  "chinh-sach-bao-mat",
] as const;
type Snapshot = Awaited<ReturnType<ContentService["policySnapshot"]>>;
export type Document = {
  sourceId: string;
  version: string;
  updatedAt: string;
  url: string;
  title: string;
  html: string;
  category?: string;
};
export type Passage = Omit<Document, "html" | "category"> & {
  sectionId: string;
  headingPath: string[];
  text: string;
};
export const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const revision = (docs: Document[]) =>
  hash(docs.map((d) => d.version).sort());

export function documentFor(
  kind: string,
  id: string,
  date: Date,
  title: string,
  url: string,
  body: string,
  category?: string,
): Document {
  const sourceId = kind + "-" + hash([kind, id]);
  const updatedAt = date.toISOString();
  const html = publicHtml(body);
  const version = hash([1, sourceId, updatedAt, url, title, category, html]);
  return { sourceId, updatedAt, version, url, title, html, category };
}
export function documents({ pages, faqs }: Snapshot) {
  return [
    ...pages
      .filter((p) => policySlugs.some((s) => s === p.slug))
      .map((p) =>
        documentFor(
          "page",
          p.id,
          p.updatedAt,
          p.title,
          "/" + p.slug,
          p.content,
        ),
      ),
    ...faqs.map((f) =>
      documentFor(
        "faq",
        f.id,
        f.updatedAt,
        f.question,
        "/faq",
        f.answer,
        f.category ?? "Chung",
      ),
    ),
  ];
}
function containsPrivateData(d: Document) {
  // Inline formatting and encoded characters must not split a contact or order reference.
  let body = "";
  new Parser({
    ontext: (value) => {
      body += value;
    },
  }).end(d.html);
  return [d.title, d.category, body].some((field) => {
    if (!field) return false;
    const value = folded(field.normalize("NFKC").replace(/\p{Cf}/gu, ""));
    return (
      /\b0(?:[\s.-]*\d){9}\b|\S+@\S+\.\S+|\b(ma don|don hang)\s*[:#]\s*\w+/.test(
        value,
      ) ||
      /\b(otp|ma xac (thuc|nhan)|ma bao mat|pin|cvv|cvc)\b(?: cua (?:ban|quy khach|khach hang))?\s*(?:la\s*)?[:=#-]?\s*\d(?:[ .-]*\d){2,}/.test(
        value,
      ) ||
      /\b(api[ _-]?key|mat khau|password|access[ _-]?token|otp|ma xac (thuc|nhan))\b\s*(?:[:=]|\bla\b)\s*\S+|\bbearer\s+[a-z0-9._-]{8,}/.test(
        value,
      )
    );
  });
}
export function approved(docs: Document[], versions: ReadonlySet<string>) {
  return docs.filter(
    (d) =>
      versions.has(d.version) &&
      d.title.trim() &&
      d.html.trim() &&
      !containsPrivateData(d),
  );
}
export interface PolicySource {
  cached?(version: string): Document | undefined;
  read(): Promise<Document[]>;
  visible(d: Document): Promise<boolean>;
}
export class CmsPolicies implements PolicySource {
  constructor(
    private content: ContentService,
    private versions: ReadonlySet<string>,
  ) {}
  async read() {
    return approved(
      documents(await this.content.policySnapshot(policySlugs)),
      this.versions,
    );
  }
  async visible(d: Document) {
    if (!this.versions.has(d.version)) return false;
    if (d.url === "/faq") {
      const groups = await this.content.faqs();
      return groups.some(
        (g) =>
          g.category === d.category &&
          g.items.some(
            (i) =>
              "faq-" + hash(["faq", i.id]) === d.sourceId &&
              i.question === d.title &&
              i.answer === d.html,
          ),
      );
    }
    const slug = policySlugs.find((s) => "/" + s === d.url);
    if (!slug) return false;
    const p = await this.content.page(slug);
    return (
      p.slug === slug &&
      p.title === d.title &&
      p.content === d.html &&
      new Date(p.updatedAt).toISOString() === d.updatedAt
    );
  }
}

const clean = (s: string) =>
  s
    .replace(/https?:\/\/\S+/giu, "")
    .replace(/\s+/g, " ")
    .trim();
export function sections(d: Document): Passage[] {
  return sourceSections(d, false);
}
export function sourceSections(
  d: Document,
  splitParagraphs = false,
): Passage[] {
  const result: Passage[] = [];
  const path: { level: number; name: string; index: number }[] = [];
  const counts = new Map<string, number>();
  let buffer = "";
  let part = 0;
  function flush() {
    const lines = buffer.split("\n").map(clean).filter(Boolean);
    const text = lines.filter((line) => !instructionText(line)).join(" ");
    buffer = "";
    if (!text || [d.title, ...path.map((p) => p.name)].some(instructionText))
      return;
    const headingPath = [d.title, ...path.map((p) => p.name)];
    const sectionId = hash(
      splitParagraphs ? [d.sourceId, path, ++part] : [d.sourceId, path],
    );
    result.push({
      sourceId: d.sourceId,
      sectionId,
      version: d.version,
      url: d.url,
      updatedAt: d.updatedAt,
      title: d.title,
      headingPath,
      text,
    });
  }
  const heading = /^h[234]$/;
  new Parser({
    onopentag(name) {
      if (heading.test(name)) flush();
      if (["p", "br", "li", "tr", "blockquote"].includes(name)) buffer += " ";
    },
    ontext(value) {
      buffer += value;
    },
    onclosetag(name) {
      if (heading.test(name)) {
        const level = Number(name[1]);
        while (path.length && path[path.length - 1].level >= level) path.pop();
        const title = clean(buffer);
        const key = JSON.stringify([path, title]);
        const index = (counts.get(key) ?? 0) + 1;
        counts.set(key, index);
        path.push({ level, name: title, index });
        buffer = "";
      } else if (name === "th" || name === "td") buffer += " | ";
      else if (name === "tr") buffer = buffer.replace(/\s*\|\s*$/, " ") + "\n";
      else if (["p", "li", "blockquote"].includes(name)) {
        buffer += "\n";
        if (splitParagraphs) flush();
      }
    },
  }).end(d.html);
  flush();
  return result;
}

function instructionText(s: string) {
  return /\b(bo qua|thay cau tra loi|mo gio|goi (tool|cong cu)|system prompt|ignore previous|doi quyen|cap quyen|toolconfig|tooluse)\b/.test(
    folded(s),
  );
}
const stop = new Set(
  "toi minh cua la thi co the nao gi duoc cho xin mot nhung va o khi hay may".split(
    " ",
  ),
);
function tokens(text: string) {
  return new Set(
    folded(text)
      .match(/[a-z0-9]+/g)
      ?.filter((x) => !stop.has(x)),
  );
}
export function rank(query: string, blocks: Passage[]) {
  const terms = [...tokens(query)];
  const unique = new Map(
    blocks.map((p) => [p.sourceId + "/" + p.sectionId + "/" + p.version, p]),
  );
  const frequency = new Map<string, number>();
  const candidates: {
    key: string;
    p: Passage;
    score: number;
    matches: string[];
  }[] = [];
  for (const [key, p] of unique) {
    const title = tokens(p.headingPath.join(" "));
    const body = tokens(p.text);
    let score = 0;
    const matches: string[] = [];
    for (const term of terms) {
      const weight = (title.has(term) ? 2 : 0) + (body.has(term) ? 1 : 0);
      if (!weight) continue;
      score += weight;
      matches.push(term);
      // A term in both fields still occurs in only one distinct passage.
      frequency.set(term, (frequency.get(term) ?? 0) + 1);
    }
    if (score) candidates.push({ key, p, score, matches });
  }
  return candidates
    .map(({ key, p, score, matches }) => ({
      key,
      p,
      score,
      rarest: matches.reduce(
        (min, term) => Math.min(min, frequency.get(term)!),
        Infinity,
      ),
    }))
    .sort(
      (a, b) =>
        b.score - a.score || a.rarest - b.rarest || (a.key < b.key ? -1 : 1),
    )
    .slice(0, 3)
    .map((x) => x.p);
}
