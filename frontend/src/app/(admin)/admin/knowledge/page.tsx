"use client";
import { useEffect, useState } from "react";
type Doc = {
  title: string;
  sourceId: string;
  html: string;
  previous?: string;
  version: string;
  active: string | null;
  indexed: boolean;
  total: number;
  vectors: number;
  eligible: boolean;
};
type Stats = { requests: number; refusals: number; p95: number | null };
type Dashboard = {
  documents: Doc[];
  hidden: { version: string; title: string }[];
  recent: Stats;
  previous: Stats;
};
type Preview = {
  before: { page: { content: string }; faq: { answer: string } };
  version: string;
  next: { page: string | null; faq: string | null };
  rule: string;
};
async function api<T>(part = "", write = false): Promise<T> {
  const r = await fetch("/api/admin/knowledge" + part, {
    method: write ? "POST" : "GET",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: write ? "{}" : undefined,
  });
  if (!r.ok)
    throw Error(
      r.status === 403
        ? "Cần quyền quản lý nội dung."
        : r.status === 409
          ? "Phiên bản đã đổi. Hãy tải lại để xem trước."
          : "Không thể truy cập tri thức (" + r.status + ").",
    );
  const out = await r.json();
  return out.data ?? out;
}
export default function Knowledge() {
  const [data, setData] = useState<Dashboard>(),
    [fee, setFee] = useState<Preview>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function refresh() {
    const [a, b] = await Promise.allSettled([api<Dashboard>(), api<Preview>("/shipping")]);
    if (a.status === "fulfilled") setData(a.value);
    if (b.status === "fulfilled") setFee(b.value);
    if (a.status === "rejected") throw a.reason;
    if (b.status === "rejected") throw b.reason;
  }
  useEffect(() => {
    void refresh().catch((e) => setError(e.message));
  }, []);
  async function update(version: string, action: string) {
    setBusy(true);
    setError("");
    try {
      await api("/" + version + "/" + action, true);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const button = (version: string, action: string, title: string) => (
    <button
      className="mr-3 rounded-lg border px-3 py-2 font-medium hover:bg-slate-100 disabled:opacity-50"
      disabled={busy}
      onClick={() => void update(version, action)}
    >
      {title}
    </button>
  );
  const latest = data?.recent,
    old = data?.previous;
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6 text-slate-900">
      <h1 className="text-2xl font-semibold">Tri thức trợ lý</h1>
      <p>Duyệt riêng từng phiên bản đã xuất bản. Sau khi sửa, bài viết cần được duyệt lại.</p>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {latest && old && (
        <section className="rounded-xl bg-slate-900 p-5 text-white">
          <h2 className="font-semibold">Chất lượng trên máy chủ hiện tại</h2>
          <p>
            {latest.requests} lượt gần nhất · {latest.refusals} lượt từ chối · p95{" "}
            {latest.p95 ?? "—"} ms
          </p>
          {old.requests > 0 && latest.refusals * old.requests > old.refusals * latest.requests && (
            <p>Tỷ lệ từ chối tăng so với nhóm trước.</p>
          )}
          {latest.p95 != null && latest.p95 > 5000 && (
            <p>p95 chung vượt 5 giây. Kiểm tra theo loại câu hỏi.</p>
          )}
        </section>
      )}
      {fee && (
        <details className="rounded-xl border bg-white p-5">
          <summary>
            Phí giao hàng ·{" "}
            {fee.before.page.content === fee.next.page && fee.before.faq.answer === fee.next.faq
              ? "Trùng với checkout"
              : "Cần đối chiếu"}
          </summary>
          <p className="my-3">{fee.rule}</p>
          <p>Trang hiện tại</p>
          <pre className="whitespace-pre-wrap">{fee.before.page.content}</pre>
          <p>FAQ hiện tại</p>
          <pre className="whitespace-pre-wrap">{fee.before.faq.answer}</pre>
          {fee.next.faq &&
            fee.next.page &&
            (fee.before.page.content !== fee.next.page || fee.before.faq.answer !== fee.next.faq) &&
            button(fee.version, "shipping", "Lưu bản cũ và đồng bộ hai nguồn")}
        </details>
      )}
      {data?.hidden.map((x) => (
        <section key={x.version}>
          {x.title} · Đã ẩn {button(x.version, "revoke", "Thu hồi")}
        </section>
      ))}
      {data?.documents.map((d) => (
        <details key={d.sourceId} className="rounded-xl border bg-white p-5">
          <summary className="cursor-pointer font-semibold">
            {d.title} · {d.active === d.version ? "Đã duyệt" : d.active ? "Đã đổi" : "Chưa duyệt"}
          </summary>
          <p className="my-3 text-sm">
            Phiên bản {d.version.slice(0, 12)} ·{" "}
            {d.indexed ? "Đã ghi OpenSearch" : "Chưa xác nhận OpenSearch"} · {d.vectors}/{d.total}{" "}
            đoạn có vector
          </p>
          <div className="mb-4 grid gap-4 md:grid-cols-2">
            {[d.previous, d.html].map((body, i) => (
              <section key={i}>
                <h3>{i ? "Đang xuất bản" : "Bản lưu"}</h3>
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">
                  {body ?? "Chưa có"}
                </pre>
              </section>
            ))}
          </div>
          {d.active === d.version ? (
            button(d.version, "sync", "Đồng bộ lại")
          ) : d.eligible ? (
            button(d.version, "approve", "Duyệt phiên bản này")
          ) : (
            <span>Không đủ điều kiện</span>
          )}
          {d.active && button(d.active, "revoke", "Thu hồi quyền sử dụng")}
        </details>
      ))}
    </main>
  );
}
