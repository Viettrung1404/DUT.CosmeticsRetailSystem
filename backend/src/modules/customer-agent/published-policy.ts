import {
  policyTerms,
  policyTopics as plan,
  shippingFee as fee,
} from "./policy-language";
import { folded } from "./routing";
import { rank, type Passage } from "./policy-source";

const returns = "/chinh-sach-doi-tra";
const shipping = "/chinh-sach-giao-hang";
const privacy = "/chinh-sach-bao-mat";
const period =
  /\b(\d+|mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi) (ngay|tuan|thang|nam)\b/;
const returnTerm = /\b(doi tra|doi hang|yeu cau|thoi han|han doi)\b/;
const anchor =
  /\b(tu|sau) (khi |ngay |luc )?(don |don hang )?(hoan tat|nhan|mua|giao)\b/;
function generalReturnTerm(p: Passage) {
  const title = folded(p.title);
  return (
    p.url === returns ||
    (p.url === "/faq" &&
      /doi tra|doi hang/.test(title) &&
      !/giao nham|doi y|khong ung y|tien hoan|hoan tien|di ung|kich ung|bi loi/.test(
        title,
      ))
  );
}
const exception =
  /\b(ngoai tru|ngoai le|tru truong hop|khong ap dung|chi ap dung)\b/;

// Scope and answerability are separate. A matching FAQ title is useful for
// retrieval even when the answer is missing the requested value.
type Topic = {
  scope: (p: Passage) => boolean;
  supports: (body: string) => boolean;
  wholePage?: boolean;
};
const faq = (title: RegExp, supports: Topic["supports"]): Topic => ({
  scope: (p) => p.url === "/faq" && title.test(folded(p.title)),
  supports,
});
const topics = {
  origin: faq(
    /chinh hang/,
    (b) => /chinh hang/.test(b) && /thuong hieu|chung tu/.test(b),
  ),
  productExpiry: faq(
    /^(?!.*\bdiem\b).*\b(han su dung|pao|exp)\b/,
    (b) => /han su dung/.test(b) && /bao bi|mo nap/.test(b),
  ),
  label: faq(
    /tem phu|tem niem phong/,
    (b) => /tem phu/.test(b) && /niem phong/.test(b),
  ),
  packaging: faq(/bao bi.*mui huong/, (b) => /cai tien|cong thuc/.test(b)),
  packing: faq(/dong goi/, (b) => /chong soc|bao ve/.test(b)),
  skinScan: faq(/soi da/, (b) => /soi da/.test(b) && /mien phi|dong/.test(b)),
  tester: faq(/tester|mau thu/, (b) => /tester|mau thu/.test(b)),
  priceParity: faq(
    /gia ban.*showroom/,
    (b) => /gia/.test(b) && /dong bo|dong nhat/.test(b),
  ),
  expiry: faq(
    /\bdiem\b.*\b(het han|thoi han)\b|\b(het han|thoi han)\b.*\bdiem\b/,
    (b) =>
      /diem|xu/.test(b) &&
      /het han|thoi han/.test(b) &&
      ((period.test(b) && /\b(tu|sau)\b/.test(b)) ||
        /khong (co thoi han|het han)/.test(b) ||
        (/tung giao dich/.test(b) &&
          /ngay het han/.test(b) &&
          /xac minh/.test(b))),
  ),
  earn: faq(
    /\btich (luy )?diem\b/,
    (b) => /diem|xu/.test(b) && /\d+ ?%|\d[\d.,]* (dong|vnd|diem)/.test(b),
  ),
  redeem: faq(
    /\bquy doi\b.*\bdiem\b|\bdiem\b.*\bquy doi\b/,
    (b) => /diem|xu/.test(b) && /\d[\d.,]* ?(dong|d|vnd)\b/.test(b),
  ),
  birthday: faq(
    /sinh nhat/,
    (b) => /sinh nhat/.test(b) && /qua|voucher|uu dai/.test(b),
  ),
  refund: faq(
    /tien hoan|hoan tien/,
    (b) =>
      /tai khoan|chuyen khoan/.test(b) &&
      (/\d+\s*(h\b|ngay|gio|phut)/.test(b) ||
        (/khong co thoi han/.test(b) &&
          /trang thai/.test(b) &&
          /phuong thuc thanh toan/.test(b))),
  ),
  inspection: faq(
    /dong kiem/,
    (b) => /kiem tra|dong kiem/.test(b) && /nhan|thanh toan/.test(b),
  ),
  pickup: faq(
    /nhan tai showroom|click & collect/,
    (b) => /nhan|lay/.test(b) && /showroom|cua hang/.test(b),
  ),
  express: faq(
    /giao nhanh|hoa toc/,
    (b) => /giao/.test(b) && /\d+\s*(phut|gio|h\b)/.test(b),
  ),
  irritation: faq(
    /kich ung|di ung/,
    (b) =>
      /di ung/.test(b) &&
      period.test(b) &&
      /xet duyet/.test(b) &&
      /\banh\b/.test(b) &&
      /%/.test(b),
  ),
  mistake: faq(
    /giao nham/,
    (b) => /\bdoi\b/.test(b) && /mien phi|phi|ngay/.test(b),
  ),
  changeMind: faq(
    /doi y|khong ung y/,
    (b) => /niem phong|seal/.test(b) && /su dung|vo hop/.test(b),
  ),
  delivery: {
    scope: (p) =>
      p.url === shipping && /thoi gian|bao lau/.test(folded(p.text)),
    supports: (b) =>
      /giao|nhan hang/.test(b) &&
      /phu thuoc|khong cam ket|\d+\s*(ngay|gio)/.test(b),
  },
  fees: {
    scope: (p) =>
      (p.url === shipping || p.url === "/faq") &&
      (fee.test(folded(p.text)) ||
        (p.url === shipping && /\bphi\b.*\d/.test(folded(p.text)))),
    supports: (b) => /\d[\d.,]*\s*(dong|d|vnd)\b/.test(b) && /\bphi\b/.test(b),
  },
  deadline: {
    scope: (p) =>
      generalReturnTerm(p) &&
      period.test(folded(p.text)) &&
      (p.url === "/faq" || returnTerm.test(folded(p.text))),
    supports: (b) => anchor.test(b),
  },
  returns: {
    scope: (p) => p.url === returns,
    wholePage: true,
    supports: (b) => returnTerm.test(b) && period.test(b) && anchor.test(b),
  },
  privacy: {
    scope: (p) => p.url === privacy,
    wholePage: true,
    supports: (b) => /thong tin|du lieu/.test(b),
  },
} satisfies Record<string, Topic>;
const identity = (p: Passage) => [p.sourceId, p.sectionId, p.version].join("/");
function distinct(rows: Passage[]) {
  return [...new Map(rows.map((p) => [identity(p), p])).values()];
}

