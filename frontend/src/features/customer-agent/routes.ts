import type { Reply } from "./contract";
const routes = new Map(
  Object.entries({
    SEARCH: "/search",
    open_help: "/help",
    open_cart: "/cart",
    open_order_tracking: "/order-tracking",
    ORDERS: "/account/orders",
    WISH: "/wishlist",
    LOGIN: "/login",
  }),
);
for (const path of ["/faq", "/chinh-sach-doi-tra", "/chinh-sach-giao-hang", "/chinh-sach-bao-mat"])
  routes.set(path, path);
export function urlFor(key: string, slug?: string) {
  if (
    key === "PRODUCT" &&
    slug &&
    !Object.hasOwn(Object.prototype, slug) &&
    /^[a-zA-Z0-9_-]+$/.test(slug)
  )
    return "/products/" + slug;
  if (/^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key) && key.length <= 261) return key;
  return routes.get(key);
}
export const actions = {
  open_help: "Mở Trợ giúp",
  open_cart: "Mở giỏ hàng",
  open_order_tracking: "Mở trang tra đơn",
};
export const price = (v: number | null) =>
  v === null ? "Chưa rõ giá" : v.toLocaleString("vi-VN") + " đ";
export function summary(r: Reply) {
  if (r.kind === "stock") {
    const status = r.status === "in_stock" ? "Còn hàng." : "Đã hết hàng.";
    return (
      status +
      (r.overBudget ? " Giá mới vượt ngân sách." : "") +
      (!r.text.startsWith(status) ? " Lời mô tả chưa khớp dữ liệu." : "")
    );
  }
  if (r.kind === "results" && !r.cards.length) return "Không tìm thấy sản phẩm phù hợp. " + r.text;
  return r.text;
}
export function canSave(r: Reply) {
  return (
    ((r.kind === "results" || r.kind === "advisor") && r.cards.length > 0) ||
    r.kind === "comparison"
  );
}
export const labels: Record<string, string> = {
  PENDING_PAYMENT: "Chờ thanh toán",
  PENDING: "Đang chờ",
  CONFIRMED: "Đã xác nhận",
  PROCESSING: "Đang xử lý",
  SHIPPING: "Đang giao",
  SHIPPED: "Đã gửi",
  PARTIALLY_SHIPPED: "Đã gửi một phần",
  DELIVERED: "Đã giao",
  PARTIALLY_DELIVERED: "Đã giao một phần",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  RETURNED: "Đã trả",
  PARTIALLY_RETURNED: "Đã trả một phần",
  CREATED: "Đã tạo",
  BOOKED: "Đã đặt chuyến",
  READY_FOR_PICKUP: "Chờ lấy hàng",
  PICKED_UP: "Đã lấy hàng",
  HANDED_OVER: "Đã bàn giao",
  IN_TRANSIT: "Đang vận chuyển",
  OUT_FOR_DELIVERY: "Đang giao đến nơi",
  FAILED: "Thất bại",
  DELIVERY_FAILED: "Giao không thành công",
  RETURNING: "Đang hoàn hàng",
  CHANGE_OF_MIND: "Đổi ý",
  WRONG_ITEM: "Sai sản phẩm",
  DAMAGED_IN_TRANSIT: "Hư hỏng khi vận chuyển",
  DEFECTIVE: "Lỗi sản phẩm",
  EXPIRED: "Sản phẩm hết hạn",
  ALLERGIC: "Dị ứng",
  RETURN_WINDOW_EXPIRED: "Hết hạn trả",
  DUPLICATE_RMA_PENDING: "Đã yêu cầu trả hết",
  ORDER_NOT_DELIVERED: "Chưa giao hàng",
};

export const time = (iso: string) => new Date(iso).toLocaleTimeString("vi-VN");
export const date = (iso: string) => new Date(iso).toLocaleString("vi-VN");
export const start = "Xem đơn hàng của tôi";
export function orderNotice(kind: string) {
  if (kind === "clarify") return "Vui lòng chọn đơn trong danh sách mới.";
  if (kind === "decline") return "Trợ lý không hỗ trợ thao tác này.";
  return "Chưa xác minh được. Vui lòng xem lại danh sách hoặc mở trang đơn hàng.";
}
