import { clearShoppingHistory } from "./history";

// Only a change signal. The BFF still verifies every private request.
export function epoch() {
  return typeof document === "undefined"
    ? undefined
    : document.cookie.split("; ").find((x) => x.startsWith("glowup-order-epoch="));
}
function openChannel() {
  if (typeof document === "undefined" || typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel("order-session");
  } catch {
    // Some browsers deny storage access. Keep the epoch and focus checks.
    return null;
  }
}
const listeners = new Set<() => void>();
export function invalidateAgent() {
  clearShoppingHistory();
  for (const clear of listeners) clear();
  const bc = openChannel();
  try {
    bc?.postMessage(epoch());
  } catch {
    // An unavailable notification must never prevent the caller from signing out.
  } finally {
    bc?.close();
  }
}
export function watchSession(clear: (lost: boolean) => void) {
  let generation = epoch();
  const sync = () => {
    if (generation !== epoch()) {
      generation = epoch();
      clearShoppingHistory();
      clear(false);
    }
  };
  const expire = () => {
    clearShoppingHistory();
    clear(true);
  };
  const hide = () => clear(false);
  listeners.add(expire);
  if (typeof document === "undefined")
    return () => {
      listeners.delete(expire);
    };
  const bc = openChannel();
  if (bc)
    bc.onmessage = (e) => {
      sync();
      if (e.data === generation) expire();
    };
  // Logout and re-login can rotate the marker twice between polls.
  const cookies = (window as Window & { cookieStore?: EventTarget }).cookieStore;
  cookies?.addEventListener("change", sync);
  const timer = setInterval(sync, 250);
  window.addEventListener("focus", sync);
  window.addEventListener("pageshow", sync);
  window.addEventListener("pagehide", hide);
  return () => {
    listeners.delete(expire);
    bc?.close();
    clearInterval(timer);
    cookies?.removeEventListener("change", sync);
    window.removeEventListener("focus", sync);
    window.removeEventListener("pageshow", sync);
    window.removeEventListener("pagehide", hide);
  };
}
