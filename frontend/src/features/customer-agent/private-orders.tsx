"use client";
import Link from "next/link";
import { useOrders, type Client, type Card } from "./use-agent";
import { labels, date, orderNotice, start, urlFor } from "./routes";
export function Details({ card }: { card: Card }) {
  if (card.kind === "tracking")
    return (
      <>
        <h3>
          {card.ref} · {labels[card.status]}
        </h3>
        {!card.shipments.length && <p>Chưa có dữ liệu chuyến.</p>}
        {card.shipments.map((s) => (
          <article key={s.position}>
            <strong>
              Chuyến {s.position} · {labels[s.status]}
            </strong>
            {s.handedOverAt && <p>Bàn giao {date(s.handedOverAt)}</p>}
            {s.deliveredAt && <p>Giao {date(s.deliveredAt)}</p>}
            {s.events.map((e, i) => (
              <p key={i}>
                {date(e.occurredAt)} · {labels[e.status]}
              </p>
            ))}
          </article>
        ))}
      </>
    );
  if (card.kind === "eligibility")
    return (
      <>
        <h3>{card.ref} · Điều kiện trả hàng</h3>
        {card.items.map((item) => (
          <article key={item.position}>
            <strong>
              {item.position}. {item.productName} {item.variantName}
            </strong>
            <p>Số lượng còn lại {item.availableReturnQuantity}</p>
            {item.ineligibleReason && <p>{labels[item.ineligibleReason]}</p>}
            {item.allowedRules.map((rule) => (
              <p key={rule.reasonCode}>
                {[
                  labels[rule.reasonCode],
                  rule.windowDays + " ngày (còn " + rule.daysRemaining + " ngày)",
                  rule.requiresOriginalSeal && "Còn nguyên niêm phong",
                  "Đã dùng tối đa " + rule.maxUsagePercentage + "%",
                  rule.requiresEvidenceVideo && "Cần video",
                  rule.requiresEvidenceImage && "Cần ảnh",
                  rule.allowStoreDropoff && "Nhận tại cửa hàng",
                  rule.allowCarrierPickup && "Nhận qua vận chuyển",
                  rule.requiresManualReview && "Cần xét duyệt",
                  rule.shippingFeeBearer === "CUSTOMER" ? "Khách chịu phí" : "GlowUp chịu phí",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ))}
          </article>
        ))}
        <p>Kết quả kiểm tra không phải xác nhận duyệt trả hàng.</p>
      </>
    );
  if (card.kind === "orders") return card.orders.length ? null : <p>Bạn chưa có đơn hàng.</p>;
  return <p>{orderNotice(card.kind)}</p>;
}

import { useSession } from "./use-agent";
import { postBff } from "./transport";
export function PrivateOrders() {
  const { client, key, lost } = useSession(postBff, () => crypto.randomUUID());
  return lost ? null : <OrderPanel client={client} key={key} />;
}
function OrderPanel({ client }: { client: Client }) {
  const {
    card,
    busy,
    retry,
    error: notice,
    list,
    choices,
    pick,
    again,
    waiting,
    disabled,
  } = useOrders(client);
  return (
    <section
      aria-label="Đơn hàng riêng"
      className="mx-auto my-4 max-w-xl space-y-3 rounded-2xl border p-5 text-sm [&_article]:my-3 [&_button]:mr-3 [&_button]:rounded-lg [&_button]:border [&_button]:p-2"
    >
      <h2 className="text-lg font-semibold">Đơn hàng riêng · Dữ liệu thử nghiệm</h2>
      <button disabled={busy || disabled || !!retry} onClick={list}>
        {start}
      </button>
      <Link href={urlFor("ORDERS")!} prefetch={false} className="underline">
        Trang đơn hàng
      </Link>
      <div role="status">{busy ? "Đang kiểm tra…" : notice}</div>
      {retry && (
        <button disabled={waiting} onClick={again}>
          Thử lại
        </button>
      )}
      {card && (
        <>
          <p>Kiểm tra lúc {date(card.checkedAt)}</p>
          <Details card={card} />
          {choices?.map((p) => (
            <article key={p.ref}>
              {"createdAt" in p &&
                "status" in p &&
                typeof p.createdAt === "string" &&
                typeof p.status === "string" && (
                  <p>
                    {p.ref} · {date(p.createdAt)} · {labels[p.status]}
                  </p>
                )}
              <button onClick={() => pick(p.trackChoiceId)}>Theo dõi {p.ref}</button>
              <button onClick={() => pick(p.returnChoiceId)}>Điều kiện trả {p.ref}</button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
