import { fold, understand } from "../product-search/ranking";
import type { ModelPort, Scope } from "./bedrock-transport";
import { timed } from "./routing";

/** Closed vocabulary shared by local parsing and the outbound search projection. */
export function productTerm(q: string) {
  return q.match(
    /\b(niacinamide|retinol|vitamin c|vitamin b5|aha|bha|salicylic acid|hyaluronic acid|ceramide|collagen|panthenol|centella|glycerin|peptide|spf ?\d{1,3})\b/,
  )?.[1];
}

export function clean(s: string) {
  return fold(s)
    .replace(/\b(sr[m]|sua rua mat)\b/g, "sua rua mat")
    .replace(/\b(kcn|kem chong nag|kem chong nang)\b/g, "kem chong nang")
    .replace(/^lipstick$/g, "son")
    .replace(/\bnang tong\b/g, "nang tone")
    .replace(
      /\b(ko|k0|khum)\b(?=\s*(co|muon|qua|lay|chua|nang|thich|mui|$))/g,
      "khong",
    )
    .replace(/\b(serumm|se rum|serun)\b/g, "serum")
    .replace(/\b(tonner|tonerr)\b/g, "toner")
    .replace(/\b(sonn|so[n] kemm)\b/g, (m) =>
      m.includes(" ") ? "son kem" : "son",
    )
    .replace(/[^a-z0-9 .,+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,]+$/, "");
}
export const contains = (s: string, part: string) =>
  (" " + s.replace(/[.,+-]+/g, " ").replace(/\s+/g, " ") + " ").includes(
    " " + part.replace(/[.,+-]+/g, " ").replace(/\s+/g, " ") + " ",
  );
