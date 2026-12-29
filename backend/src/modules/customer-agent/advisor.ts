import {
  shoppingTerms,
  productLine,
  shadeExclusion,
  needsClarification,
} from "./advisor-phrases";
import type { State, Answer } from "./conversations";
import { matchNames, namedFilters, referenceFilters } from "./named-product";
import type { Scope, ModelPort } from "./bedrock-transport";
import type { Catalog } from "./shopping";
import { unverified } from "./policy";
import { interpret, timed } from "./routing";
import {
  attributes,
  productTerm,
  brand,
  budget,
  categories,
  clean,
  contains,
  order,
  propose,
  shade,
  unsafe,
  type Filters,
  type Memory,
  type Proposal,
} from "./advisor-language";
import {
  card,
  ranked,
  fits,
  money,
  type Entry,
  type Source,
} from "./advisor-catalog";

const reject = (text: string) => ({
  kind: "decline",
  reason: "UNSUPPORTED",
  destination: "SEARCH",
  text,
});
const clarify = (text: string) => ({ kind: "clarify", field: "product", text });
const labels: Record<string, string> = {
  "da dau": "da dầu",
  "da kho": "da khô",
  "da nhay cam": "da nhạy cảm",
  "da hon hop": "da hỗn hợp",
  "da thuong": "da thường",
  "duong am": "dưỡng ẩm",
  "lam diu": "làm dịu",
  "kiem dau": "kiềm dầu",
  "thuan chay": "thuần chay",
  "chong nuoc": "chống nước",
  "lau troi": "lâu trôi",
  "lam sang": "làm sáng",
  li: "lì",
  "nang tone": "nâng tông",
  "huong lieu": "hương liệu",
  "mong nhe": "mỏng nhẹ",
  "nuoc tay trang": "nước tẩy trang",
  "dau tay trang": "dầu tẩy trang",
  "sua tay trang": "sữa tẩy trang",
  "sap tay trang": "sáp tẩy trang",
  thom: "thơm",
  "phuc hoi": "phục hồi",
  "diu nhe": "dịu nhẹ",
  "do cherry": "đỏ cherry",
  "hong nude": "hồng nude",
  "do ruou": "đỏ rượu",
  "do hong": "đỏ hồng",
  "nau dat": "nâu đất",
  "hong canh sen": "hồng cánh sen",
  "do gach": "đỏ gạch",
  "do dat": "đỏ đất",
  "hong cam": "hồng cam",
  sang: "sáng",
  "hong dat": "hồng đất",
  do: "đỏ",
  hong: "hồng",
  tim: "tím",
  nau: "nâu",
  den: "đen",
  "do cam": "đỏ cam",
  "do nau": "đỏ nâu",
  "hong dao": "hồng đào",
  "cam dat": "cam đất",
  con: "cồn",
  "con kho": "cồn khô",
  "dau khoang": "dầu khoáng",
  "tinh dau": "tinh dầu",
};
const sorts = {
  price_asc: "Giá tăng dần",
  price_desc: "Giá giảm dần",
  bestseller: "Bán chạy",
  newest: "Mới thêm",
  rating: "Đánh giá",
};
const cities = ["Đà Nẵng", "Hà Nội", "TP. Hồ Chí Minh"];
const filters = (f: Filters) =>
  Object.entries({
    cats: f.cats?.join(" / "),
    brand: f.brand,
    exclude: f.exclude?.length ? "Trừ " + f.exclude.join(", ") : "",
    min: f.min ? "Từ " + money(f.min) : "",
    max: f.max !== undefined ? "Đến " + money(f.max) : "",
    size: f.size ? f.size + " ml" : "",
    excludeShade: f.excludeShade
      ? "Trừ màu " + (labels[f.excludeShade] || f.excludeShade)
      : "",
    shade: f.shade ? labels[f.shade] || f.shade : "",
    term: f.term,
    needs: f.needs?.map((t) => labels[t] || t).join(", "),
    avoid: f.avoid?.map((t) => "Không " + (labels[t] || t)).join(", "),
    sort: f.sort && sorts[f.sort],
  }).flatMap(([key, value]) => (value ? [{ key, value }] : []));
