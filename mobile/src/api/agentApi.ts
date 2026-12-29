import { invalidateAgent } from "../agent/session";
import { urlFor } from "../agent/routes";
import { postBff, type Post } from "../agent/transport";

// A mobile bearer token is not a BFF session. Never use the refresh interceptor here.
const lab = "http://127.0.0.1:3118";
export function agentPost(origin?: string, send: Post = postBff) {
  return __DEV__ && origin === lab ? send : undefined;
}
type Navigate = (
  name: string,
  params?: { slug: string } | { screen: string },
) => void;
export function openAgent(
  key: string,
  slug: string | undefined,
  navigate: Navigate,
  web: (path: string) => void,
  origin?: string,
) {
  const url = urlFor(key, slug);
  if (!url) return false;
  if (origin !== undefined) {
    if (origin !== lab || !__DEV__) return false;
    web(url);
    return true;
  }
  switch (key) {
    case "SEARCH":
      navigate("Search");
      break;
    case "PRODUCT":
      if (!slug) return false;
      navigate("ProductDetail", { slug });
      break;
    case "open_help":
      navigate("HelpCenter");
      break;
    case "open_cart":
      navigate("MainTabs", { screen: "Giỏ hàng" });
      break;
    case "LOGIN":
      navigate("AuthStack", { screen: "Login" });
      break;
    default:
      return false;
  }
  return true;
}
type VisibilitySource = {
  currentState?: string | null;
  addEventListener: (
    event: "change",
    callback: (state: string) => void,
  ) => { remove: () => void };
};
export function watchVisibility(
  source: VisibilitySource,
  show: (active: boolean) => void,
) {
  // Invalidate before React can coalesce a fast background/resume pair.
  const update = (state: string | null | undefined) => {
    if (state !== "active") invalidateAgent();
    show(state === "active");
  };
  const sub = source.addEventListener("change", update);
  update(source.currentState);
  return () => sub.remove();
}
