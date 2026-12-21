import { createHash } from 'crypto';
import { categoryIntent } from './category-intent';

export function numberSetting(key: string, fallback: number, max: number) {
  const n = Number(process.env[key]);
  return Number.isInteger(n) && n > 0 && n <= max ? n : fallback;
}
export function hash(text: string) {
  return createHash('sha256').update(text).digest('hex');
}
export function normalize(text: string) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\bkcn\b/g, 'kem chống nắng')
    .replace(/\bsrm\b/g, 'sữa rửa mặt');
}
export function fold(text: string) {
  return normalize(text).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}
export type Attributes = {
  toneUp?: boolean;
  fragranceFree?: boolean;
  oily?: boolean;
  light?: boolean;
  matte?: boolean;
  sunscreen?: boolean;
};
// Outside the beauty domain, require literal catalog evidence instead of a
// nearest neighbour. Keep brand, ingredient and product-name lookups possible.
function catalogLiteral(text: string, q: string) {
  if (!q || /\b(serum|tinh chat|kem|son|mascara|toner|cushion|my pham|lam dep|trang diem|makeup|lipstick|foundation|sunscreen|skincare|cleanser|dau goi|dau xa|dau duong|tay trang|chong nang|rua mat|mat na|sua tam|phan phu|phan mat|dang bot|co highlight|co moi|brush|lip liner|phan nen|nuoc hoa|tay da chet|duong am|kiem dau|ngua gau|tri gau|ma hong|ke mat|duong|cap am|tay te bao|mun|nam da|lao hoa|tham mat|sac to|lo chan long|da (hay |hon hop |mat )?(kho|dau|nhon|nhay cam|bong|xin|mun|thuong|hon hop)|moi (kho|nut|tham)|toc|vitamin [abce]|niacinamide|retinol|hyaluronic|bha|aha|spf)\b/.test(q))
    return undefined;
  return normalize(text)
    .replace(/^(?:(?:tôi|mình|em|toi|minh) )?(?:(?:muốn|muon|cần|can) )?(?:tìm mua|tim mua|tìm|tim|mua) /, '')
    .replace(/ (?:giá sinh viên|gia sinh vien|giá rẻ|gia re|chính hãng|chinh hang|(?:dưới|duoi|trên|tren|tối đa|toi da) [\d.,]+\s*(?:k|đ|vnd|nghìn)?)$/, '')
    .trim() || undefined;
}
export const STUDENT_MAX_VND = 200_000;
export function understand(text: string) {
  const q = fold(text).replace(/\bko\b/g, 'khong');
  const required: Attributes = {};
  if (/\b(khong|khong co|khong muon|khong thich|tranh) nang (tone|tong)\b/.test(q))
    required.toneUp = false;
  if (/\b(khong (co |chua )?huong lieu|khong mui|fragrance[- ]free)\b/.test(q))
    required.fragranceFree = true;
  const prefer: Attributes = {};
  if (/\bda (dau|nhon)\b/.test(q)) prefer.oily = true;
  if (/\b(nhe mat|mong nhe|nhe tenh)\b/.test(q)) prefer.light = true;
  if (/\b(rao mat|li mat|matte)\b/.test(q)) prefer.matte = true;
  if (/\bchong nang\b/.test(q)) prefer.sunscreen = true;
  // Avoid filling an explicit sunscreen exclusion with unrelated makeup.
  if (/^(?:kem |sua |gel |xit )?chong nang\b/.test(q) && Object.keys(required).length)
    required.sunscreen = true;
  let min = 0,
    max = Number.MAX_SAFE_INTEGER;
  const value = (s: string, unit: string) =>
    Number(s.replace(/[.,]/g, '')) * (/^(k|nghin|ngan)$/.test(unit) ? 1000 : 1);
  const prices = q.replace(/(?<=\d)[.,](?=\d{3}(?:[.,]|\D|$))/g, '');
  for (const m of prices.matchAll(
    /(?:tu\s+)?(\d+)\s*(k|nghin|ngan|d|dong|vnd)?\s*(?:den|toi\b|-)\s*(\d+)\s*(k|nghin|ngan|dong|vnd|d)?\b/g,
  )) {
    if (!m[4] && !m[2] && Number(m[3]) < 1000) continue;
    min = Math.max(min, value(m[1], m[2] || m[4] || ''));
    max = Math.min(max, value(m[3], m[4] || m[2] || ''));
  }
  for (const m of prices.matchAll(
    /\b(khong qua|toi da|duoi|tren|it nhat|tu|toi thieu)\s*(\d+)\s*(k|nghin|ngan|dong|vnd|d)?\b/g,
  )) {
    if (!m[3] && Number(m[2]) < 1000) continue;
    const v = value(m[2], m[3] || '');
    if (['duoi', 'khong qua', 'toi da'].includes(m[1]))
      max = Math.min(max, v - Number(m[1] === 'duoi'));
    else min = Math.max(min, v + Number(m[1] === 'tren'));
  }
  const studentBudget = /\bgia (?:sinh vien|sv)\b/.test(q) && max === Number.MAX_SAFE_INTEGER;
  if (studentBudget) max = STUDENT_MAX_VND;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
    min = 1;
    max = 0;
  }
  const { categoryName, canExpand } = categoryIntent(q);
  const expandCategory =
    !!categoryName &&
    !!canExpand &&
    (min > 0 ||
      max < Number.MAX_SAFE_INTEGER ||
      Object.keys(required).length > 0 ||
      Object.keys(prefer).some(key => key !== 'sunscreen'));
  return {
    literal: categoryName ? undefined : catalogLiteral(text, q),
    studentBudget,
    categoryName,
    expandCategory,
    required,
    prefer,
    min,
    max,
    cheap: /\b(gia sinh vien|gia sv|binh dan|gia re)\b/.test(q),
  };
}
export type Intent = ReturnType<typeof understand>;
export function matches(attrs: Attributes, expected: Attributes) {
  return Object.entries(expected).every(([key, v]) => attrs[key] === v);
}
export function fuse(lex: string[], dense: string[], k = 60, lw = 1, dw = 1) {
  const scores = new Map<string, number>();
  const order = new Map<string, number>();
  for (const [ids, w] of [
    [lex, lw],
    [dense, dw],
  ] as const) {
    [...new Set(ids)].forEach((id, i) => {
      if (ids === lex) order.set(id, i);
      scores.set(id, (scores.get(id) || 0) + w / (k + i + 1));
    });
  }
  return [...scores.keys()].sort(
    (a, b) =>
      scores.get(b)! - scores.get(a)! ||
      (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) ||
      a.localeCompare(b),
  );
}
export type Candidate = {
  id: string;
  category_id: string;
  effective_price: unknown;
  attrs?: Attributes;
  context?: string;
};
export function prioritize<T extends Candidate>(rows: T[], intent: Intent) {
  const cheap = new Set<string>();
  if (intent.cheap) {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
      if (!groups.has(row.category_id)) groups.set(row.category_id, []);
      groups.get(row.category_id)!.push(row);
    }
    for (const group of groups.values()) {
      group.sort((a, b) => Number(a.effective_price) - Number(b.effective_price));
      group.slice(0, Math.ceil(group.length * 0.3)).forEach((r) => cheap.add(r.id));
    }
  }
  return rows
    .filter(
      (r) =>
        matches(r.attrs || {}, intent.required) &&
        Number(r.effective_price) >= intent.min &&
        Number(r.effective_price) <= intent.max,
    )
    .map((row, i) => ({
      row,
      score:
        1 / (60 + i + 1) +
        0.002 *
          (Number(cheap.has(row.id)) +
            Object.keys(intent.prefer).filter((k) => row.attrs?.[k] === true).length),
    }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.row);
}
