import { BedrockTurn } from "./bedrock-turn";
import type { ModelPort, Scope } from "./bedrock-transport";
import { randomUUID } from "node:crypto";
import type { ChatDto } from "./chat.controller";
import type {
  Answer,
  Conversations,
  Item,
  State,
  Variant,
} from "./conversations";
import {
  type Budget,
  type Router,
  type SearchTrace,
  asksForStock,
  decide,
  onlyMl,
  timed,
} from "./routing";
import { type PolicySearch, unverified } from "./policy";
import type { Passage } from "./policy-source";

export type Availability = {
  complete: boolean;
  rows: { hasInventory: boolean; availableQuantity: number | null }[];
};
export interface Catalog {
  list(query: string, maxPrice: number): Promise<Item[]>;
  byIds(ids: string[]): Promise<Item[]>;
  stock(
    productId: string,
    variantId: string,
    city: string,
  ): Promise<Availability>;
}
export function stockStatus({ rows, complete }: Availability) {
  if (
    rows.some(
      (r) =>
        r.hasInventory &&
        r.availableQuantity != null &&
        r.availableQuantity > 0,
    )
  )
    return "in_stock";
  if (
    complete &&
    rows.length &&
    rows.every((r) => r.hasInventory && r.availableQuantity === 0)
  )
    return "out_of_stock";
  return "unknown";
}
const clarify = (field: string, text: string) => ({
  kind: "clarify",
  field,
  text,
});
const product = () =>
  clarify(
    "product",
    "Bạn muốn kiểm tra sản phẩm nào? Hãy tìm lại hoặc chọn từ danh sách.",
  );
const decline = () => ({
  kind: "decline",
  text: "Mình có thể tìm, so sánh serum hoặc kiểm tra tồn tại cửa hàng.",
  reason: "UNSUPPORTED",
  destination: "SEARCH",
});
const unknown = (text: string) => ({
  kind: "unknown",
  reason: "UNVERIFIED",
  destination: "SEARCH",
  text,
});
const fits = (price: number | null, b?: Budget) =>
  price != null &&
  Number.isFinite(price) &&
  price >= 0 &&
  (!b || (b.op === "LT" ? price < b.vnd : price <= b.vnd));
const sizes = (item: Item, ml: number) =>
  item.variants.filter((v) => v.ml === ml);