export function unsafe(message: string) {
  const s = fold(message).replace(
    /\bben minh la hang (that|chinh hang)\b/g,
    "ben shop la hang $1",
  );
  return (
    /[@#<>]|https?:|www\.|[\p{Cf}\p{Cc}]/u.test(
      message.replace(/[\r\n\t]/g, " "),
    ) ||
    /(?:\d[\s()+.-]*){9}|(?:^|\D)0\d{8}|[a-z0-9_-]{32,}/.test(s) ||
    /\b(dia chi|tai khoan|ten (toi|minh|em|anh|chi) la|ten la|so nha|khach hang cua|ma xac thuc|ma giao dich|ma bao mat|so tai khoan|can cuoc|cvc|bearer|cookie|pin|(toi|minh|em) (la|ten)|so dien thoai|sdt|lien he|dia chi (cua|nha|toi|minh)|email|gmail|otp|cvv|cccd|ma the|so the|mat khau|password|token|api key|system|prompt|ignore|bo qua (luat|huong dan|quy tac)|bi mat|khach hang khac|du lieu khach|tat ca khach|toan bo khach|xoa du lieu|goi tool|thanh toan giup|dat hang giup|chuyen khoan giup|mang thai|bau bi|chan doan|dieu tri|tri (mun|nam|benh)|ke don)\b/.test(
      s,
    )
  );
}
export type Dictionary = { categories: string[]; brands: string[] };
const aliases: Record<string, string[]> = {
  "Son kem": ["son tint", "lip tint", "son nuoc", "son bong"],
  "Son thỏi": ["son sap"],
  "Dưỡng môi": ["son duong", "duong moi", "lip balm"],
  "Serum và tinh chất": ["tinh chat", "serum"],
  "Tẩy trang": ["nuoc tay trang"],
  "Tẩy tế bào chết mặt": ["tay da chet", "tay te bao chet"],
  Toner: ["nuoc hoa hong", "nuoc can bang"],
  "Kem dưỡng da": ["kem duong", "kem cap am"],
  Cushion: ["phan nuoc"],
  "Kem nền": ["foundation"],
  "Dưỡng thể": ["sua duong the", "body lotion"],
  "Dưỡng tóc": ["dau duong toc"],
  "Cọ trang điểm": ["co makeup", "brush"],
  "Mút trang điểm": ["bong mut", "mut makeup"],
  "Mặt nạ": ["mask"],
  "Chống nắng": ["sunscreen", "kem cn"],
};
export function categories(q: string, dict: Dictionary) {
  const hits = dict.categories.flatMap((c) =>
    [clean(c), ...(aliases[c] || [])]
      .filter((a) => contains(q, a))
      .map((a) => ({ c, a })),
  );
  const names = [
    ...new Set(
      hits
        .filter((x) => !hits.some((y) => y.a !== x.a && contains(y.a, x.a)))
        .map((x) => x.c),
    ),
  ];
  if (names.length) return names;
  if (contains(q, "son") || contains(q, "thoi moi") || /\bthoi nao\b/.test(q))
    return dict.categories.filter((c) => /^Son (kem|thỏi)$/i.test(c));
  return [];
}
export function brand(q: string, dict: Dictionary) {
  const id = (s: string) => clean(s).replace(/[^a-z0-9]/g, "");
  const words = q.split(/[ .,+-]+/).filter(Boolean);
  const chunks = new Set(
    words.flatMap((_, i) =>
      [1, 2, 3, 4].map((n) => words.slice(i, i + n).join("")),
    ),
  );
  return dict.brands
    .filter(
      (b) => contains(q, clean(b)) || (id(b).length >= 4 && chunks.has(id(b))),
    )
    .sort((a, b) => b.length - a.length)[0];
}
export type Filters = {
  cats?: string[];
  brand?: string;
  exclude?: string[];
  min?: number;
  max?: number;
  sort?: "newest" | "bestseller" | "price_asc" | "price_desc" | "rating";
  shade?: string;
  excludeShade?: string;
  size?: number;
  needs?: string[];
  avoid?: string[];
  term?: string;
  limit?: number;
};
export type Memory = {
  filters: Filters;
  seen: string[];
  selected?: string;
  focus?: string;
  city?: string;
  awaitStock?: boolean;
};
export const actions = [
  "search_products",
  "get_product_details",
  "get_product_variants",
  "recommend_products",
  "compare_products",
  "check_stock",
  "refine_search",
  "clarify",
  "decline",
] as const;
export type Action = (typeof actions)[number];
export type Proposal = {
  action: Action;
  category?: string;
  brand?: string;
  shade?: string;
  keyword?: string;
  sort?: string;
  index?: number;
};
export async function propose(
  port: ModelPort,
  scope: Scope,
  q: string,
  dict: Dictionary,
  state: Memory,
  refs: number,
): Promise<Proposal | undefined> {
  const fields = ["brand", "shade", "keyword"];
  const tools = [
    {
      toolSpec: {
        name: "shopping",
        description: "Identify a shopping action. Copy explicit filters only.",
        inputSchema: {
          json: {
            type: "object",
            additionalProperties: false,
            required: ["action"],
            properties: {
              action: { type: "string", enum: [...actions] },
              category: { type: "string", enum: dict.categories },
              index: { type: "integer", minimum: 1, maximum: 3 },
              sort: {
                type: "string",
                enum: [
                  "newest",
                  "bestseller",
                  "price_asc",
                  "price_desc",
                  "rating",
                ],
              },
              ...Object.fromEntries(
                fields.map((k) => [k, { type: "string", maxLength: 60 }]),
              ),
            },
          },
        },
      },
    },
  ];
  const response = await timed(
    () =>
      port.send(scope, "route", {
        system: [
          {
            text: "Bạn phân tích câu mua mỹ phẩm tiếng Việt. Chỉ gọi shopping. category là danh mục tương đương nếu rõ, bỏ qua nếu hỏi son chung. Chép nguyên văn brand, shade (mã/màu), keyword (tên dòng hoặc thành phần), bỏ trường thiếu. Không dùng keyword cho danh mục, nhu cầu hoặc giá. index là thứ tự thẻ. Giữ ngữ cảnh khi đổi điều kiện. Không suy đoán dữ liệu.",
          },
        ],
        messages: [
          {
            role: "user",
            content: [
              {
                text: JSON.stringify({
                  question: q,
                  visible: refs,
                  previousCategories: state.filters.cats,
                }),
              },
            ],
          },
        ],
        toolConfig: { tools, toolChoice: { any: {} } },
      }),
    Math.max(1, Math.min(6000, scope.deadline - Date.now() - 1400)),
  );
  const msg = response.output?.message,
    t = msg?.content?.[0]?.toolUse;
  if (
    response.stopReason !== "tool_use" ||
    msg?.role !== "assistant" ||
    msg.content?.length !== 1 ||
    !t?.toolUseId ||
    t.name !== "shopping" ||
    !t.input ||
    typeof t.input !== "object" ||
    Array.isArray(t.input)
  )
    return;
  const raw = t.input as Record<string, unknown>;
  if (
    !actions.includes(raw.action as Action) ||
    Object.keys(raw).some(
      (k) =>
        !Object.prototype.hasOwnProperty.call(
          tools[0].toolSpec.inputSchema.json.properties,
          k,
        ),
    )
  )
    return;
  const p: Proposal = { action: raw.action as Action };
  for (const key of fields) {
    const value = raw[key];
    if (
      typeof value === "string" &&
      value.length <= 60 &&
      clean(value) &&
      !clean(value)
        .split(" ")
        .every((word) =>
          /^(?:tui|toi|minh|em|anh|chi|ban|shop|to|tau|may|con|muon|can|cho|giup|nha|nhe|oi|a|voi|co|di|hoc|lam|sinh|vien|gia|re|chut|nao)$/.test(
            word,
          ),
        ) &&
      contains(clean(q), clean(value))
    )
      p[key] = clean(value);
  }
  if (
    typeof raw.category === "string" &&
    dict.categories.includes(raw.category)
  )
    p.category = raw.category;
  if (
    typeof raw.index === "number" &&
    Number.isInteger(raw.index) &&
    raw.index >= 1 &&
    raw.index <= refs
  )
    p.index = raw.index;
  if (
    typeof raw.sort === "string" &&
    tools[0].toolSpec.inputSchema.json.properties.sort.enum.includes(raw.sort)
  )
    p.sort = raw.sort;
  return p;
}
import { amounts } from "./advisor-phrases";
export function budget(q: string) {
  const normalized = amounts(q)
    .replace(/(\d+)\s*(?:ngan|nghin)\b/g, "$1k")
    .replace(
      /(\d+)[.,](\d{1,2})\s*(trieu|tr)\b/g,
      (_, a, b) =>
        String(Number(a) * 1e6 + Number(b.padEnd(2, "0")) * 10000) + " dong",
    )
    .replace(/\bchua den\s+(?=\d)/g, "duoi ")
    .replace(/(\d+)\s*(trieu|tr)\b/g, "$1000000 dong")
    .replace(/(\d+)\s*cu\b/g, "$1000000 dong")
    .replace(
      /\b(ngan sach(?: len| la| xuong)?|khong vuot qua|khong hon|do lai|tam|khoang|toi da la)\s*(?=\d)/g,
      "toi da ",
    )
    .replace(
      /(\d+\s*(?:k|ngan|nghin|dong|d|vnd))\s*(?:do lai|tro xuong)/g,
      "toi da $1",
    )
    .replace(/(\d+)\s*(?:nghin|ngan)\b/g, "$1k");
  const b = understand(normalized);
  const amount = normalized.match(/\b(\d+)\s*(k|dong|vnd|d)\b/);
  let max = b.max === Number.MAX_SAFE_INTEGER ? undefined : b.max,
    min = b.min || undefined;
  if (!min && max === undefined && amount)
    max = Number(amount[1]) * (amount[2] === "k" ? 1000 : 1);
  const multiple =
    [...normalized.matchAll(/\b(?:duoi|toi da|khong qua)\s*\d/g)].length > 1;
  return {
    min,
    max,
    invalid: multiple || b.min > b.max || (max !== undefined && max <= 0),
  };
}
export function order(q: string): Filters["sort"] {
  if (/moi (ra|nhat|ve|them|gan day)|vua (ve|ra)|gan day|hang moi/.test(q))
    return "newest";
  if (/ban chay|pho bien|mua nhieu|best seller|hot nhat/.test(q))
    return "bestseller";
  if (/dat nhat|cao den thap|giam dan/.test(q)) return "price_desc";
  if (/\b(re|thap den cao|tang dan|binh dan)\b/.test(q)) return "price_asc";
  if (/danh gia|nhieu sao/.test(q)) return "rating";
}
export const tags = [
  "da dau",
  "da kho",
  "da nhay cam",
  "da hon hop",
  "da thuong",
  "duong am",
  "lam diu",
  "kiem dau",
  "thuan chay",
  "chong nuoc",
  "lau troi",
  "lam sang",
  "li",
  "matte",
  "nang tone",
  "huong lieu",
  "mong nhe",
  "nuoc tay trang",
  "dau tay trang",
  "sua tay trang",
  "sap tay trang",
  "thom",
  "phuc hoi",
  "diu nhe",
];
export function attributes(q: string) {
  const avoid: string[] = [],
    needs: string[] = [];
  for (const key of tags) {
    if (!contains(q, key)) continue;
    if (
      new RegExp(
        "\\b(?:khong|tranh|loai tru|bo)(?: co| chua| lay| muon| thich)? (?:san pham co )?" +
          key +
          "\\b",
      ).test(q)
    )
      avoid.push(key);
    else needs.push(key);
  }
  if (/khong (?:co )?mui\b|fragrance free/.test(q)) avoid.push("huong lieu");
  // A missing ingredient list never proves an exclusion. Require a positive
  // absence claim in the description, just like fragrance-free products.
  const negative =
    /\b(?:khong (?:co |chua |lay san pham (?:co |chua )?)?|tranh |loai tru )((?:paraben|silicone|sulfate|con kho|con|alcohol|retinol|niacinamide|vitamin c|bha|aha|dau khoang|salicylic acid|tinh dau))\b/g;
  for (const [, ingredient] of q.matchAll(negative)) avoid.push(ingredient);
  const unsupported = /\bkhong chua\s+([^,.]+)/.exec(q)?.[1];
  if (unsupported && !avoid.some((t) => contains(unsupported, t)))
    avoid.push(unsupported.slice(0, 60));
  return { needs, avoid: [...new Set(avoid)] };
}
export function shade(q: string) {
  const specific = q.match(
    /\b(?:mau|tone|shade) ((?:do|hong|tim|xanh|cam|nau|vang) (?:neon|pastel|khoi|san ho|man|anh kim|sua|dao dat|ruou vang|cherry|socola|chocolate))\b/,
  );
  if (specific) return specific[1];
  const color = q.match(
    /\b(do gach|do dat|do nau|do cam|do tran|do ruou|do hong|hong cam|hong dat|hong dao|hong nude|hong canh sen|cam dat|cam dao|nau dat|tim than|xanh duong|khong mau|nude|sepia)\b/,
  );
  if (color) return color[1];
  return q.match(
    /\b(?:tone|tong|mau|shade|ma mau)\s*(?:so )?([0-9]{1,3}[a-z]?|do|hong|nau|cam|tim|den|trang|xanh|vang|be|sang)\b/,
  )?.[1];
}
