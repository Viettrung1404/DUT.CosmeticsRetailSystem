"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Answer } from "./assistant";
import { useSession, useShopping, type Client } from "./use-agent";
import { postBff } from "./transport";
import styles from "./chat-widget.module.css";

function Spark({ small = false }: { small?: boolean }) {
  return (
    <svg
      width={small ? 18 : 25}
      height={small ? 18 : 25}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="m20 2 .65 1.35L22 4l-1.35.65L20 6l-.65-1.35L18 4l1.35-.65L20 2Z"
        fill="currentColor"
      />
    </svg>
  );
}
export function ChatWidget({ demo = false }: { demo?: boolean }) {
  const path = usePathname();
  const { client, key } = useSession(postBff, () => crypto.randomUUID());
  if (
    /^\/(?:admin|staff|pos|login|register|auth|checkout|assisted-shopping)(?:\/|$)/.test(path ?? "")
  )
    return null;
  return <Widget key={key} client={client} demo={demo} />;
}
function Widget({ client, demo }: { client: Client; demo: boolean }) {
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const chat = useShopping(client, true);
  const turns = chat.history;
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  useEffect(() => {
    trigger.current?.setAttribute("data-ready", "true");
  }, []);
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    const el = feed.current;
    if (el) {
      const latest = el.lastElementChild;
      el.scrollTop =
        latest && turns.length && !chat.busy && !chat.error
          ? el.scrollTop + latest.getBoundingClientRect().top - el.getBoundingClientRect().top - 12
          : chat.busy || chat.error
            ? el.scrollHeight
            : 0;
    }
  }, [turns, chat.busy, chat.error, open]);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function ask(text: string, choice?: string) {
    if (!chat.busy && !chat.retry && !chat.disabled) chat.send(text, choice);
  }
  return (
    <aside className={styles.widget} aria-label="Trợ lý GlowUp">
      {visited && (
        <section
          id="glowup-chat"
          role="dialog"
          aria-modal="false"
          aria-labelledby="glowup-chat-title"
          className={styles.panel}
          hidden={!open}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
        >
          <header className={styles.header}>
            <div className={styles.avatar}>
              <Spark />
            </div>
            <div className={styles.identity}>
              <span className={styles.eyebrow}>YOUR BEAUTY COMPANION</span>
              <h2 id="glowup-chat-title">GlowUp Assistant</h2>
              <p>
                <i /> Cùng bạn chọn điều phù hợp
              </p>
            </div>
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Thu gọn trò chuyện"
              onClick={close}
            >
              <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">
                <path d="M6 12h12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <div className={styles.ribbon}>
            <Spark small />
            <span>
              {demo ? "Bản demo · Dữ liệu thử nghiệm" : "Tìm sản phẩm · So sánh · Hỏi chính sách"}
            </span>
            <button
              type="button"
              disabled={chat.busy}
              onClick={chat.reset}
              aria-label="Bắt đầu hội thoại mới"
              title="Bắt đầu lại"
            >
              ↻
            </button>
          </div>
          <div
            ref={feed}
            className={styles.feed}
            role="log"
            aria-label="Lịch sử trò chuyện"
            aria-live="polite"
            aria-relevant="additions text"
            tabIndex={0}
          >
            <div className={styles.welcome}>
              <span className={styles.welcomeIcon}>
                <Spark />
              </span>
              <span className={styles.eyebrow}>A LITTLE GLOW, JUST FOR YOU</span>
              <h3>
                Chào bạn,
                <br />
                mình là GlowUp <span>✧</span>
              </h3>
              <p>
                Kể mình nghe bạn đang tìm gì nhé. Mình có thể gợi ý theo loại da, màu sắc và ngân
                sách của bạn.
              </p>
              <div className={styles.suggestions}>
                {(
                  [
                    ["Son dưới 300k", "Son dưới 300k"],
                    ["Chống nắng cho da dầu", "Da dầu thì nên mua kem chống nắng nào?"],
                    ["Xem sản phẩm mới", "Sản phẩm mới nhất"],
                    ["Chính sách đổi trả", "Chính sách đổi trả thế nào?"],
                  ] as const
                ).map(([label, text]) => (
                  <button
                    type="button"
                    key={label}
                    disabled={chat.busy || !!chat.retry || chat.disabled}
                    onClick={() => ask(text)}
                  >
                    {label}
                    <span aria-hidden="true">↗</span>
                  </button>
                ))}
              </div>
            </div>
            {turns.map((turn) => (
              <div className={styles.turn} key={turn.id}>
                <p className={styles.userMessage}>{turn.question}</p>
                <div className={styles.assistantMessage}>
                  <span className={styles.messageLabel}>
                    <Spark small /> GLOWUP
                  </span>
                  <Answer reply={turn.reply} />
                  {turn.id === chat.reply?.requestId && !chat.busy && !chat.error && (
                    <div className={styles.choices}>
                      {turn.reply.choices.map((choice) => (
                        <button
                          type="button"
                          key={choice.id}
                          onClick={() => ask(choice.label, choice.id)}
                          disabled={!!chat.retry || chat.disabled}
                        >
                          {choice.label}
                          <span aria-hidden="true"> →</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {(chat.busy || chat.error) && (
              <div className={styles.turn}>
                {chat.question && <p className={styles.userMessage}>{chat.question}</p>}
                {chat.busy ? (
                  <div className={styles.thinking} role="status">
                    <span />
                    <span />
                    <span />
                    <small>
                      {/so sánh|khác nhau/i.test(chat.question ?? "")
                        ? "Đang đối chiếu sản phẩm…"
                        : /còn|tồn|kho/i.test(chat.question ?? "")
                          ? "Đang kiểm tra tại cửa hàng…"
                          : "Đang tìm thông tin phù hợp…"}
                    </small>
                  </div>
                ) : (
                  <div className={styles.error} role="alert">
                    <p>{chat.error}</p>
                    <a href="/search">Mở tìm kiếm ↗</a>
                    <a href="/help">Trợ giúp ↗</a>
                    {chat.retry && (
                      <button type="button" disabled={chat.waiting} onClick={chat.again}>
                        Gửi lại
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className={styles.composer}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(chat.value);
              }}
            >
              <input
                ref={input}
                aria-label="Tin nhắn cho GlowUp"
                placeholder="Bạn đang tìm điều gì?"
                autoComplete="off"
                maxLength={1000}
                value={chat.value}
                onChange={(e) => chat.setValue(e.target.value)}
                disabled={chat.busy || !!chat.retry || chat.disabled}
              />
              <button
                type="submit"
                aria-label="Gửi tin nhắn"
                disabled={!chat.value.trim() || chat.busy || !!chat.retry || chat.disabled}
              >
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="m5 12 14-7-4 14-3-6-7-1Z"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <path d="m12 13 7-8" stroke="currentColor" strokeWidth="1.6" />
                </svg>
              </button>
            </form>
            <p>
              {demo
                ? "Giá và tồn kho dùng để thử nghiệm · Phiên 15 phút"
                : "Thông tin cần được xác minh · Không gửi dữ liệu cá nhân"}
            </p>
          </div>
        </section>
      )}
      <button
        ref={trigger}
        type="button"
        className={`${styles.launcher} ${open ? styles.launcherOpen : ""}`}
        aria-expanded={open}
        aria-controls="glowup-chat"
        aria-label={open ? "Đóng trợ lý GlowUp" : "Mở trợ lý GlowUp"}
        onClick={() => {
          if (open) close();
          else {
            setVisited(true);
            setOpen(true);
          }
        }}
      >
        <span className={styles.launcherIcon}>
          {open ? (
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="m7 7 10 10M17 7 7 17"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <Spark />
          )}
        </span>
        <span className={styles.launcherText}>
          <strong>Hỏi GlowUp</strong>
          <small>Chọn đúng, đẹp hơn</small>
        </span>
        {!open && <span className={styles.launcherDot} />}
      </button>
    </aside>
  );
}
