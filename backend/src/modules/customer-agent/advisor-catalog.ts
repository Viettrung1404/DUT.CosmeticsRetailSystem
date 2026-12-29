import type { ProductResponseDto } from "../products/presentation/dtos/product-response.dto";
import type { PublicCatalogService } from "../products/application/services/public-catalog.service";
import type { PrismaClient } from "@prisma/client";
import {
  clean,
  productTerm,
  contains,
  type Filters,
  type Dictionary,
} from "./advisor-language";
import { parseDocument, DomUtils } from "htmlparser2";
import { randomUUID } from "node:crypto";

export type Option = {
  id: string;
  label: string;
  attributes: { name: string; value: string }[];
  priceVnd: number;
  ml?: number;
};
export type Entry = {
  id: string;
  name: string;
  slug: string;
  brand: string;
  category: string;
  image?: string;
  tags: string[];
  ingredients: string[];
  how: string;
  specs: string;
  about: string;
  created: number;
  relevance?: number;
  sold: number;
  rating: number;
  variants: Option[];
};
export type Source = {
  titles?(): Promise<{ id: string; name: string; brand?: string }[]>;
  dictionary(): Promise<Dictionary>;
  products(f: Filters, ids?: string[]): Promise<Entry[]>;
};
const text = (s?: string | null) =>
  s
    ?.replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 700) || "";