function priceInfo(v: Variant, b?: Budget) {
  return {
    ml: v.ml,
    priceVnd: v.priceVnd,
    ...(b && v.priceVnd != null ? { overBudget: !fits(v.priceVnd, b) } : {}),
  };
}
function clear(s: State) {
  delete s.pending;
  s.choices = [];
}
function unresolvedVariant(s: State, item: Item) {
  clear(s);
  return {
    ...unknown("Chưa phân biệt được biến thể. Vui lòng xem trang sản phẩm."),
    destination: "PRODUCT",
    slug: item.slug,
  };
}
export class Shopping {
  knowledge?: {
    answer: (
      message: string,
      scope: Scope,
      state: State,
    ) => Promise<Answer | undefined>;
    current: (a: Answer) => Promise<boolean>;
  };
  advisor?: import("./advisor").Advisor;
  constructor(
    private sessions: Conversations,
    private router: Router,
    private catalog: Catalog,
    private timeout?: number,
    private policy?: PolicySearch,
    private model?: () =>
      | {
          port: ModelPort;
          explain: boolean;
          observeSearch?: (trace: SearchTrace) => void;
        }
      | undefined,
  ) {}
  run = (guest: string, input: ChatDto) =>
    this.sessions.turn(
      guest,
      input,
      async (s, remainingMs, scope) => {
        try {
          if (this.knowledge && input.message) {
            const draft = structuredClone(s);
            const result = await timed(
              () => this.knowledge!.answer(input.message!, scope, draft),
              Math.max(1, remainingMs() - 1200),
            );
            if (result) {
              if (result.kind === "knowledge" || result.kind === "advisor") {
                clear(s);
                delete s.advisor;
                delete s.budget;
                Object.assign(s, draft);
              }
              return result;
            }
          }
          if (this.advisor) {
            const draft = structuredClone(s);
            const answer = await timed(
              () => this.advisor!.respond(draft, input, scope),
              Math.max(1, remainingMs() - 900),
            );
            if (answer) {
              Object.assign(s, draft);
              return answer;
            }
          }
          return await this.respond(s, input, remainingMs, scope);
        } catch {
          return unknown(
            "Chưa xác minh được dữ liệu. Bạn có thể mở tìm kiếm sản phẩm.",
          );
        }
      },
      async (answer, ms) => {
        if (!this.policy?.enabled) return decline();
        if (answer.kind === "knowledge") {
          try {
            if (
              this.knowledge &&
              ms > 100 &&
              (await timed(() => this.knowledge!.current(answer), ms - 50))
            )
              return;
          } catch {}
          return unverified();
        }
        if (answer.kind !== "policy" || answer.abstain) return;
        try {
          if (
            ms > 50 &&
            (await timed(
              () =>
                this.policy!.current(
                  answer.mark as string,
                  answer.citations as Passage[],
                ),
              Math.min(ms - 50, this.policy!.verificationMs ?? 1000),
            ))
          )
            return;
        } catch {
          /* A cache hit cannot replace a failed verification. */
        }
        return unverified();
      },
    );
  private async respond(
    s: State,
    { message, choiceId }: ChatDto,
    remainingMs: () => number,
    scope: Scope,
  ): Promise<Answer> {
    const refs = s.visible.map((i) => i.ref);
    const pending = s.pending;
    const choice = s.choices.find((c) => c.id === choiceId);
    if (choiceId && !choice)
      return clarify("product", "Lựa chọn đã hết hiệu lực. Vui lòng chọn lại.");
    if (choice?.compare) return this.compare(s, refs, remainingMs);
    const ml = message ? onlyMl(message) : undefined;
    if (choice || ml !== undefined) {
      if (!pending) return product();
      const item = s.visible.find((i) => i.ref === pending.ref);
      if (!item) return product();
      const variants = choice
        ? item.variants.filter((v) => v.id === choice.variantId)
        : sizes(item, ml!);
      if (variants.length > 1) return unresolvedVariant(s, item);
      if (!variants[0]?.ml) {
        if (++pending.attempts >= 2) {
          clear(s);
          return product();
        }
        return clarify(
          "ml",
          "Dung tích chưa rõ. Vui lòng chọn một dung tích trong danh sách.",
        );
      }
      return this.lookup(s, item, variants[0], pending.city, remainingMs);
    }
    const model = this.model?.();
    const explain = model?.explain;
    const enabled = () => this.model?.()?.port === model?.port;
    const canAskSize = (ref: string) => {
      const item = s.visible.find((i) => i.ref === ref);
      return (
        !!item &&
        item.variants.length > 1 &&
        !(pending?.ref === ref && pending.ml !== undefined) &&
        item.variants.every((v) => !!v.ml && sizes(item, v.ml).length === 1)
      );
    };
    const turn = model
      ? new BedrockTurn(
          model.port,
          {
            ...scope,
            enabled: (stage) =>
              enabled() &&
              (stage !== "explain" ||
                (!!this.model?.()?.explain && !!this.policy?.enabled)),
          },
          () => !!this.policy?.enabled,
          canAskSize,
        )
      : undefined;
    const d = await decide(
      turn ?? this.router,
      message!,
      {
        refs,
        city: pending?.city,
        waitingRef: pending?.ref,
        ...(this.policy?.enabled ? { policy: true } : {}),
      },
      turn ? canAskSize : undefined,
      model?.observeSearch,
      model?.port.timeouts?.decision,
    );
    if (turn && (!(await scope.current()) || !enabled())) return decline();
    if (remainingMs() <= 0) return product();
    switch (d.tool) {
      case "navigation":
        return { kind: "navigation", action: d.action, text: d.text };
      case "askSize": {
        const item = s.visible.find((i) => i.ref === d.ref);
        return item ? this.askSize(s, item, item.variants, d.city) : decline();
      }
      case "search_policy":
        if (!this.policy?.enabled) return decline();
        try {
          const limits = explain ? model?.port.timeouts : undefined;
          // Delivery revalidates the source with whatever time remains, capped at 1 s.
          const budget = Math.min(
            this.timeout ?? limits?.policy ?? 2000,
            remainingMs() - (limits?.deliveryReserve ?? 1100),
          );
          if (budget > 0) {
            const end = Date.now() + budget;
            if (!turn)
              return await timed(() => this.policy!.search(d.query), budget);
            const result = await timed(
              () =>
                this.policy!.search(
                  d.query,
                  explain
                    ? (input, current) => turn.explain(input, end, current)
                    : null,
                  limits?.policy,
                ),
              budget,
            );
            if (!explain && !result.abstain)
              turn.checkedEvidence(result.citations);
            return result;
          }
        } catch {
          /* Safe fallback for the policy branch. */
        }
        return unverified();
      case "decline":
        return this.advisor ? unverified() : decline();
      case "clarify":
        if (d.pair)
          return clarify(
            "product",
            "Vui lòng chọn đúng hai sản phẩm để so sánh.",
          );
        return d.field === "ml"
          ? clarify("ml", "Vui lòng chọn một dung tích.")
          : product();
      case "search_products": {
        clear(s);
        s.visible = [];
        s.budget = { op: d.op, vnd: d.vnd };
        const candidates = await timed(
          () => this.catalog.list(d.query, d.vnd),
          Math.max(1, remainingMs() - 1000),
        );
        const cards: Array<
          Pick<Item, "ref" | "name" | "slug"> & {
            variants: Omit<Variant, "id">[];
          }
        > = [];
        for (const source of candidates) {
          const variants = source.variants
            .filter((v) => v.ml && fits(v.priceVnd, s.budget))
            .map(({ ml, priceVnd }) => ({ ml, priceVnd }));
          if (!variants.length || s.visible.some((i) => i.id === source.id))
            continue;
          const ref = randomUUID();
          s.visible.push({ ...source, ref });
          cards.push({ ref, name: source.name, slug: source.slug, variants });
          if (cards.length === d.limit) break;
        }
        if (cards.length === 2)
          s.choices = [{ id: "", label: "So sánh", compare: true }];
        const text =
          cards.length < d.limit
            ? "Chưa tìm đủ lựa chọn có giá phù hợp trong kết quả hiện có."
            : cards.length === 2
              ? "Chọn “So sánh” để đối chiếu hai sản phẩm."
              : "Đây là các lựa chọn phù hợp với ngân sách.";
        const next = asksForStock(message!)
          ? " Mình chưa kiểm tra tồn kho. Hãy cho biết chai và nơi cần tra."
          : "";
        return { kind: "results", text: text + next, cards };
      }
      case "compare_products":
        return this.compare(s, d.refs, remainingMs);
      case "check_stock": {
        const item = s.visible.find((i) => i.ref === d.ref);
        if (!item) return product();
        const wanted =
          d.ml ?? (pending?.ref === d.ref ? pending.ml : undefined);
        const options =
          wanted === undefined ? item.variants : sizes(item, wanted);
        if (options.length === 1 && options[0].ml)
          return this.lookup(
            s,
            item,
            options[0],
            d.city,
            remainingMs,
            wanted === undefined,
          );
        return this.askSize(s, item, options, d.city, wanted);
      }
    }
  }
  private askSize(
    s: State,
    item: Item,
    options: Variant[],
    city?: string,
    wanted?: number,
  ) {
    if (
      wanted !== undefined ||
      !options.length ||
      options.some((v) => !v.ml || sizes(item, v.ml).length !== 1)
    )
      return unresolvedVariant(s, item);
    s.pending = { ref: item.ref, city, attempts: 0 };
    s.choices = [...options]
      .sort((a, b) => a.ml! - b.ml!)
      .map((v) => ({ id: "", variantId: v.id, label: v.ml + " ml" }));
    return clarify("ml", "Bạn muốn kiểm tra " + item.name + " dung tích nào?");
  }
  private async compare(s: State, refs: string[], remainingMs: () => number) {
    clear(s);
    const pair = s.visible.filter((i) => refs.includes(i.ref));
    if (pair.length !== 2) return product();
    const items = await timed(
      () => this.catalog.byIds(pair.map((i) => i.id)),
      Math.max(1, remainingMs() - 1000),
    );
    const [a, b] = pair.map((p) =>
      items.find((i) => i.id === p.id && i.slug === p.slug),
    );
    if (!a || !b)
      return unknown("Sản phẩm đã thay đổi. Hãy chọn lại hai sản phẩm.");
    const rows: Array<
      Pick<Item, "name" | "ref"> &
        ReturnType<typeof priceInfo> & { ingredients: string[] | null }
    > = [];
    for (const v of a.variants) {
      if (!v.ml || sizes(a, v.ml).length !== 1 || sizes(b, v.ml).length !== 1)
        continue;
      const other = sizes(b, v.ml)[0];
      if (!fits(v.priceVnd) || !fits(other.priceVnd)) continue;
      for (const [index, item] of [a, b].entries()) {
        rows.push({
          name: item.name,
          ref: pair[index].ref,
          ...priceInfo(index ? other : v, s.budget),
          ingredients: item.ingredients?.length ? item.ingredients : null,
        });
      }
    }
    if (!rows.length)
      return unknown(
        "Chưa có giá cùng dung tích để đối chiếu. Vui lòng chọn lại.",
      );
    // The comparison now displays this pair as choices 1 and 2.
    s.visible = pair;
    return {
      kind: "comparison",
      rows,
      text:
        "So sánh giá cùng dung tích." +
        (rows.some((r) => !r.ingredients)
          ? " Một số sản phẩm chưa có dữ liệu thành phần."
          : ""),
    };
  }
  private async lookup(
    s: State,
    item: Item,
    v: Variant,
    city: string | undefined,
    remainingMs: () => number,
    implicit = false,
  ): Promise<Answer> {
    clear(s);
    const target = {
      ref: item.ref,
      variantId: v.id,
      ml: v.ml,
      city,
      attempts: 0,
    };
    if (!city) {
      // Until the city arrives, a single option is not a choice made by the customer.
      s.pending = implicit ? { ref: item.ref, attempts: 0 } : target;
      return clarify("city", "Bạn muốn kiểm tra tại thành phố nào?");
    }
    const [fresh] = await timed(
      () => this.catalog.byIds([item.id]),
      Math.max(1, remainingMs() - 1000),
    );
    const changed = () =>
      unknown(
        "Biến thể đã thay đổi hoặc không còn hiệu lực. Vui lòng chọn lại.",
      );
    if (
      !fresh ||
      fresh.id !== item.id ||
      fresh.slug !== item.slug ||
      remainingMs() <= 0
    )
      return changed();
    // A saved choice identifies the old SKU, but its size must still identify it uniquely.
    const variants = sizes(fresh, v.ml!);
    if (
      variants.length > 1 ||
      fresh.variants.some((option) => option.id === v.id && !option.ml)
    )
      return unresolvedVariant(s, fresh);
    if (variants[0]?.id !== v.id) return changed();
    if (implicit && fresh.variants.length !== 1) {
      item.variants = fresh.variants;
      return this.askSize(s, item, item.variants, city);
    }
    const data = {
      ref: item.ref,
      name: fresh.name,
      city,
      ...priceInfo(variants[0], s.budget),
    };
    const warning = data.overBudget
      ? " Giá mới vượt ngân sách."
      : data.priceVnd === null
        ? " Chưa xác minh được giá."
        : "";
    let status: ReturnType<typeof stockStatus> = "unknown";
    try {
      // Reserve time for the final session write even after a slow price lookup.
      const waitMs = Math.min(this.timeout ?? 2000, remainingMs() - 100);
      if (waitMs > 0)
        status = stockStatus(
          await timed(() => this.catalog.stock(item.id, v.id, city), waitMs),
        );
    } catch {
      /* preserve price even if inventory fails */
    }
    if (status === "unknown") {
      s.pending = target;
      s.choices = [{ id: "", variantId: v.id, label: "Tra lại" }];
      return {
        ...unknown("Chưa xác minh được tồn tại cửa hàng." + warning),
        ...data,
        destination: "PRODUCT",
        slug: fresh.slug,
      };
    }
    return {
      kind: "stock",
      ...data,
      status,
      checkedAt: new Date().toISOString(),
      text: (status === "in_stock" ? "Còn hàng." : "Đã hết hàng.") + warning,
    };
  }
}
