"use client";
import { useWish, type WishProps, type Draft } from "./use-agent";
import { time, urlFor } from "./routes";
import styles from "./assistant.module.css";
export function DraftCard({
  draft,
  busy,
  decide,
}: {
  draft: Draft;
  busy: boolean;
  decide: (path: "confirm" | "cancel") => void;
}) {
  return (
    <>
      <h3>Lưu {draft.displayName} vào danh sách yêu thích?</h3>
      <p>
        Hết hạn lúc <time dateTime={draft.expiresAt}>{time(draft.expiresAt)}</time>
      </p>
      <div className={styles.actions}>
        {(["confirm", "cancel"] as const).map((action) => (
          <button key={action} disabled={busy} onClick={() => decide(action)}>
            {action === "confirm" ? draft.confirmLabel : draft.cancelLabel}
          </button>
        ))}
      </div>
    </>
  );
}
export function PrivateWish(props: WishProps) {
  const {
    draft,
    busy,
    notice,
    retry,
    turn,
    message,
    setMessage,
    open,
    decide,
    send,
    back,
    again,
    waiting,
    disabled,
  } = useWish(props);
  if (!props.active && disabled) return null;
  if (!props.active)
    return (
      <div className={styles.actions}>
        <button onClick={open}>Lưu yêu thích</button>
      </div>
    );
  return (
    <section className={styles.wish} aria-label="Lưu yêu thích riêng" aria-busy={busy}>
      <small>Yêu thích · Riêng tư</small>
      {draft && !retry && <DraftCard draft={draft} busy={busy} decide={decide} />}
      <p role="status">{busy ? "Đang kiểm tra…" : notice}</p>
      {retry ? (
        <button disabled={busy || waiting} onClick={again}>
          Thử lại
        </button>
      ) : (
        turn && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (message.trim()) send();
            }}
          >
            <input
              aria-label="Tin nhắn yêu thích"
              placeholder="Lưu sản phẩm thứ hai"
              maxLength={1000}
              disabled={busy}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <button disabled={busy || !message.trim()}>Gửi riêng</button>
          </form>
        )
      )}
      <a href={urlFor("WISH")} className={styles.action}>
        Mở Yêu thích
      </a>
      {!busy && !retry && !draft && <button onClick={back}>Quay lại</button>}
    </section>
  );
}
