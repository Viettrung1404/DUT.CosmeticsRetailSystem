// Normalize phrases before querying product-search. Keep negations and price operators.
const digits = [
  "khong",
  "mot",
  "hai",
  "ba",
  "bon",
  "nam",
  "sau",
  "bay",
  "tam",
  "chin",
];
const tens = (word: string) =>
  !word ? 0 : word === "muoi" ? 10 : digits.indexOf(word.split(" ")[0]) * 10;
export function amounts(s: string) {
  return s
    .replace(
      /\b(mot|hai|ba|bon|nam|sau|bay|tam|chin) tram(?: ((?:hai|ba|bon|nam|sau|bay|tam|chin) muoi|muoi))?(?: (mot|hai|ba|bon|lam|sau|bay|tam|chin))? (nghin|ngan|k)\b/g,
      (_, h, t, u) =>
        String(
          100 * digits.indexOf(h) +
            tens(t) +
            (u ? (u === "lam" ? 5 : digits.indexOf(u)) : 0),
        ) + "k",
    )
    .replace(
      /\b(mot|hai|ba|bon|nam|sau|bay|tam|chin) xi\b/g,
      (_, n) => String(digits.indexOf(n) * 100) + "k",
    )
    .replace(/\b(\d+)\s*xi\b/g, (_, n) => String(Number(n) * 100) + "k")
    .replace(
      /\b(\d+)\s*tr(?:ieu)?\s*(\d{1,3})\b/g,
      (_, a, b) =>
        String(Number(a) * 1e6 + Number(b.padEnd(3, "0")) * 1000) + " dong",
    )
    .replace(/(?<=\d)[.,](?=\d{3}(?:[.,]|\D|$))/g, "")
    .replace(/\b(?:cho )?(?:sinh vien|sv)\b/g, "gia sinh vien")
    .replace(/\b(?:khong den|nho hon|chua toi)\s+(?=\d)/g, "duoi ")
    .replace(/\b(?:cao nhat|do lai)\s+(?=\d)/g, "toi da ")
    .replace(
      /\b(?:tu )?(\d+)(k| ngan| nghin)?\s*(?:toi|den|-)\s*(\d+)\s*(k|ngan|nghin)\b/g,
      (_, l, lu, h) => l + "k-" + h + "k",
    );
}
export function shoppingTerms(s: string) {
  return s
    .replace(
      /\b(?:da (?:em|minh|toi|hay) )?(?:hay )?(?:do dau|tiet dau|da nhon|da bong dau)\b/g,
      "da dau",
    )
    .replace(/\bda dau[,. ]+goi y\b/g, "da dau can goi y")
    .replace(/\b(?:da )?(?:de kich ung|de man do)\b/g, "da nhay cam")
    .replace(/\bduong am cho da mat\b/g, "kem duong duong am")
    .replace(/\bcap am\b/g, "duong am")
    .replace(/\bben mau\b/g, "lau troi")
    .replace(/\b(?:ton|tone) up\b/g, "nang tone")
    .replace(/\b(?:best seller|bestseller)\b/g, "ban chay")
    .replace(/\bmoi moi\b/g, "moi nhat")
    .replace(/\b(?:dung|khoi) (lay|chon|mua)\b/g, "khong $1");
}

export function productLine(q: string, brand?: string) {
  // Avoid treating colors or price phrases as a line name. Keep consecutive
  // catalog name words after an explicitly mentioned brand.
  if (!brand) return;
  const index = q.indexOf(brand);
  if (index < 0) return;
  const tail = q
    .slice(index + brand.length)
    .trim()
    .split(
      /\s*(?:[,!?]|\b(?:con|co|cho|khong|duoi|tu|toi da|gia|mau|nao|moi|duoc|va|hoac|nhu|nha|nhe|di|thoi|oi|loai|hang|tren|tai|o|nen|chua|voi|ban|da|cam|tim|bao|khac|khoang|tam|a|them|cua|ma|giup|chi)\b)/,
    )[0]
    .trim();
  if (/^[a-z][a-z0-9-]+(?: [a-z0-9-]+){1,6}$/.test(tail)) return tail;
}
export function shadeExclusion(q: string) {
  if (/\bkhong mau\b/.test(q)) return false;
  return /\b(?:khong|tranh|loai tru|bo|tru)(?: lay| thich| chon| muon| mua)? (?:cac )?(?:mau|tone|tong|shade)\b/.test(
    q,
  );
}
export function needsClarification(q: string) {
  return /\b(?:khong gay bi|khong gay kich ung|khong gay di ung|khong len mun|khong gay mun|an toan tuyet doi|tri dut diem|chac chan|hieu qua sau|trang da trong)\b/.test(
    q,
  );
}
