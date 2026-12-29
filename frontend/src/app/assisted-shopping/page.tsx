import Link from "next/link";
import { headers } from "next/headers";
import { authRuntime, sessionId } from "@/shared/auth/server";
import { labKey } from "@/features/customer-agent/server";
import { PrivateOrders } from "@/features/customer-agent/private-orders";
import { Assistant } from "@/features/customer-agent/assistant";

export const metadata = { title: "Trợ lý mua sắm", robots: { index: false, follow: false } };
export default async function AssistedShopping() {
  if (!labKey() || (await headers()).get("host") !== "127.0.0.1:3118") {
    return (
      <main className="mx-auto max-w-xl p-10">
        <h1 className="mb-4 text-2xl font-bold">Tìm sản phẩm trên GlowUp</h1>
        <p>Trợ lý hiện chưa khả dụng.</p>
        <Link className="mt-5 inline-block underline" href="/search">
          Mở tìm kiếm
        </Link>
        <a className="ml-4 underline" href="/help">
          Mở Trợ giúp
        </a>
        <a className="ml-4 underline" href="/faq">
          FAQ
        </a>
      </main>
    );
  }
  let active = false;
  const orders = process.env.AGENT_ORDER_LAB === "1",
    wish = process.env.AGENT_WISHLIST_LAB === "1";
  if (orders || wish) {
    try {
      const id = await sessionId();
      active = (await authRuntime().broker.session(id)).state === "active";
    } catch {
      // Private tools require an active web session even when public shopping is available.
    }
  }
  return (
    <>
      {active && orders && <PrivateOrders />}
      <Assistant wishlist={active && wish} />
    </>
  );
}
