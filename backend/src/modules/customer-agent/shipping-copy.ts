import {
  calculateTierShippingFee,
  STORE_SHIPPING_POLICY as rules,
} from "../customer-experience/domain/shipping-policy";
const money = (n: number) => n.toLocaleString("vi-VN") + " đồng";
export function shippingCopy() {
  const tiers = [...rules.tiers].reverse().map(({ minAmount }) => {
    const charge = calculateTierShippingFee(minAmount);
    return (
      (charge ? "hỗ trợ " + money(rules.fee - charge) : "miễn phí") +
      " từ " +
      money(minAmount)
    );
  });
  return (
    "Phí vận chuyển chuẩn là " +
    money(rules.fee) +
    ". Tính trên tiền hàng sau ưu đãi, mã giảm giá và điểm, GlowUp " +
    tiers.slice(0, -1).join(", ") +
    " và " +
    tiers.at(-1) +
    ". Chương trình miễn phí riêng có thể áp dụng. Phí thực tế theo báo giá tại bước thanh toán."
  );
}
const previous = {
  page: "Phí vận chuyển tiêu chuẩn là 30.000 đồng cho đơn dưới 500.000 đồng sau ưu đãi. Đơn đạt ngưỡng được miễn phí; chương trình miễn phí vận chuyển riêng có thể có điều kiện khác.",
  faq: "GlowUp miễn phí giao hàng tiêu chuẩn toàn quốc cho đơn hàng từ 299.000đ sau ưu đãi. Với đơn hàng dưới 299.000đ, phí giao hàng đồng giá toàn quốc chỉ từ 25.000đ đến 30.000đ tùy khu vực.",
};
export function shippingPatch(body: string, kind: keyof typeof previous) {
  const target = "<p>" + shippingCopy() + "</p>";
  const old = "<p>" + previous[kind] + "</p>";
  if (body.startsWith(target)) return body;
  return body.startsWith(old) ? target + body.slice(old.length) : null;
}
