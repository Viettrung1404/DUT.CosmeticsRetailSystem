import { Attributes, fold } from './ranking';
import type { Source } from './profiles.service';

function clean(s: string) {
  return s
    .replace(/<[^>]*>|&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
export function extract(p: Source) {
  const attrs: Attributes = {};
  const provenance: Record<string, string> = {};
  const details = clean(p.details || '');
  const name = clean(p.name);
  const put = (k: keyof Attributes, v: boolean, source: string) => {
    if (attrs[k] === undefined) {
      attrs[k] = v;
      provenance[k] = source;
    }
  };
  for (const k of ['toneUp', 'fragranceFree', 'light', 'matte', 'oily', 'sunscreen'] as const) {
    const value = p.specs?.[k];
    if (typeof value === 'boolean') put(k, value, 'specifications.' + k);
  }
  // The legacy backfill fabricates textureEffect per category. Never use it for claims.
  const t = p.tags.map(fold);
  for (const [key, words] of Object.entries({
    oily: ['da dau', 'da nhon'],
    light: ['nhe mat', 'mong nhe'],
    matte: ['rao mat', 'matte'],
  })) {
    const i = t.findIndex((v) => words.includes(v));
    if (i !== -1) put(key as keyof Attributes, true, 'tag:' + p.tags[i]);
  }
  if (
    fold(p.category) === 'chong nang' ||
    /^(kem|sua|tinh chat|gel|xit) chong nang\b/.test(fold(name))
  )
    put('sunscreen', true, 'category/name');
  const positive = (key: keyof Attributes, re: RegExp) => {
    for (const [field, content] of [
      ['name', name],
      ['details', details],
    ]) {
      if (key === 'toneUp' && field === 'details' && !attrs.sunscreen) continue;
      const match = content.match(re);
      if (match && !/không(?: hề| quá)?\s*$/iu.test(content.slice(0, match.index).slice(-16))) {
        const i = match.index || 0;
        put(key, true, field + ': ' + content.slice(Math.max(0, i - 25), i + match[0].length + 25));
        break;
      }
    }
  };
  positive(
    'light',
    /mỏng nhẹ|nhẹ mặt|nhẹ tênh|kết cấu (?:dạng )?(?:gel |sữa |kem )?(?:siêu |mỏng )?nhẹ(?! nhàng)/iu,
  );
  positive(
    'matte',
    /\bmatte\b|lớp (?:nền|phủ|finish) (?:khô )?(?:lì|ráo)|mịn lì|lì mịn|ráo mịn|finish lì/iu,
  );
  positive(
    'oily',
    /(?:phù hợp|thích hợp|dành|lý tưởng) (?:nhất )?(?:cho |với )?(?:làn )?da (?:dầu|nhờn)|loại da sử dụng tốt nhất: da thường, da dầu/iu,
  );
  positive('toneUp', /nâng (?:tone|tông)(?: da)?|\btone[- ]up\b/iu);
  const fragrance = details.match(
    /không (?:có |chứa |bổ sung )?(?:(?:chì|paraben), )*hương liệu(?=[,.!;]| - | hay |$)/iu,
  );
  const perfume = (details + ' ' + p.ingredients.join(', ')).match(
    /\b(?:parfum|fragrance)\b(?![- ]free)/i,
  );
  if (fragrance && !perfume) put('fragranceFree', true, 'details: ' + fragrance[0]);
  if (!fragrance && perfume) put('fragranceFree', false, 'ingredients/details: ' + perfume[0]);
  // TOPS maps this barcode to Gel N. Shopee's 2.1.3 review explicitly describes that variant.
  if (
    p.specs?.barcode === '4909978120795' &&
    fold(p.brand || '') === 'anessa' &&
    /perfect uv sunscreen skincare gel\b/.test(fold(name)) &&
    attrs.sunscreen
  ) {
    put(
      'toneUp',
      false,
      'https://www.tops.co.th/en/anessa-perfect-uv-sunscreen-skincare-gel-n-spf50-90g-4909978120795 | https://shopee.vn/blog/review-kem-chong-nang-anessa/ section 2.1.3',
    );
  }
  const labels = [
    attrs.toneUp === true ? 'nâng tone' : attrs.toneUp === false ? 'không nâng tone' : '',
    attrs.fragranceFree === true
      ? 'không hương liệu'
      : attrs.fragranceFree === false
        ? 'có hương liệu'
        : '',
    attrs.light && 'mỏng nhẹ',
    attrs.matte && 'lì mịn',
    attrs.oily && 'da dầu',
  ].filter(Boolean);
  const text = [
    name,
    p.category,
    p.brand,
    labels.join(', '),
    p.tags.join(', '),
    p.ingredients.join(', ').slice(0, 400),
    details,
  ]
    .filter(Boolean)
    .join(' | ')
    .slice(0, 2500);
  return { attrs, provenance, text };
}