// A dedicated field wins. Imported pages also use a headed HTML section.
function usageSection(html: string | null | undefined) {
  if (!html || !/<(?:h[1-6]|strong|b|p)\b/i.test(html)) return "";
  const heading = (name: string) => /^(h[1-6]|strong|b)$/.test(name);
  // Preserve the boundary between list items and steps separated by a break.
  const doc = parseDocument(
    html.replace(/<(?:br\s*\/?|\/li|\/p)>/gi, (m) => " " + m + " "),
  );
  const title = DomUtils.findOne(
    (n) =>
      (n.name === "p" &&
        /^(huong dan (su dung|dung)|cach (su dung|dung))\s*:?$/.test(
          clean(DomUtils.innerText(n)),
        )) ||
      (heading(n.name) &&
        /^(huong dan (su dung|dung)|cach (su dung|dung))\b/.test(
          clean(DomUtils.innerText(n)),
        )),
    doc.children,
  );
  if (title && heading(title.name)) {
    const inline =
      /^(?:hướng dẫn (?:sử dụng|dùng)|cách (?:sử dụng|dùng))\s*:\s*(\S.+)$/iu.exec(
        text(DomUtils.innerText(title)),
      );
    if (inline) return inline[1];
  }
  const lines: string[] = [];
  if (!title) {
    const inline = DomUtils.findOne(
      (n) =>
        n.name === "p" &&
        /^(?:hướng dẫn (?:sử dụng|dùng)|cách (?:sử dụng|dùng))\s*:\s*\S/iu.test(
          text(DomUtils.innerText(n)),
        ),
      doc.children,
    );
    return inline
      ? text(DomUtils.innerText(inline)).replace(/^[^:]+:\s*/u, "")
      : "";
  }
  const label = (s: string) =>
    /^(thanh phan|bao quan|luu y|xuat xu|thuong hieu|thong tin|cong dung|dac diem|han su dung)\b/.test(
      clean(s),
    );
  // A bold heading can be a sibling of the whole section, or inside its first paragraph.
  let cursor: typeof title | null = title;
  for (let depth = 0; cursor && depth < 4; depth++) {
    for (let n = cursor.next; n; n = n.next) {
      if (
        "name" in n &&
        (/^h[1-6]$/.test(n.name) ||
          ["script", "style", "iframe"].includes(n.name))
      )
        return text(lines.join(" "));
      const line = text(DomUtils.innerText(n));
      if (label(line)) return text(lines.join(" "));
      if (line) lines.push(line);
    }
    const parent: ReturnType<
      typeof parseDocument
    >["children"][number]["parent"] = cursor.parent;
    if (
      !parent ||
      !("name" in parent) ||
      !/^(p|span|strong|b)$/.test(parent.name)
    )
      break;
    cursor = parent;
  }
  return text(lines.join(" "));
}
export function projectEntry(
  p: ProductResponseDto,
  verified: symbol,
  detail = true,
): Entry {
  const variants: Option[] = [];
  for (const v of p.variants) {
    if (
      !v.isActive ||
      !v.id ||
      v[verified] !== true ||
      v.effectivePrice == null ||
      !Number.isSafeInteger(v.effectivePrice) ||
      v.effectivePrice < 0
    )
      continue;
    const attributes = [p.option1Name, p.option2Name, p.option3Name].flatMap(
      (name, i) => {
        const value = [v.option1Value, v.option2Value, v.option3Value][
          i
        ]?.trim();
        return name && value ? [{ name, value }] : [];
      },
    );
    // The importer sometimes places a volume in a field labelled "Màu sắc".
    // Only trust a standalone value, and reject conflicting or composite quantities.
    const vol = attributes.filter((a) => /\d\s*ml\b/i.test(a.value));
    const ml =
      vol.length === 1
        ? vol[0].value.match(/^([1-9]\d{0,4})\s*ml$/i)?.[1]
        : undefined;
    variants.push({
      id: v.id,
      label: attributes.map((a) => a.value).join(" · ") || "Tiêu chuẩn",
      attributes,
      priceVnd: v.effectivePrice,
      ...(ml ? { ml: Number(ml) } : {}),
    });
  }
  const how = text(p.howToUse) || (detail ? usageSection(p.description) : "");
  // Suppress cross-brand copy in guidance until the product owner corrects it.
  const conflicts = Array.from(
    how.matchAll(
      /(?:lượng|dùng|thoa) (?:nước cân bằng|kem dưỡng|serum|toner|dầu gội) ([A-Z][a-z]{3,})\b/gu,
    ),
  ).some((m) => !contains(clean([p.name, p.brandName].join(" ")), clean(m[1])));
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    brand: p.brandName ?? "",
    category: p.categoryName ?? "",
    image: p.primaryImage?.startsWith("https://") ? p.primaryImage : undefined,
    tags: p.tags ?? [],
    ingredients: p.ingredients?.map((i) => i.ingredientName) ?? [],
    about: text(p.shortDescription || p.description),
    how: conflicts ? "" : how,
    specs: Object.entries(p.specifications || {})
      .filter(
        ([, value]) => typeof value === "string" || typeof value === "number",
      )
      .slice(0, 8)
      .map(([key, value]) => text(key) + " · " + text(String(value)))
      .join(". "),
    created: p.createdAt ? new Date(p.createdAt).getTime() : 0,
    sold: p.totalSold,
    rating: Number(p.avgRating),
    variants,
  };
}
export class StorefrontSource implements Source {
  constructor(
    private service: PublicCatalogService,
    private db: PrismaClient,
    private verified: symbol,
    private mode: "off" | "shadow" | "serve" = "off",
    private observe: (event: object) => void = () => {},
  ) {}
  private cache?: { until: number; value: Dictionary };
  private titleCache?: {
    until: number;
    rows: { id: string; name: string; brand?: string }[];
  };
  async titles() {
    if (this.titleCache && this.titleCache.until > Date.now())
      return this.titleCache.rows;
    const rows = await this.db.product.findMany({
      where: { isActive: true },
      select: { id: true, name: true, brand: { select: { name: true } } },
      orderBy: { id: "asc" },
      take: 5001,
    });
    // Do not resolve a supposedly unique name from a truncated title list.
    this.titleCache = {
      until: Date.now() + 60000,
      rows:
        rows.length > 5000
          ? []
          : rows.map(({ id, name, brand }) => ({
              id,
              name,
              brand: brand?.name,
            })),
    };
    return this.titleCache.rows;
  }
  async dictionary() {
    if (this.cache && this.cache.until > Date.now()) return this.cache.value;
    const { categories, brands } = await this.service.facets();
    const value = {
      categories: categories.map((x) => x.name),
      brands: brands.map((x) => x.name),
    };
    this.cache = { until: Date.now() + 60000, value };
    return value;
  }
  async products(f: Filters, ids?: string[]): Promise<Entry[]> {
    // A term may also be a free-text product line. Only forward an exact public concept.
    const term =
      f.term && !f.avoid?.includes(f.term) && productTerm(f.term) === f.term
        ? f.term
        : undefined;
    const query = [...(f.cats ?? []), f.brand, ...(f.needs ?? []), term]
      .filter(Boolean)
      .join(" ");
    if (!ids && !f.sort && this.mode !== "off" && query) {
      try {
        const result = await this.service.advisorCandidates(query);
        if (result?.ids.length) {
          const candidates = result.ids.slice(0, 100);
          const rows = ranked(await this.products(f, candidates), f).sort(
            (a, b) => candidates.indexOf(a.id) - candidates.indexOf(b.id),
          );
          this.observe({
            stage: "products",
            lexical: result.lexical,
            dense: result.dense,
            candidates: candidates.length,
            eligible: rows.length,
          });
          if (this.mode === "serve" && rows.length >= (f.limit ?? 3)) {
            const preserve = () =>
              rows.map((p, relevance) => ({ ...p, relevance }));
            // A secondary ranker cannot change the set verified against the catalog.
            try {
              const selected = await this.service.advisorOrder(
                rows.map((p) => ({
                  id: p.id,
                  category_id: p.category,
                  effective_price: p.variants[0].priceVnd,
                  context: [p.name, p.brand, ...p.tags, ...p.ingredients].join(
                    " ",
                  ),
                })),
                result,
              );
              const allowed = new Map(rows.map((p) => [p.id, p]));
              const ids = selected.map((p) => p.id);
              if (
                ids.length !== rows.length ||
                new Set(ids).size !== rows.length ||
                ids.some((id) => !allowed.has(id))
              ) {
                this.observe({
                  stage: "products",
                  fallback: "invalid_ranking",
                });
                return preserve();
              }
              return ids.map((id, relevance) => ({
                ...allowed.get(id)!,
                relevance,
              }));
            } catch {
              this.observe({
                stage: "products",
                fallback: "ranking_unavailable",
              });
              return preserve();
            }
          }
        }
        this.observe({ stage: "products", fallback: "insufficient_or_shadow" });
      } catch {
        this.observe({ stage: "products", fallback: "unavailable" });
      }
    }
    // Keep candidate selection cheap. Visibility, prices and active variants come from PublicCatalogService.
    const list =
      ids ??
      (
        await this.db.product.findMany({
          where: {
            isActive: true,
            ...(f.cats?.length ? { category: { name: { in: f.cats } } } : {}),
            ...(f.brand ? { brand: { name: f.brand } } : {}),
          },
          select: { id: true },
        })
      ).map((x) => x.id);
    if (!list.length) return [];
    const out: Entry[] = [];
    for (let start = 0; start < list.length; start += 400) {
      const rows = await this.service.shoppingSelection(
        list.slice(start, start + 400),
      );
      out.push(...rows.map((p) => projectEntry(p, this.verified, !!ids)));
    }
    return out;
  }
}
export const money = (v: number) => v.toLocaleString("vi-VN") + "đ";
const shadeTerms = new Map([
  ["den", "black"],
  ["do", "red"],
  ["hong", "pink"],
  ["nau", "brown"],
  ["cam", "orange"],
  ["tim", "purple"],
  ["trang", "white"],
]);
export function fits(v: Option, f: Filters) {
  const colors = v.attributes.filter((a) =>
    /mau|tone|tong|shade/.test(clean(a.name)),
  );
  const matches = (shade: string) =>
    colors.some((a) => {
      const value = clean(a.value);
      const alias = shadeTerms.get(shade);
      return contains(value, shade) || (!!alias && contains(value, alias));
    });
  return (
    v.priceVnd >= (f.min ?? 0) &&
    v.priceVnd <= (f.max ?? Infinity) &&
    (!f.size || v.ml === f.size) &&
    (!f.shade || matches(f.shade)) &&
    (!f.excludeShade || (colors.length > 0 && !matches(f.excludeShade)))
  );
}
const exclusions: Record<string, string[]> = {
  "huong lieu": ["huong lieu", "parfum", "fragrance", "perfume"],
  con: ["con", "alcohol", "ethanol", "ethyl alcohol"],
  alcohol: ["con", "alcohol", "ethanol", "ethyl alcohol"],
  "con kho": [
    "con kho",
    "ethanol",
    "alcohol denat",
    "ethyl alcohol",
    "isopropyl alcohol",
  ],
  "dau khoang": ["dau khoang", "mineral oil", "paraffinum liquidum"],
};
function eligible(p: Entry, f: Filters) {
  if (
    (f.cats?.length && !f.cats.includes(p.category)) ||
    (f.brand && p.brand !== f.brand) ||
    f.exclude?.includes(p.brand)
  )
    return false;
  const all = clean([p.name, ...p.tags, p.about].join(" "));
  if (
    f.term &&
    !contains(clean([p.name, ...p.ingredients, ...p.tags].join(" ")), f.term)
  )
    return false;
  for (const x of f.needs || []) {
    if (x.endsWith(" tay trang") && !contains(clean(p.name), x)) return false;
    if (x.startsWith("da ") && !p.tags.some((t) => clean(t) === x))
      return false;
    if (!contains(all, x) && !(x === "li" && contains(all, "matte")))
      return false;
    if (contains(all, "khong " + x)) return false;
  }
  for (const x of f.avoid || []) {
    const terms = Object.prototype.hasOwnProperty.call(exclusions, x)
      ? exclusions[x]
      : [x];
    if (p.ingredients.some((i) => terms.some((t) => contains(clean(i), t))))
      return false;
    if (
      !["khong ", "khong co ", "khong chua "].some((a) =>
        contains(all, a + x),
      ) &&
      !contains(all, x + " free") &&
      !(x === "huong lieu" && contains(all, "fragrance free"))
    )
      return false;
  }
  return true;
}
export function ranked(entries: Entry[], f: Filters) {
  const hits = entries
    .filter((p) => eligible(p, f))
    .map((p) => ({
      ...p,
      variants: p.variants
        .filter((v) => fits(v, f))
        .sort(
          (a, b) =>
            a.priceVnd - b.priceVnd || a.label.localeCompare(b.label, "vi"),
        ),
    }))
    .filter((p) => p.variants.length);
  return hits.sort((a, b) => {
    const price = a.variants[0].priceVnd - b.variants[0].priceVnd;
    const diff =
      f.sort === "newest"
        ? b.created - a.created
        : f.sort === "price_asc"
          ? price
          : f.sort === "price_desc"
            ? -price
            : f.sort === "rating"
              ? b.rating - a.rating
              : !f.sort && a.relevance != null && b.relevance != null
                ? a.relevance - b.relevance
                : b.sold - a.sold;
    return diff || a.id.localeCompare(b.id);
  });
}
export function card(p: Entry, f: Filters, detail = false) {
  const reason = [
    p.category,
    ...p.tags
      .filter((t) => clean(t) !== clean(p.category))
      .sort(
        (a, b) =>
          Number(!!f.needs?.includes(clean(b))) -
          Number(!!f.needs?.includes(clean(a))),
      )
      .slice(0, 3),
  ];
  if (f.sort === "newest" && p.created)
    reason.push(
      "Thêm vào GlowUp " +
        new Date(p.created).toLocaleDateString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
        }),
    );
  if (f.sort === "bestseller") reason.push("Đã bán " + p.sold);
  if (f.sort === "rating") reason.push(p.rating + "/5");
  if (f.needs?.includes("li") && !reason.some((t) => clean(t) === "li"))
    reason.push("Hiệu ứng lì theo mô tả");
  for (const key of ["phuc hoi", "diu nhe", "thom"]) {
    if (f.needs?.includes(key) && !reason.some((t) => clean(t) === key))
      reason.push(
        (key === "phuc hoi"
          ? "Phục hồi"
          : key === "thom"
            ? "Thơm"
            : "Dịu nhẹ") + " theo mô tả",
      );
  }
  if (f.term) reason.push("Khớp “" + f.term + "”");
  if (f.sort === "price_asc") reason.push("Ưu tiên giá thấp");
  const variants = p.variants.map(({ id, ...v }) => v);
  return {
    ref: randomUUID(),
    name: p.name,
    slug: p.slug,
    brand: p.brand,
    image: p.image,
    reason: reason.join(" · "),
    variants,
    ...(detail
      ? {
          ingredients: [...p.ingredients],
          how: p.how,
          about: [p.about, p.specs].filter(Boolean).join(" "),
        }
      : {}),
  };
}