// Retrieve from the entire allowed snapshot before the cutoff. Reserve one
// position per intent, then fill from the same scopes. Never fetch again.
export function publishedRank(
  question: string,
  all: Passage[],
  preferred: string[] = [],
) {
  const keys = plan(folded(question));
  if (!keys.length) return rank(question, all);
  const groups = keys.map((key) => {
    const pool = distinct(all.filter(topics[key].scope));
    const lexical = rank(question, pool);
    const ordered = pool.sort((a, b) => (identity(a) < identity(b) ? -1 : 1));
    return distinct([
      ...preferred.flatMap((id) => pool.filter((p) => p.sectionId === id)),
      ...lexical,
      ...ordered,
    ]);
  });
  return distinct([
    ...groups.flatMap((g) => g.slice(0, 1)),
    ...groups.flat(),
  ]).slice(0, 3);
}

export type RagTrace = {
  rankedSections: string[];
  passages: number;
  top: number;
  intents: number;
  citations: number;
  bytes: number;
  decision:
    | "supported"
    | "unsupported"
    | "missing"
    | "conflict"
    | "outside_top"
    | "budget";
};

export function verifyPublished(
  question: string,
  all: Passage[],
  top: Passage[],
) {
  const q = policyTerms(folded(question));
  const keys = plan(q);
  function finish(
    decision: RagTrace["decision"],
    citations: Passage[] = [],
    bytes = 0,
  ) {
    return {
      citations,
      trace: {
        rankedSections: top.slice(0, 3).map((p) => p.sectionId),
        passages: all.length,
        top: top.length,
        intents: keys.length,
        citations: citations.length,
        bytes,
        decision,
      },
    };
  }
  if (
    !keys.length ||
    keys.length > 3 ||
    /\b(giay to|chung minh thu|ho chieu)\b/.test(q) ||
    // A balance or birthday benefit does not imply a right to transfer it.
    (/\b(xu|diem|sinh nhat|voucher)\b/.test(q) &&
      /\b(chuyen (nhuong|(?:\w+ )*(cho|sang))|gui (xu|diem)|tang (xu|diem)|doi ho|nhan ho)\b/.test(
        q,
      )) ||
    (keys.includes("inspection") && /\b(dung thu|thu son|thu mau)\b/.test(q)) ||
    /\b(vip|hang (bac|vang|kim cuong)|gap doi|nhan doi|quoc te|nuoc ngoai|khong can|khong co|da mo|da boc|boc seal|mat hoa don|tang them|giam them|mat seal|tra gop|ban du lieu|tien mat|phu phi|ngoai le|mien phi doi)\b/.test(
      q,
    ) ||
    (/\b(di ung|kich ung|bao hanh)\b/.test(q) &&
      !keys.includes("irritation")) ||
    /\b\d+\s*(ngay|thang|nam|tuan|gio|phut|dong|vnd|k)\b|\d+\s*%/.test(q) ||
    (/\bcod\b/.test(q) &&
      !keys.includes("refund") &&
      !keys.includes("inspection")) ||
    (/\bdiem\b/.test(q) &&
      !(
        keys.includes("fees") &&
        /\b(?:tinh tren|sau khi|tinh sau|tien hang)\b.*\btru diem\b/.test(q)
      ) &&
      !keys.some((k) => ["redeem", "expiry", "earn"].includes(k)))
  )
    return finish("unsupported");
  const evidence: Passage[] = [];
  for (const key of keys) {
    const topic: Topic = topics[key];
    const scope = distinct(all.filter(topic.scope));
    if (!scope.length) return finish("missing");
    // No voting. Two different provisions for a narrow question require review,
    // even when a conflicting passage fell below the retrieval cutoff.
    const variants = new Set(scope.map((p) => p.text.normalize("NFC")));
    if (
      key === "mistake" &&
      /\b(vo|be|mop|hong|nut|loi|ro ri)\b/.test(q) &&
      !scope.some((p) => /\b(vo|be|hong|hu hong|loi)\b/.test(folded(p.text)))
    )
      return finish("missing");
    if (!topic.wholePage && variants.size > 1) return finish("conflict");
    if (
      key === "deadline" &&
      all.some(
        (p) =>
          p.url === returns &&
          exception.test(folded(p.text)) &&
          !scope.includes(p),
      )
    )
      return finish("conflict");
    if (
      key === "returns" &&
      new Set(all.filter(topics.deadline.scope).map((p) => p.text)).size > 1
    )
      return finish("conflict");
    const selected = top.slice(0, 3).filter((p) => scope.includes(p));
    if (
      !selected.length ||
      (topic.wholePage && selected.length !== scope.length)
    )
      return finish("outside_top");
    const parts = topic.wholePage ? scope : selected.slice(0, 1);
    const body = folded(parts.map((p) => p.text).join(" "));
    if (
      key === "fees" &&
      /\btru diem\b/.test(q) &&
      !/\bsau\b.*\bdiem\b/.test(body)
    )
      return finish("missing");
    if (
      key === "fees" &&
      /freeship|mien phi/.test(q) &&
      !/mien phi|freeship/.test(body)
    )
      return finish("missing");
    if (
      (key === "deadline" || key === "returns") &&
      (
        q.match(
          /\b(niem phong|hoa don|chua mo|khuyen mai|mien phi|serum|son moi)\b/g,
        ) ?? []
      ).some((term) => !body.includes(term))
    )
      return finish("missing");
    if (
      !topic.supports(body) ||
      (/\bcod\b/.test(q) &&
        (key === "refund" || key === "inspection") &&
        !/\bcod\b/.test(body))
    )
      return finish("missing");
    evidence.push(...parts);
  }
  const citations = distinct(evidence);
  if (
    /\bbat buoc\b/.test(q) &&
    !citations.some((c) => /\bbat buoc\b/.test(folded(c.text)))
  )
    return finish("missing");
  const bytes = Buffer.byteLength(citations.map((c) => c.text).join("\n"));
  return bytes > 4096
    ? finish("budget", [], bytes)
    : finish("supported", citations, bytes);
}

export function publishedSupport(question: string, all: Passage[]) {
  return verifyPublished(question, all, publishedRank(question, all)).citations;
}
