"use client";

import type { Reply } from "./contract";
import { PrivateWish } from "./private-wish";
import { type Client, useSession, useShopping } from "./use-agent";
import { postBff } from "./transport";
import { actions, canSave, price, summary, urlFor } from "./routes";
import styles from "./assistant.module.css";
export function Answer({ reply: r }: { reply: Reply }) {
  return (
    <section data-testid="answer" className={styles.answer}>
      <p>{summary(r)}</p>
      {r.kind === "advisor" && (
        <>
          {r.filters.length > 0 && (
            <div className={styles.facets}>
              {r.filters.map((label, i) => (
                <span key={i}>{label}</span>
              ))}
            </div>
          )}
          {r.stock && (
            <small>Kiểm tra lúc {new Date(r.stock.checkedAt).toLocaleTimeString("vi-VN")}</small>
          )}
          {r.cards.map((c, i) => (
            <article className={styles.pick} key={c.ref}>
              <a href={urlFor("PRODUCT", c.slug)} className={styles.productTitle}>
                {c.image && (
                  <img
                    width={76}
                    height={84}
                    loading="eager"
                    alt=""
                    referrerPolicy="no-referrer"
                    src={c.image}
                  />
                )}
                <span>
                  <small>
                    {i + 1} · {c.brand}
                  </small>
                  <b>{c.name}</b>
                  <strong>
                    {c.variants.length > 1 ? "Từ " : ""}
                    {price(c.variants[0]!.priceVnd)}
                  </strong>
                </span>
              </a>
              <p>{c.reason}</p>
              {c.variants.length === 1 ? (
                <small>{c.variants[0]!.label}</small>
              ) : (
                <details open={r.action === "get_product_variants"}>
                  <summary>{c.variants.length} phiên bản phù hợp</summary>
                  {c.variants.map((v, j) => (
                    <div className={styles.option} key={j}>
                      <span>{v.label}</span>
                      <b>{price(v.priceVnd)}</b>
                    </div>
                  ))}
                </details>
              )}
              {c.about && <p>{c.about}</p>}
              {c.ingredients && (
                <p>
                  <b>Thành phần được ghi nhận</b> ·{" "}
                  {c.ingredients.join(", ") || "Chưa có thông tin"}
                </p>
              )}
              {c.how && (
                <p>
                  <b>Cách dùng</b> · {c.how}
                </p>
              )}
              <a href={urlFor("PRODUCT", c.slug)}>Xem sản phẩm ↗</a>
            </article>
          ))}
        </>
      )}
      {r.kind === "knowledge" &&
        r.cards.map((c) => (
          <article key={c.ref} className={styles.source}>
            <a href={urlFor("PRODUCT", c.slug)}>{c.name} ↗</a>
            {c.minPriceVnd !== undefined && <div>Từ {c.minPriceVnd.toLocaleString("vi-VN")}đ</div>}
          </article>
        ))}
      {(r.kind === "policy" || r.kind === "knowledge") &&
        r.citations.map((c) => (
          <div key={c.sourceId + c.sectionId} className={styles.source}>
            <a href={urlFor(c.url)}>{c.headingPath.join(" › ")}</a>
            <small>
              Cập nhật{" "}
              <time dateTime={c.updatedAt}>
                {new Date(c.updatedAt).toLocaleDateString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })}
              </time>
            </small>
            <details>
              <summary>Thông tin nguồn</summary>
              <div>Nguồn {c.sourceId}</div>
              <div>Mục {c.sectionId}</div>
              <div>Phiên bản {c.version}</div>
            </details>
          </div>
        ))}
      {r.kind !== "advisor" && "action" in r && r.action && (
        <a className={styles.action} href={urlFor(r.action)}>
          {actions[r.action]} →
        </a>
      )}
      {r.kind === "results" && r.cards.length > 0 && (
        <ol className={styles.grid}>
          {r.cards.map((card, i) => (
            <li key={card.ref}>
              <small>Lựa chọn {i + 1}</small>
              <h2>{card.name}</h2>
              {card.variants.map((v, j) => (
                <p key={j}>
                  {v.ml} ml <strong>{price(v.priceVnd)}</strong>
                </p>
              ))}
              <a href={urlFor("PRODUCT", card.slug)}>Xem sản phẩm ↗</a>
            </li>
          ))}
        </ol>
      )}
      {r.kind === "comparison" && (
        <ol className={styles.grid}>
          {r.rows.map((row, i) => (
            <li key={i}>
              <small>Lựa chọn {(i % 2) + 1}</small>
              <h2>{row.name}</h2>
              <p>
                {row.ml} ml <strong>{price(row.priceVnd)}</strong>
              </p>
              {row.overBudget && <em>Vượt ngân sách</em>}
              <div>{row.ingredients?.join(", ") ?? "Chưa có thông tin thành phần"}</div>
            </li>
          ))}
        </ol>
      )}
      {(r.kind === "stock" || r.kind === "unknown") && r.name && (
        <div className={styles.stock}>
          <small>{r.city}</small>
          <h2>
            {r.name}
            {r.ml !== undefined && " · " + r.ml + " ml"}
          </h2>
          <strong>{price(r.priceVnd ?? null)}</strong> {r.overBudget && <em>Vượt ngân sách</em>}
          {r.kind === "stock" && (
            <div>Kiểm tra lúc {new Date(r.checkedAt).toLocaleTimeString("vi-VN")}</div>
          )}
        </div>
      )}
      {"destination" in r && (
        <a href={urlFor(r.destination, r.slug)}>
          {r.destination === "PRODUCT" ? "Xem sản phẩm ↗" : "Mở tìm kiếm ↗"}
        </a>
      )}
    </section>
  );
}