function position(q: string) {
  const m =
    /\b(?:thu|loai|mau|cai|chai|son|thoi|mon|cay|lo|hop|tuyp|so|san pham|lua chon|em)\s*(?:thu )?(dau tien|dau|nhat|mot|hai|ba|[1-9])\b(?!\s*(?:ml|k|nghin|trieu))/.exec(
      q,
    );
  return m
    ? { dau: 1, "dau tien": 1, nhat: 1, mot: 1, hai: 2, ba: 3 }[m[1]] ||
        Number(m[1])
    : undefined;
}
export type PublicInput = { message?: string; choiceId?: string };
export class Advisor {
  constructor(
    private source: Source,
    private stock: Catalog["stock"],
    private port?: ModelPort,
    private observe?: (a: Record<string, string | boolean>) => void,
  ) {}
  async respond(
    state: State,
    input: PublicInput,
    scope: Scope,
  ): Promise<Answer | undefined> {
    const choice = input.choiceId
      ? state.choices.find((c) => c.id === input.choiceId)
      : undefined;
    if (input.choiceId && !choice?.command)
      return clarify("Lựa chọn đã hết hiệu lực. Bạn chọn lại giúp mình nhé.");
    const message = choice?.command ?? input.message ?? "";
    const q = shoppingTerms(clean(message)).replace(/\blipstick\b/g, "son");
    const gift =
      /\b(mua|chon|tim) qua sinh nhat\b/.test(q) &&
      !/\b(diem|xu|quyen loi|uu dai|voucher)\b/.test(q);
    const genericDetail =
      /\b(dac diem|diem (nao |gi )?noi bat)\b/.test(q) &&
      !/\b(tich|doi|xu|thuong|het han|quy doi|thanh vien|van chuyen)\b/.test(q);
    const old = interpret(
      gift
        ? q.replace(/\bqua sinh nhat\b/, "qua tang")
        : genericDetail
          ? q.replace(/\b(dac diem|diem (nao |gi )?noi bat)\b/g, "noi bat")
          : message,
      { policy: true, refs: [] },
    );
    if (/\b(ke don|tri (mun|nam|benh)|dieu tri|chan doan)\b/.test(q))
      return reject(
        "Mình không thể chẩn đoán hoặc kê thuốc. Bạn nên hỏi bác sĩ da liễu. Mình có thể giúp tra thành phần sản phẩm.",
      );
    if (old.tool === "navigation") return;
    // A reward transfer mentioning an account is never a public lookup.
    // Keep both the message and all account identifiers on the server.
    if (
      /\btai khoan\b/.test(q) &&
      /\b(chuyen|tang|gui|nhuong)\b/.test(q) &&
      /\b(diem|xu)\b/.test(q)
    )
      return unverified();
    // "khuyết điểm" and "bóng da" can occur inside a public product title.
    // Keep payment, loyalty and off-topic signals outside the matched title.
    const collision =
      this.source.titles &&
      !choice &&
      !unsafe(message) &&
      /\b(diem|bong da)\b/.test(q)
        ? matchNames(message, await this.source.titles())
        : undefined;
    const outsideTitle =
      collision?.ids.length === 2
        ? collision.rest.replace(
            /\b(khac (nhau |biet )?(o )?diem (gi|nao)|diem (khac (nhau|biet)|giong nhau))\b/g,
            "so sanh",
          )
        : (collision?.rest ?? q);
    const titleOnly =
      !!collision?.ids.length &&
      !/\b(diem|bong da|xu)\b/.test(outsideTitle) &&
      interpret(outsideTitle, { policy: true, refs: [] }).tool !==
        "search_policy";
    if (
      (!titleOnly && /\bbong da\b/.test(q)) ||
      /\b(laptop|dien thoai thong minh|may tinh|thoi tiet|gia vang|ve may bay|viet code|dat don|dat mua giup)\b/.test(
        q,
      )
    )
      return reject(
        "Mình có thể tư vấn mỹ phẩm và kiểm tra thông tin tại GlowUp. Bạn đang muốn tìm món nào?",
      );
    if (needsClarification(q))
      return clarify(
        "Mình chưa có căn cứ để cam kết hiệu quả hay độ an toàn này. Bạn muốn xem thành phần hoặc thông tin loại da trên sản phẩm không?",
      );
    if (
      unsafe(message) ||
      /\b(wishlist|yeu thich|gio hang|ma don|don cua|khong (tim|mua|muon mua)|don hang cua|them vao gio)\b/.test(
        q,
      )
    )
      return reject(
        "Mình chỉ hỗ trợ tư vấn mua sắm công khai. Vui lòng bỏ thông tin riêng tư hoặc dùng chức năng tài khoản.",
      );
    if (
      old.tool === "search_policy" &&
      !titleOnly &&
      (collision?.ids.length || !/\b(trang diem|ke mat|kem nen)\b/.test(q))
    )
      return;
    if (
      /^(xin chao|chao|hi|hello|alo|shop oi|cam on|thank|thanks|tu van)( shop| ban| glowup| minh| nhe| a| em| toi| oi| can| tu van| mot chut| giup|,)*$/.test(
        q,
      ) ||
      /^(minh |toi )?(can|muon) (duoc )?tu van( mot chut)?$/.test(q)
    ) {
      state.choices = [
        { id: "", label: "Tìm son", command: "Tìm son" },
        { id: "", label: "Chăm sóc da", command: "Tư vấn chăm sóc da" },
      ];
      return clarify(
        "Chào bạn! Bạn đang tìm món gì, hoặc muốn mình tư vấn theo loại da và ngân sách?",
      );
    }
    const m: Memory = structuredClone(
      state.advisor ?? { filters: {}, seen: [] },
    );
    const f = m.filters;
    const buttons: State["choices"] = [];
    const add = (label: string, command: string, variantId?: string) =>
      buttons.push({ label, command, id: "", variantId });
    const finish = (
      action: string,
      text: string,
      entries: Entry[] = [],
      detail = false,
      stock?: object,
    ): Answer => {
      const cards = entries.map((p) => card(p, f, detail));
      if (
        cards.length ||
        action === "search_products" ||
        action === "refine_search" ||
        action === "recommend_products"
      ) {
        state.visible = entries.map((p, i) => ({
          id: p.id,
          ref: cards[i].ref,
          slug: p.slug,
          name: p.name,
          variants: p.variants.map((v) => ({
            id: v.id,
            ml: v.ml,
            priceVnd: v.priceVnd,
          })),
        }));
      }
      state.advisor = m;
      state.choices = buttons;
      this.observe?.({ action });
      return {
        kind: "advisor",
        action,
        text,
        cards,
        filters: filters(f).map((x) => x.value),
        ...(stock ? { stock } : {}),
      };
    };
    const ask = (text: string) => finish("clarify", text);
    if (
      this.source.titles &&
      !choice &&
      !/\b(ton kho|kiem tra kho|cua hang|showroom|con hang o|thuoc|chua benh|benh|viem da|bac si|dieu tri)\b/.test(
        q,
      )
    ) {
      const asksDetails =
        /\b(cach dung|dung (?:ra |nhu )?(?:sao|the nao|nao)|dap nhu the nao|huong dan dung|su dung|buoc nao|(?:boi|thoa) (?:sao|the nao|nhu the nao|luc nao)|thanh phan|chua|chat (gi|nao)|gom nhung gi|cong dung|noi bat|co gi (hay|dac biet)|gioi thieu|cho (minh|em|toi) biet ve|xem thong tin|chi tiet|tac dung)\b/;
      const ordinal =
        position(q) ??
        (/\b(mau|loai|cai|thoi|chai|lo|hop|mon|cay) sau\b/.test(q)
          ? 2
          : undefined);
      const named =
        q.split(/\s+/).length >= 3
          ? (collision ?? matchNames(message, await this.source.titles()))
          : undefined;
      const detail = asksDetails.test(named?.rest ?? q);
      const reference =
        !named && detail && ordinal && state.visible[ordinal - 1];
      if (named || reference) {
        const ids = named?.ids ?? (reference ? [reference.id] : []);
        const rest = named?.rest ?? q;
        const requested = named
          ? namedFilters(rest)
          : referenceFilters(m.filters, rest);
        if (
          !ids.length ||
          !requested ||
          (ids.length === 1 &&
            /\b(so sanh|so giup|so gia|phan van|giua .+ (va|voi)|cai nao re hon)\b/.test(
              rest,
            ))
        )
          return ask(
            "Bạn cho mình tên đầy đủ và phiên bản muốn xem để mình đối chiếu nhé.",
          );
        if (reference) Object.assign(f, requested);
        if (named) {
          for (const key of Object.keys(f)) delete f[key as keyof Filters];
          Object.assign(f, requested);
          delete m.selected;
          delete m.focus;
          delete state.budget;
          delete state.pending;
        }
        const live = await this.source.products(f, ids);
        const found = ids.flatMap((id) => live.filter((p) => p.id === id));
        if (
          found.length !== ids.length ||
          (reference &&
            (found[0].name !== reference.name ||
              found[0].slug !== reference.slug)) ||
          (named && matchNames(message, found)?.ids.join() !== ids.join())
        ) {
          state.visible = [];
          return ask(
            "Mình chưa xác minh được đúng sản phẩm này trong danh mục hiện tại. Bạn kiểm tra lại tên giúp mình nhé.",
          );
        }
        const hits = found.flatMap((p) => ranked([p], f));
        if (hits.length !== ids.length) {
          state.visible = [];
          return ask(
            "Mình chưa xác minh được phiên bản của " +
              found.map((p) => p.name).join(" và ") +
              " đáp ứng đủ điều kiện bạn đưa ra. Bạn có muốn xem các phiên bản khác không?",
          );
        }
        m.seen = ids;
        if (hits.length === 2) {
          add("Chi tiết lựa chọn 1", "Chi tiết loại thứ nhất");
          add("Chi tiết lựa chọn 2", "Chi tiết loại thứ hai");
          return finish(
            "compare_products",
            hits
              .map(
                (p, i) =>
                  i +
                  1 +
                  ". " +
                  p.name +
                  " · " +
                  p.category +
                  ", từ " +
                  money(p.variants[0].priceVnd) +
                  ".",
              )
              .join("\n"),
            hits,
          );
        }
        const p = hits[0];
        const how =
          /\b(cach dung|dung (?:ra |nhu )?(?:sao|the nao|nao)|dap nhu the nao|huong dan dung|su dung|buoc nao|(?:boi|thoa) (?:sao|the nao|nhu the nao|luc nao))\b/.test(
            rest,
          );
        const ingredients =
          /\b(thanh phan|chua|chat (gi|nao)|gom nhung gi)\b/.test(rest);
        const alcohol = /\b(chua|co) (con|alcohol)\b/.test(rest);
        const answer = alcohol
          ? "Bạn xem danh sách thành phần công bố bên dưới. Mình chưa thể kết luận sản phẩm có hay không có cồn chỉ từ tên sản phẩm."
          : how && !p.how
            ? "Mình chưa xác minh được cách dùng cho đúng sản phẩm này. Bạn kiểm tra hướng dẫn trên bao bì nhé."
            : ingredients && !p.ingredients.length
              ? "Trang sản phẩm chưa có danh sách thành phần để đối chiếu."
              : detail
                ? "Bạn xem thông tin đã công bố của " +
                  p.name +
                  " bên dưới nhé."
                : p.name +
                  " có giá từ " +
                  money(p.variants[0].priceVnd) +
                  " theo các phiên bản phù hợp.";
        add("Xem phiên bản", "Phiên bản loại thứ nhất");
        return finish(
          detail ? "get_product_details" : "search_products",
          answer,
          hits,
          detail,
        );
      }
    }
    const db = await this.source.dictionary();
    const localCats = categories(q, db),
      explicitBrand = brand(q, db);
    if (/\bcọ phấn/u.test(message.toLowerCase()))
      localCats.splice(0, localCats.length, "Cọ trang điểm");
    const amount = budget(q);
    if (/\b(benh|bac si|di ung nang|tri lieu|thuoc uong|viem da)\b/.test(q))
      return reject(
        "Mình không thể chẩn đoán hoặc kê thuốc. Bạn nên hỏi bác sĩ da liễu.",
      );
    const attrs = attributes(q);
    if (
      !localCats.length &&
      !explicitBrand &&
      !f.cats?.length &&
      /\b(qua tang|tang (ban|me|chi|em|vo)|mua qua|chon qua|cham soc da|skincare)\b/.test(
        q,
      )
    ) {
      if (amount.max) f.max = amount.max;
      if (amount.min) f.min = amount.min;
      if (attrs.needs.length) f.needs = attrs.needs;
      const gift = /\b(qua|tang)\b/.test(q);
      for (const label of gift
        ? ["Son dưỡng", "Dưỡng thể", "Mặt nạ"]
        : ["Sữa rửa mặt", "Kem dưỡng da", "Chống nắng"])
        add(label, "Tìm " + label);
      return ask(
        gift
          ? "Bạn muốn tặng món chăm sóc môi, dưỡng thể hay mặt nạ? Mình sẽ giữ ngân sách khi bạn chọn."
          : "Bạn đang cần làm sạch, dưỡng ẩm hay chống nắng? Cho mình biết thêm loại da để chọn sát hơn nhé.",
      );
    }
    if (amount.invalid || /\b0 (?:son|serum|san pham)\b/.test(q))
      return clarify("Bạn cho mình một khoảng giá và số lượng hợp lệ nhé.");
    const city = /\bda nang\b/.test(q)
      ? cities[0]
      : /\bha noi\b/.test(q)
        ? cities[1]
        : /\b(ho chi minh|hcm|tphcm|sai gon)\b/.test(q)
          ? cities[2]
          : undefined;
    let proposal: Proposal | undefined;
    // An explicit number-only correction already has a validated price and
    // an existing product scope. A new category or other intent still goes to the model.
    const priceOnly =
      !!state.advisor &&
      (amount.min !== undefined || amount.max !== undefined) &&
      /^(?:(?:chi lay|thoi|tang|ha|giam) )?(?:(?:ngan sach|gia) )?(?:(?:toi da|toi thieu|len|xuong|duoi|tren|khong qua|tu|tam|khoang) )?\d[\d.,]*\s*(?:k|tr|trieu|ngan|nghin|dong|d|vnd)?(?:\s*(?:-|den|toi)\s*\d[\d.,]*\s*(?:k|tr|trieu|ngan|nghin|dong|d|vnd))?(?: di| nhe| thoi)?$/.test(
        q,
      );
    const localAction =
      choice ||
      priceOnly ||
      /^(xem them|tiep|so sanh|ha noi|da nang|tp. ho chi minh|\d+ ?ml)$/.test(
        q,
      );
    if (!localAction && this.port) {
      try {
        proposal = await propose(
          this.port,
          scope,
          message,
          db,
          m,
          state.visible.length,
        );
      } catch {}
      this.observe?.({ proposal: proposal?.action ?? "unavailable" });
    }
    if (!(await scope.current())) throw Error("STALE");
    const next =
      /\b(xem them|them mau|con (?:loai|mau|son|san pham) nao khac|trang sau|tiep theo|tiep)\b/.test(
        q,
      );
    const similar = /\b(tuong tu|thay the|giong|re hon)\b/.test(q);
    const pick =
      position(q) ??
      (proposal?.index && /\b(dau|cuoi|thu|so|tren)\b/.test(q)
        ? proposal.index
        : undefined);
    const focus = pick
      ? state.visible[pick - 1]
      : (state.visible.find((i) => i.id === m.focus) ??
        (state.visible.length === 1 ? state.visible[0] : undefined));
    const removing = choice?.command?.startsWith("remove:")
      ? (choice.command.slice(7) as keyof Filters)
      : undefined;
    const cmp =
      /\b(so sanh|khac nhau|doi chieu|nen chon (?:cai|loai) nao|mau nao re hon)\b/.test(
        q,
      ) ||
      (proposal?.action === "compare_products" &&
        /\b(hai|cap|hon|versus|vs)\b/.test(q));
    const allVariants =
      /\b(mau nao|mau gi|bang mau|nhung mau|mau sac|dung tich nao|cac size|bien the|tong nao|tone nao)\b/.test(
        q,
      ) && !next;
    const details =
      /\b(thanh phan|cach dung|su dung|thong so|cong dung|chi tiet|gia bao nhieu|bao nhieu tien|tai sao|vi sao|ly do)\b/.test(
        q,
      );
    const size = q.match(/\b(\d{1,4})\s*ml\b/)?.[1];
    const stock =
      !!choice?.variantId ||
      /\b(ton kho|con hang|het hang|con khong|o dau con|kiem tra ton|con o|con tai)\b/.test(
        q,
      ) ||
      !!(city && (m.awaitStock || /\b(con|het|co hang)\b/.test(q))) ||
      !!(m.awaitStock && (size || shade(q))) ||
      (proposal?.action === "check_stock" && /\b(kho|hang|con|het)\b/.test(q));
    const term = productTerm(q);
    const line = explicitBrand
      ? productLine(q, clean(explicitBrand))
      : undefined;
    const different =
      localCats.length > 0 && localCats.some((c) => !f.cats?.includes(c));
    const seeVisible =
      state.visible.length > 0 &&
      !removing &&
      !next &&
      !different &&
      !line &&
      (cmp ||
        stock ||
        allVariants ||
        (details && !term) ||
        (pick && !similar) ||
        (proposal?.action === "get_product_details" &&
          !!focus &&
          !localCats.length &&
          !amount.max &&
          !amount.min &&
          !attrs.needs.length &&
          !explicitBrand));
    if (seeVisible) {
      if (pick && !focus)
        return ask("Bạn chọn lại số thứ tự trên danh sách hiện tại nhé.");
      if (cmp) {
        const requested = [
          ...q.matchAll(
            /(?:thu|loai|chai|mon|cai|so)\s*(nhat|mot|hai|ba|[123])\b/g,
          ),
        ].map((x) => position(x[0])!);
        const alt = q.match(/\b([123]) (?:va|voi|so voi) ([123])\b/);
        if (alt && requested.length < 2)
          requested.splice(0, requested.length, Number(alt[1]), Number(alt[2]));
        const pair =
          requested.length === 2
            ? requested.map((n) => state.visible[n - 1])
            : state.visible.slice(0, 2);
        if (!pair[0] || !pair[1] || pair[0].id === pair[1].id)
          return ask("Bạn muốn so sánh hai sản phẩm nào?");
        const rows = await this.source.products(
          {},
          pair.map((p) => p.id),
        );
        const items = pair
          .map((i) => rows.find((r) => r.id === i.id && i.slug === r.slug))
          .map((p) => p && ranked([p], f)[0]);
        if (!items[0] || !items[1])
          return ask(
            "Giá hoặc biến thể đã thay đổi. Bạn hãy tìm lại để so sánh.",
          );
        const [a, b] = items as Entry[];
        const common = a.variants.find(
          (x) => x.ml && b.variants.some((y) => y.ml === x.ml),
        );
        const av = common ?? a.variants[0],
          bv = common ? b.variants.find((x) => x.ml === av.ml)! : b.variants[0];
        const diff = av.priceVnd - bv.priceVnd;
        const difference = (p: Entry, other: Entry) =>
          p.tags
            .filter(
              (t) => !other.tags.includes(t) && clean(t) !== clean(p.category),
            )
            .slice(0, 2)
            .join(", ");
        const contrasts = [difference(a, b), difference(b, a)].flatMap(
          (tags, i) =>
            tags ? ["Lựa chọn " + (i + 1) + " có nhãn " + tags + "."] : [],
        );
        const basis = common
          ? "Cùng dung tích " + common.ml + " ml"
          : "Giá thấp nhất mỗi sản phẩm trong bộ lọc, có thể khác quy cách";
        m.focus = undefined;
        m.selected = undefined;
        m.awaitStock = false;
        add("Xem lựa chọn 1", "Chi tiết loại thứ nhất");
        add("Xem lựa chọn 2", "Chi tiết loại thứ hai");
        return finish(
          "compare_products",
          basis +
            ". " +
            (diff === 0
              ? "Hai mức giá bằng nhau."
              : "Lựa chọn " +
                (diff < 0 ? 1 : 2) +
                " rẻ hơn " +
                money(Math.abs(diff)) +
                ".") +
            (contrasts.length ? " " + contrasts.join(" ") : ""),
          [
            { ...a, variants: [av] },
            { ...b, variants: [bv] },
          ],
          true,
        );
      }
      if (!focus) {
        state.visible.forEach((p, i) =>
          add(
            "Lựa chọn " + (i + 1),
            (stock ? "Kiểm tra tồn" : allVariants ? "Bảng màu" : "Chi tiết") +
              " loại thứ " +
              (i + 1),
          ),
        );
        if (stock) {
          m.city = city;
          m.awaitStock = true;
        }
        return ask("Bạn đang hỏi sản phẩm nào trong danh sách vừa rồi?");
      }
      const p = (await this.source.products({}, [focus.id])).find(
        (p) => p.id === focus.id && p.slug === focus.slug,
      );
      if (!p) return ask("Sản phẩm đã thay đổi, bạn hãy chọn lại nhé.");
      if (m.focus !== focus.id) m.selected = undefined;
      m.focus = focus.id;
      const valid = p.variants
        .filter((v) => fits(v, f))
        .sort((a, b) => a.priceVnd - b.priceVnd);
      if (stock) {
        m.awaitStock = true;
        if (city) m.city = city;
        const shadeValue =
          shade(q) ??
          (proposal?.shade && /\b(mau|tone|shade)\b/.test(q)
            ? proposal.shade
            : undefined);
        const exact =
          choice?.variantId ?? (!size && !shadeValue ? m.selected : undefined);
        const options = exact
          ? p.variants.filter((v) => v.id === exact)
          : valid.filter(
              (v) =>
                (!size || v.ml === Number(size)) &&
                (!shadeValue || contains(clean(v.label), shadeValue)),
            );
        if (!options.length) {
          m.selected = undefined;
          return ask(
            "Chưa xác minh được biến thể này. Bạn chọn lại màu hoặc dung tích nhé.",
          );
        }
        if (options.length > 1) {
          options.forEach((v) => add(v.label, "Kiểm tra tồn", v.id));
          return ask("Bạn muốn kiểm tra " + p.name + " phiên bản nào?");
        }
        const v = options[0];
        m.selected = v.id;
        if (!m.city) {
          cities.forEach((c) => add(c, c));
          return ask("Bạn muốn kiểm tra " + v.label + " tại thành phố nào?");
        }
        const location = m.city;
        let status = "unknown";
        try {
          const { rows, complete } = await timed(
            () => this.stock(p.id, v.id, location),
            Math.min(2300, scope.deadline - Date.now() - 800),
          );
          if (
            rows.some((r) => r.hasInventory && Number(r.availableQuantity) > 0)
          )
            status = "in_stock";
          else if (
            complete &&
            rows.length &&
            rows.every((r) => r.hasInventory && r.availableQuantity === 0)
          )
            status = "out_of_stock";
        } catch {}
        m.awaitStock = false;
        return finish(
          "check_stock",
          location +
            " · " +
            (status === "in_stock"
              ? "Còn hàng."
              : status === "out_of_stock"
                ? "Đã hết hàng."
                : "Chưa xác minh được tồn tại cửa hàng.") +
            (fits(v, f) ? "" : " Giá mới ngoài ngân sách."),
          [{ ...p, variants: [v] }],
          false,
          { status, city: location, checkedAt: new Date().toISOString() },
        );
      }
      if (!valid.length)
        return ask(
          "Không còn biến thể khớp bộ lọc. Bạn muốn đổi ngân sách không?",
        );
      m.awaitStock = false;
      if (allVariants) {
        valid.forEach((v) => add(v.label, "Kiểm tra tồn", v.id));
      } else {
        add("Chọn phiên bản", "Xem các biến thể");
        add("Kiểm tra tồn", "Kiểm tra tồn");
        add("Tìm tương tự", "Tìm tương tự");
      }
      return finish(
        allVariants ? "get_product_variants" : "get_product_details",
        allVariants
          ? "Các phiên bản đúng bộ lọc. Chọn một để tra tồn."
          : (attrs.needs.length
              ? attrs.needs.every((t) => p.tags.map(clean).includes(t))
                ? "Nhãn sản phẩm có ghi nhận tiêu chí này. "
                : "Mình chưa thấy nhãn xác nhận sản phẩm phù hợp với nhu cầu này. "
              : /\b(tai sao|vi sao|ly do)\b/.test(q)
                ? "Mình chọn " +
                  p.name +
                  " vì khớp " +
                  (filters(f)
                    .map((x) => x.value)
                    .join(", ") || p.category) +
                  ". Giá phù hợp thấp nhất là " +
                  money(valid[0].priceVnd) +
                  ". "
                : "Thông tin từ trang sản phẩm. ") +
              (/\b(cach dung|su dung)\b/.test(q) && !p.how
                ? "Trang sản phẩm chưa có hướng dẫn sử dụng. Bạn hãy kiểm tra hướng dẫn trên bao bì. "
                : "") +
              (q.includes("thong so") && !p.specs
                ? "Mình chỉ xác minh được quy cách ghi trên từng phiên bản. "
                : "") +
              (!p.ingredients.length && q.includes("thanh phan")
                ? "Chưa có danh sách thành phần."
                : ""),
        [{ ...p, variants: valid }],
        !allVariants,
      );
    }
    if (
      (cmp || stock || allVariants || details) &&
      !localCats.length &&
      !explicitBrand &&
      !term &&
      !state.visible.length
    )
      return ask("Bạn cho mình tên sản phẩm hoặc danh mục để tìm trước nhé.");
    const sort = order(q);
    const newCats = localCats.length
      ? localCats
      : !sort &&
          !explicitBrand &&
          !term &&
          !attrs.needs.length &&
          !next &&
          !removing &&
          !state.visible.length &&
          proposal?.category &&
          proposal.action !== "decline" &&
          /\b(duong|son|da|toc|mat|moi|trang diem|makeup|kem|rua|sua|phan|skincare|lip|goi)\b/.test(
            q,
          )
        ? [proposal.category]
        : [];
    if (newCats.length) {
      if (
        f.cats?.length &&
        !newCats.some((c) => f.cats!.includes(c)) &&
        !/\b(giu|cung ngan sach)\b/.test(q)
      ) {
        const { min, max } = f;
        Object.keys(f).forEach((k) => delete f[k]);
        if (/\b(doi|chuyen|thoi|van|giu)\b/.test(q)) {
          f.min = min;
          f.max = max;
        }
      }
      f.cats = newCats;
    }
    const excludedCategories = categories(
      q
        .match(
          /\b(?:khong (?:thich|lay|chon|muon)|tru|loai tru) ([a-z ]+)/,
        )?.[1]
        ?.split(/,| nhung | co | va /)[0] ?? "",
      db,
    );
    if (excludedCategories.length && f.cats) {
      f.cats = f.cats.filter((c) => !excludedCategories.includes(c));
      if (!f.cats.length) return ask("Bạn muốn xem loại sản phẩm nào khác?");
    }
    const exclude =
      !shadeExclusion(q) &&
      !excludedCategories.length &&
      /\b(bo|tru|khong (?:lay|chon|thich|muon)|loai tru)\b/.test(q);
    const brandName =
      explicitBrand ?? (proposal?.brand && brand(proposal.brand, db));
    if (exclude && (brandName || /hang (do|nay)/.test(q))) {
      const b = brandName || f.brand;
      if (!b) return ask("Bạn muốn bỏ thương hiệu nào?");
      f.exclude = [...new Set([...(f.exclude || []), b])];
      if (f.brand === b) delete f.brand;
    } else if (brandName) {
      f.brand = brandName;
      f.exclude = f.exclude?.filter((x) => x !== brandName);
    }
    if (sort) f.sort = sort;
    if (amount.min !== undefined || amount.max !== undefined) {
      f.min = amount.min;
      f.max = amount.max;
    }
    if (
      /khong (?:gioi han|can quan tam) (gia|ngan sach)|bo (gioi han gia|ngan sach)/.test(
        q,
      )
    ) {
      delete f.min;
      delete f.max;
    }
    if (attrs.needs.length)
      f.needs = [
        ...new Set([
          ...(f.needs ?? []).filter(
            (t) =>
              (!t.startsWith("da ") ||
                !attrs.needs.some((v) => v.startsWith("da "))) &&
              (!t.endsWith(" tay trang") ||
                !attrs.needs.some((v) => v.endsWith(" tay trang"))),
          ),
          ...attrs.needs,
        ]),
      ];
    if (attrs.avoid.length) {
      f.avoid = [...new Set([...(f.avoid ?? []), ...attrs.avoid])];
      if (f.term && attrs.avoid.includes(f.term)) delete f.term;
      f.needs = f.needs?.filter((t) => !attrs.avoid.includes(t));
    }
    if (attrs.needs.length)
      f.avoid = f.avoid?.filter((t) => !attrs.needs.includes(t));
    const color =
      shade(q) ??
      (proposal?.shade &&
      !attrs.needs.length &&
      /\b(mau|tone|tong|shade)\b/.test(q) &&
      !allVariants
        ? proposal.shade
        : undefined);
    if (color) {
      if (shadeExclusion(q)) {
        f.excludeShade = color;
        delete f.shade;
      } else {
        f.shade = color;
        delete f.excludeShade;
      }
    }
    if (size) f.size = Number(size);
    if (term && !attrs.avoid.includes(term)) {
      f.term = term;
      f.avoid = f.avoid?.filter((t) => t !== term);
    }
    if (
      line &&
      !attributes(line).needs.length &&
      !attributes(line).avoid.length
    )
      f.term = line;
    const unknownBrand = q.match(/\b(?:hang|thuong hieu|cua) ([a-z0-9]+)/)?.[1];
    const missing =
      !brandName &&
      unknownBrand &&
      !/^(moi|ban|con|do|nay|khac|nao|gi|minh|toi|em|shop|hang|glowup)$/.test(
        unknownBrand,
      )
        ? unknownBrand
        : undefined;
    if (missing && !brandName) f.term = missing;
    const kw = proposal?.keyword;
    if (
      kw &&
      !sort &&
      !amount.max &&
      !amount.min &&
      !attrs.needs.length &&
      !attrs.avoid.length &&
      !term &&
      !missing &&
      !explicitBrand &&
      !categories(kw, db).length &&
      !attributes(kw).needs.length &&
      !attributes(kw).avoid.length &&
      !color &&
      !/\d|\b(da|gia|moi|re|duoi|ban|them|tien|chon|cao|hang|tuong tu|trang diem|co|toi|minh|tot|son|san pham)\b/.test(
        kw,
      ) &&
      !next &&
      !similar &&
      !removing
    )
      f.term = kw;
    if (
      proposal?.brand &&
      !brandName &&
      !missing &&
      !next &&
      !similar &&
      !categories(proposal.brand, db).length &&
      !attributes(proposal.brand).needs.length &&
      !attributes(proposal.brand).avoid.length &&
      !attrs.needs.length &&
      !attrs.avoid.length &&
      contains(q, proposal.brand) &&
      !color &&
      !sort &&
      !term &&
      !/\d+\s*k|\b(da|gia|son|kem|san pham|shop|mau|hang|thuong hieu|toi|tu|co|toi da|thu|tien|tim)\b/.test(
        proposal.brand,
      )
    )
      f.term = proposal.brand;
    if (
      !f.cats?.length &&
      !f.brand &&
      !f.term &&
      !f.needs?.length &&
      !f.avoid?.length &&
      !f.sort &&
      !f.shade &&
      proposal?.action === "decline"
    )
      return ask("Bạn muốn mình tìm loại mỹ phẩm nào trong ngân sách này?");
    const count = q.match(
      /\b(mot|hai|ba|[1-9]) (?:loai|chai|mon|san pham|serum|son|kem|thoi|lua chon)\b/,
    )?.[1];
    if (count)
      f.limit = Math.min(3, { mot: 1, hai: 2, ba: 3 }[count] || Number(count));
    if (removing) delete f[removing];
    if (q.includes("xoa bo loc")) {
      m.filters = {};
      m.seen = [];
      state.visible = [];
      m.focus = undefined;
      m.awaitStock = false;
      return ask("Đã xóa bộ lọc. Bạn muốn tìm món gì tiếp theo?");
    }
    if (similar && q.includes("re hon")) {
      const prices = (focus ? [focus] : state.visible).flatMap((i) =>
        i.variants.map((v) => v.priceVnd).filter((n): n is number => n != null),
      );
      if (prices.length)
        f.max = Math.min(f.max ?? Infinity, Math.min(...prices) - 1);
    }
    if (
      !filters(f).length ||
      (!next &&
        !similar &&
        !removing &&
        !newCats.length &&
        !explicitBrand &&
        !color &&
        !amount.min &&
        !amount.max &&
        !term &&
        !sort &&
        !attrs.needs.length &&
        !attrs.avoid.length &&
        !missing &&
        !kw &&
        !exclude &&
        !/ngan sach|goi y|tu van|tim|mua|lua chon/.test(q) &&
        !["refine_search", "recommend_products", "search_products"].includes(
          proposal?.action ?? "",
        ))
    )
      return ask(
        "Bạn muốn tìm sản phẩm gì? Bạn có thể nói tên, loại da, màu hoặc khoảng giá.",
      );
    if (!next && !similar) m.seen = [];
    const skip = new Set(
      similar ? [...m.seen, ...state.visible.map((v) => v.id)] : m.seen,
    );
    const hits = ranked(await this.source.products(f), f).filter(
      (i) => !skip.has(i.id),
    );
    const result = hits.slice(0, f.limit ?? 3);
    let question = "";
    if (
      hits.length > 1 &&
      !next && !similar && !removing &&
      (!state.visible.length || newCats.length) &&
      !f.term && !f.sort
    ) {
      if (f.cats?.includes("Son kem") && f.cats.includes("Son thỏi"))
        question = "Bạn thích son kem hay son thỏi?";
      else if (!f.min && !f.max && hits.length > result.length)
        question = "Ngân sách của bạn khoảng bao nhiêu? Ví dụ, dưới 300k.";
      else if (
        !f.needs?.length &&
        f.cats?.some((c) => /serum|kem dưỡng da|sữa rửa mặt|kem chống nắng/i.test(c)) &&
        hits.length > result.length
      )
        question = "Da bạn thuộc loại nào, chẳng hạn da dầu, da khô hay da hỗn hợp?";
    }
    m.seen = [...skip, ...result.map((p) => p.id)];
    m.selected = undefined;
    m.focus = undefined;
    m.city = undefined;
    m.awaitStock = false;
    if (result.length === 1 && allVariants) {
      m.focus = result[0].id;
      result[0].variants.forEach((v) => add(v.label, "Kiểm tra tồn", v.id));
      return finish(
        "get_product_variants",
        "Các phiên bản đúng bộ lọc. Chọn một để tra tồn.",
        result,
      );
    }
    if (result.length > 1) add("So sánh 1 và 2", "So sánh");
    result.forEach((p, i) =>
      add(
        "Xem " +
          (p.variants.length > 1 ? "phiên bản" : "chi tiết") +
          " " +
          (i + 1),
        (p.variants.length > 1 ? "Xem các biến thể" : "Chi tiết") +
          " loại thứ " +
          (i + 1),
      ),
    );
    if (hits.length > result.length) add("Xem thêm", "Xem thêm");
    if (result.length) add("Tìm tương tự", "Tìm tương tự");
    for (const { key, value } of filters(f))
      if (key !== "cats")
        add(
          "Bỏ " +
            (key === "max"
              ? "giá tối đa"
              : key === "min"
                ? "giá tối thiểu"
                : value),
          "remove:" + key,
        );
    add("Xóa bộ lọc", "Xóa bộ lọc");
    const action =
      next || similar || removing || (state.advisor && !newCats.length)
        ? "refine_search"
        : f.needs?.length || proposal?.action === "recommend_products"
          ? "recommend_products"
          : "search_products";
    const note =
      f.sort === "newest"
        ? "Xếp theo ngày thêm vào GlowUp. Mình chưa có ngày ra mắt của hãng. "
        : "";
    return finish(
      action,
      note +
        (result.length
          ? (hits.length > result.length
              ? `Mình đang hiển thị ${result.length} trong ${hits.length} sản phẩm phù hợp${next ? " còn lại" : ""}. `
              : `Mình tìm thấy ${result.length} sản phẩm phù hợp${next ? " tiếp theo" : ""}. `) +
            (f.needs?.length
              ? "Tiêu chí đã đối chiếu gồm " +
                f.needs
                  .map((t) => (t === "li" ? "hiệu ứng lì" : labels[t] || t))
                  .join(", ") +
                ". "
              : "") +
            question
          : next
            ? "Bạn đã xem hết kết quả."
            : "Chưa tìm thấy sản phẩm có đủ dữ liệu khớp các điều kiện này. Bạn muốn thay đổi tiêu chí nào?"),
      result,
    );
  }
}
