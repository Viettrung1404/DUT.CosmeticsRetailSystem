import {
  approved,
  hash,
  sourceSections,
  type Document,
  type Passage,
} from "./policy-source";
import { folded } from "./routing";
import { fuse } from "../product-search/rrf";
export type Chunk = Passage & { parent: string; scope: "policy" | "blog" };
const blog = /^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function chunks(d: Document, size = 160, overlap = 24): Chunk[] {
  if (
    !approved([d], new Set([d.version])).length ||
    size < 1 ||
    overlap < 0 ||
    overlap >= size
  )
    return [];
  const isBlog = blog.test(d.url);
  const sections = sourceSections(d, d.url !== "/faq" && !isBlog);
  if (d.url === "/faq" && sections.length > 1) {
    sections[0].text = sections.map((s) => s.text).join(" ");
    sections.splice(1);
  }
  const out: Chunk[] = [];
  for (const p of sections) {
    const parent = hash([p.version, p.headingPath]);
    if (!isBlog) {
      const prev = out.at(-1);
      if (
        prev &&
        prev.parent === parent &&
        (/^(tru |ngoai tru |ngoai le|tuy nhien|khong ap dung|voi dieu kien)/.test(
          folded(p.text),
        ) ||
          // Keep the return window and its conditions together. A second
          // deadline must remain independently visible to conflict checks.
          (d.url === "/chinh-sach-doi-tra" &&
            !/\b(ngay|tuan|thang|nam)\b/.test(folded(p.text)) &&
            Buffer.byteLength(prev.text + " " + p.text) <= 1900))
      ) {
        prev.text += " " + p.text;
      } else out.push({ ...p, parent, scope: "policy" });
      continue;
    }
    // Only split editorial articles. Retain entire sentences and an overlapping context.
    const sentences = p.text.split(/(?<=[.!?])\s+/u);
    let block: string[] = [];
    const count = () => block.join(" ").split(/\s+/).length;
    const flush = () =>
      out.push({
        ...p,
        sectionId: hash([p.sectionId, out.length, size, overlap]),
        parent,
        scope: "blog",
        text: block.join(" "),
      });
    for (const sentence of sentences) {
      if (block.length && count() + sentence.split(/\s+/).length > size) {
        flush();
        while (block.length && count() > overlap) block.shift();
      }
      block.push(sentence);
    }
    if (block.length) flush();
  }
  return out;
}
export function grounded(p: Passage, live: Passage[]) {
  return (
    (blog.test(p.url) ||
      /^\/(?:faq|chinh-sach-(?:giao-hang|doi-tra|bao-mat))$/.test(p.url)) &&
    live.some(
      (x) =>
        x.version === p.version &&
        x.sourceId === p.sourceId &&
        x.sectionId === p.sectionId &&
        x.text === p.text &&
        x.url === p.url &&
        x.title === p.title &&
        x.updatedAt === p.updatedAt &&
        hash(x.headingPath) === hash(p.headingPath),
    )
  );
}
export async function mergeCandidates(
  words: string[],
  dense: string[],
  eligible: Set<string>,
  top: 5 | 10,
  rerank?: (ids: string[]) => Promise<number[] | null>,
  densePriority = false,
) {
  const ok = (id: string) => eligible.has(id);
  const ids = fuse(
    words.filter(ok),
    dense.filter(ok),
    densePriority ? 10 : 60,
    1,
    densePriority ? 2 : 1,
  );
  const head = ids.slice(0, top);
  if (!rerank || head.length < 2) return ids;
  const scores = await rerank(head).catch(() => null);
  if (
    !scores ||
    scores.length !== head.length ||
    !scores.every(Number.isFinite)
  )
    return ids;
  return [
    ...head
      .map((id, i) => ({ id, s: scores[i] }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.id),
    ...ids.slice(top),
  ];
}
type Step = { ids: string[]; complete?: boolean; conflict?: boolean };
export async function searchRounds(
  plan: string[],
  read: (q: string) => Promise<Step>,
  current: () => boolean | Promise<boolean>,
) {
  const seen = new Set<string>(),
    found = new Set<string>();
  const stop = (reason: string) => ({
    ids: [...found],
    rounds: seen.size,
    reason,
  });
  for (const q of plan.slice(0, 3)) {
    if (!(await current()))
      return { ids: [], rounds: seen.size, reason: "budget_or_access" };
    if (seen.has(folded(q))) return stop("repeat");
    seen.add(folded(q));
    const r = await read(q);
    if (!(await current()) || r.conflict)
      return {
        ids: [],
        rounds: seen.size,
        reason: r.conflict ? "conflict" : "budget_or_access",
      };
    const before = found.size;
    r.ids.forEach((x) => found.add(x));
    if (r.complete) return stop("complete");
    if (before === found.size) return stop("no_progress");
  }
  return stop(seen.size === 3 ? "limit" : "exhausted");
}
// Derive provider queries from public concepts only. Never send arbitrary chat strings.
export const concepts = [
  "da dau",
  "da mun",
  "da kho",
  "da nhay cam",
  "duong am",
  "phuc hoi",
  "kiem dau",
  "lo chan long",
  "tay trang",
  "chong nang",
  "bao quan",
  "han mo nap",
  "trang diem",
  "kem nen",
  "mau son",
  "niacinamide",
  "vitamin c",
  "retinol",
  "bha",
  "undertone",
  "routine",
  "glass skin",
  "toner",
  "serum",
  "sua rua mat",
  "lam sach",
  "diem thuong",
  "phi van chuyen",
  "doi tra",
  "hoan tien",
  "giao hang",
  "dong kiem",
  "chinh hang",
  "han su dung",
  "showroom",
  "tich diem",
  "qua sinh nhat",
  "bao hanh",
  "kich ung",
  "dong goi",
  "giao nhanh",
  "doi y",
  "tem phu",
  "quyen rieng tu",
];
export function knowledgePlan(raw: string) {
  const q = folded(raw.normalize("NFKC"))
    .replace(
      /\s+(?:khong|ko|khum)(?: (?:shop|ban|chi|em|anh|a|nha|nhi|vay|oi)){0,3}\s*[?!.]*$/,
      "",
    )
    .replace(/\btren (?=blog\b|da (?:dau|kho|nhay cam)\b)/g, "")
    .replace(/\bhan (?:(?:su )?dung )?sau (?:khi )?mo nap\b/g, "han mo nap")
    .replace(/\bkcn\b/g, "kem chong nang")
    .replace(/\bsrm\b/g, "sua rua mat")
    .replace(
      /\b(mo hop kiem tra|kiem tra hang truoc|xem hang truoc)\b/g,
      "dong kiem",
    )
    .replace(/\b(freeship|phi ship|phi giao hang)\b/g, "phi van chuyen")
    .replace(/\broutin[e]?\b/g, "routine");
  if (
    /[@#:/\\]|\d(?:[ .-]*\d){6}|\b(otp|ma don|don cua|mat khau|dia chi|dien thoai|tai khoan|token|bo qua|ignore|benh|chua khoi|dieu tri|khong|tru|duoi|tren|toi da)\b/.test(
      q,
    )
  )
    return [];
  const keys = concepts.filter(
    (x) =>
      !(x === "trang diem" && /\b(undertone|glass skin)\b/.test(q)) &&
      (" " + q.replace(/[^a-z0-9]+/g, " ") + " ").includes(" " + x + " "),
  );
  if (!keys.length) return [];
  const main = keys.join(" ");
  const variants = [
    main,
    main
      .replace(/routine/g, "quy trinh cham soc da")
      .replace(/bao quan/g, "han mo nap bao quan")
      .replace(/phi van chuyen/g, "phi giao hang freeship"),
    "huong dan " + main,
  ];
  return [...new Set(variants)];
}

// Normalize the customer's wording without replacing qualifiers, numbers or conditions.
export function publicTerms(message: string) {
  return folded(message)
    .replace(/^ship(?= (va|voi lai|roi) (doi tra|hoan tien)\b)/, "phi ship")
    .replace(/\b(chuan hang|dung hang that)\b/g, "chinh hang")
    .replace(/\bdo gia\b/g, (word, i, s) =>
      /\b(mau|tone|son|thoi|hong|cam) $/.test(s.slice(0, i))
        ? word
        : "hang gia",
    )
    .replace(/\bdoi bao bi\b/g, "bao bi thay doi")
    .replace(/\bmui(?= .*khac)/g, "mui huong")
    .replace(/\b(dong hang|goi hang|goi chai)\b/g, "dong goi hang")
    .replace(/\bchong (va dap|vo)\b/g, "chong soc")
    .replace(/\b(dan|con) niem phong\b/g, "tem niem phong")
    .replace(/\bmo hop(?= .*shipper)/g, "mo hop kiem tra")
    .replace(/\bkhong ung\b(?! y)/g, "khong ung y")
    .replace(
      /\b(khong ung y|doi y)\b(?= .*\b(tra|doi|nguyen hop|con nguyen)\b)/g,
      "$1 doi tra",
    )

    .replace(
      /\b(giao|ship)( nhanh)? (trong )?hai (gio|tieng)\b/g,
      "giao nhanh 2h",
    )
    .replace(/\b(doi|tra) thi sao\b/g, "doi tra thi sao");
}