export function Assistant({ wishlist = false }: { wishlist?: boolean }) {
  const { client, key, lost } = useSession(postBff, () => crypto.randomUUID());
  return (
    <div key={key}>
      {lost && (
        <a role="alert" href={urlFor("LOGIN")}>
          Vui lòng đăng nhập lại
        </a>
      )}
      <Shopping client={client} wishlist={wishlist && !lost} />
    </div>
  );
}
function Shopping({ client, wishlist }: { client: Client; wishlist: boolean }) {
  const {
    saving,
    setSaving,
    value,
    setValue,
    reply,
    question,
    busy,
    error,
    retry,
    waiting,
    again,
    reset,
    send,
    disabled,
  } = useShopping(client);
  return (
    <main className={styles.shell}>
      <header>
        <span>GlowUp</span>
        <a href="/search">Mở tìm kiếm ↗</a>
      </header>
      <div className={styles.panel}>
        <div className={styles.heading}>
          <div>
            <small>Dữ liệu thử nghiệm</small>
            <h1>Trợ lý mua sắm</h1>
          </div>
          <button type="button" disabled={disabled} onClick={reset}>
            Bắt đầu lại
          </button>
        </div>
        <div className={styles.conversation} aria-live="polite">
          {question && <p className={styles.question}>{question}</p>}
          {busy ? (
            <p role="status">Đang kiểm tra…</p>
          ) : error ? (
            <div role="alert">
              {error} <a href={urlFor("open_help")}>Mở Trợ giúp</a>
              {retry && (
                <button disabled={waiting} onClick={again}>
                  Gửi lại
                </button>
              )}
            </div>
          ) : reply ? (
            <>
              <Answer reply={reply} />
              {wishlist && canSave(reply) && (
                <PrivateWish
                  key={reply.requestId}
                  client={client}
                  source={reply}
                  active={saving}
                  setActive={setSaving}
                />
              )}
              {!saving && (
                <>
                  <div className={styles.actions}>
                    {reply.choices.map((c) => (
                      <button key={c.id} type="button" onClick={() => send(c.label, c.id)}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          ) : (
            <div className={styles.intro}>
              <h2>Bạn đang tìm món gì?</h2>
              <p>
                Cho mình biết ngân sách để xem giá từng dung tích, so sánh hai lựa chọn hoặc kiểm
                tra tồn ở Đà Nẵng.
              </p>
              <button type="button" onClick={() => send("Tìm hai serum dưới 300k")}>
                Tìm hai serum dưới 300k ↗
              </button>
            </div>
          )}
        </div>
        {!saving && !disabled && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(value);
            }}
          >
            <input
              aria-label="Tin nhắn"
              value={value}
              maxLength={1000}
              placeholder="Nhập câu hỏi của bạn…"
              disabled={busy || !!retry}
              onChange={(e) => setValue(e.target.value)}
            />
            <button disabled={busy || !!retry || !value.trim()}>Gửi</button>
          </form>
        )}
        <footer>
          Phiên tự xóa sau 15 phút không hoạt động. Giá và tồn kho chỉ dùng để thử nghiệm.
        </footer>
      </div>
    </main>
  );
}
