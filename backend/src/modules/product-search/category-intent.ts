// Names mirror the storefront taxonomy, not IDs from a particular snapshot.
const types: Array<[RegExp, string]> = [
  [/^(?:kem |gel |sua |tinh chat |xit )?chong nang\b/, 'Chống nắng'],
  [
    /^(?:serum|tinh chat)(?! (?:chong nang|duong toc|toc|cho toc|duong mi|duong moi))\b/,
    'Serum và tinh chất',
  ],
  [/^sua rua mat\b/, 'Sữa rửa mặt'],
  [
    /^kem duong(?! (?:the|body|tay|chan|toc|mat vung|vung mat|da tay|da chan|moi|da body|toan than|chong nang))\b/,
    'Kem dưỡng da',
  ],
  [/^(?:nuoc |dau |sap )?tay trang\b/, 'Tẩy trang'],
  [/^(?:nuoc hoa hong|nuoc can bang|toner)\b/, 'Toner'],
  [/^(?:phan nuoc|cushion)\b/, 'Cushion'],
  [/^kem nen\b/, 'Kem nền'],
  [/^phan phu\b/, 'Phấn phủ'],
  [/^dau goi\b/, 'Dầu gội'],
  [/^sua tam\b/, 'Sữa tắm'],
  [/^mat na\b/, 'Mặt nạ'],
  [/^mascara\b/, 'Mascara'],
  [/^son kem\b/, 'Son kem'],
  [/^son thoi\b/, 'Son thỏi'],
];
export function categoryIntent(folded: string) {
  const q = folded
    .replace(/^(?:(?:toi|minh|em) )?(?:(?:muon|can) )?(?:(?:tim mua|tim|mua|goi y|tu van) )?/, '')
    .trim();
  // A comparison or a bundle must not silently lose a category.
  if (
    /\b(?:hoac|hay|va|kem theo|so voi|combo)\b|\s[+&/]\s|\//.test(
      q.replace(/serum va tinh chat/g, 'serum'),
    )
  )
    return {};
  const match = types.find(([pattern]) => pattern.test(q));
  if (!match) return {};
  const [prefix, categoryName] = match;
  // Only expand beyond retrieval when a concrete filter remains and there is no
  // unresolved brand, product, ingredient or usage phrase.
  const rest = q
    .replace(prefix, '')
    .replace(
      /\b(?:duoi|tren|tu|den|toi da|toi thieu|khong qua|it nhat)\s*\d[\d.,]*\s*(?:k|nghin|ngan|dong|vnd|d)?\b/g,
      ' ',
    )
    .replace(
      /\b(?:gia sinh vien|binh dan|gia re|gia|phu hop|cho|voi|lan da|da dau|da nhon|da kho|cap am|nhe mat|mong nhe|khong (?:chua |co )?huong lieu|khong nang (?:tone|tong))\b/g,
      ' ',
    )
    .replace(/[\s,.;!?]+/g, '');
  if (!rest.startsWith('chong nang') && types.some(([pattern]) => pattern.test(rest))) return {};
  return { categoryName, canExpand: rest.length === 0 };
}
