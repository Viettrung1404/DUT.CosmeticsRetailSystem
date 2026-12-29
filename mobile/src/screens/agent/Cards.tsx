import React from "react";
import { Text, View, Pressable, StyleSheet } from "react-native";
import {
  actions,
  summary,
  price,
  labels,
  orderNotice,
  date,
  time,
} from "../../agent/routes";
import type { Card, Draft } from "../../agent/use-agent";
import type { Reply } from "../../agent/contract";
export const styles = StyleSheet.create({
  panel: {
    padding: 14,
    gap: 10,
    backgroundColor: "white",
    borderRadius: 16,
    minWidth: 0,
  },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" },
  title: { fontSize: 18, fontWeight: "700", color: "#51263d" },
  item: { padding: 10, backgroundColor: "#fff4f7", borderRadius: 10, gap: 5 },
  btn: {
    padding: 12,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "#85284e",
  },
  field: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 120,
    minHeight: 46,
    padding: 10,
    borderWidth: 1,
    borderColor: "#a66280",
    borderRadius: 10,
  },
});
export function Button({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        { opacity: disabled ? 0.48 : pressed ? 0.72 : 1 },
      ]}
    >
      <Text style={{ color: "white", fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}
export type Open = (key: string, slug?: string) => void;
export function Answer({ reply: r, open }: { reply: Reply; open: Open }) {
  return (
    <View testID="answer" style={styles.item}>
      <Text>{summary(r)}</Text>
      {r.kind==="advisor"&&<View style={styles.item}>
        <Text>{r.filters.join(" · ")}</Text>
        {r.cards.map((c,i)=><View key={c.ref} style={styles.panel}>
          <Text style={styles.title}>{i+1} · {c.name}</Text>
          <Text>{c.reason}</Text>
          {c.variants.map((v,j)=><Text key={j}>{v.label} · {price(v.priceVnd)}</Text>)}
          {!!c.about&&<Text>{c.about}</Text>}
          {!!c.ingredients?.length&&<Text>{c.ingredients.join(", ")}</Text>}
          {!!c.how&&<Text>{c.how}</Text>}
          <Button label="Xem sản phẩm" onPress={()=>open("PRODUCT",c.slug)}/>
        </View>)}
      </View>}
      {r.kind==="knowledge"&&r.cards.map(c=><Button key={c.ref} label={c.minPriceVnd ? `${c.name} · Từ ${c.minPriceVnd.toLocaleString("vi-VN")}đ` : c.name} onPress={()=>open("PRODUCT",c.slug)}/>)}
      {(r.kind === "policy" ||r.kind==="knowledge") &&
        r.citations.map((c, i) => (
          <View key={i} style={styles.item}>
            <Button
              label={c.headingPath.join(" › ")}
              onPress={() => open(c.url)}
            />
            <Text>
              Cập nhật{" "}
              {new Date(c.updatedAt).toLocaleDateString("vi-VN", {
                timeZone: "Asia/Ho_Chi_Minh",
              })}
            </Text>
            <Text selectable style={{ fontSize: 12 }}>
              Nguồn {c.sourceId}
              {"\n"}Mục {c.sectionId}
              {"\n"}Phiên bản {c.version}
            </Text>
          </View>
        ))}
      {r.kind!=="advisor" && "action" in r && r.action && (
        <Button label={actions[r.action]} onPress={() => open(r.action!)} />
      )}
      {r.kind === "results" &&
        r.cards.map((c, i) => (
          <View key={c.ref} style={styles.panel}>
            <Text style={styles.title}>
              Lựa chọn {i + 1} · {c.name}
            </Text>
            {c.variants.map((v, j) => (
              <Text key={j}>
                {v.ml} ml · {price(v.priceVnd)}
              </Text>
            ))}
            <Button
              label="Xem sản phẩm"
              onPress={() => open("PRODUCT", c.slug)}
            />
          </View>
        ))}
      {r.kind === "comparison" &&
        r.rows.map((v, i) => (
          <View key={i} style={styles.panel}>
            <Text style={styles.title}>
              Lựa chọn {1 + (i % 2)} · {v.name}
            </Text>
            <Text>
              {v.ml} ml · {price(v.priceVnd)}
            </Text>
            {v.overBudget && <Text>Vượt ngân sách</Text>}
            <Text>
              {v.ingredients?.join(", ") ?? "Chưa có thông tin thành phần"}
            </Text>
          </View>
        ))}
      {(r.kind === "stock" || r.kind === "unknown") && r.name && (
        <View>
          <Text>
            {r.city} · {r.name}
            {r.ml !== undefined && " · " + r.ml + " ml"}
          </Text>
          <Text>
            {price(r.priceVnd ?? null)} {r.overBudget && "Vượt ngân sách"}
          </Text>
          {r.kind === "stock" && <Text>Kiểm tra lúc {time(r.checkedAt)}</Text>}
        </View>
      )}
      {"destination" in r && (
        <Button
          label={r.destination === "PRODUCT" ? "Xem sản phẩm" : "Mở tìm kiếm"}
          onPress={() => open(r.destination, r.slug)}
        />
      )}
    </View>
  );
}
export function Details({ card }: { card: Card }) {
  if (card.kind === "orders")
    return card.orders.length ? null : <Text>Bạn chưa có đơn hàng.</Text>;
  if (card.kind === "tracking")
    return (
      <View style={styles.item}>
        <Text>
          {card.ref} · {labels[card.status]}
        </Text>
        {!card.shipments.length && <Text>Chưa có dữ liệu chuyến.</Text>}
        {card.shipments.map((s) => (
          <View key={s.position}>
            <Text>
              Chuyến {s.position} · {labels[s.status]}
            </Text>
            {s.handedOverAt && <Text>Bàn giao {date(s.handedOverAt)}</Text>}
            {s.deliveredAt && <Text>Giao {date(s.deliveredAt)}</Text>}
            {s.events.map((e, i) => (
              <Text key={i}>
                {date(e.occurredAt)} · {labels[e.status]}
              </Text>
            ))}
          </View>
        ))}
      </View>
    );
  if (card.kind === "eligibility")
    return (
      <View style={styles.item}>
        <Text>{card.ref} · Điều kiện trả hàng</Text>
        {card.items.map((item) => (
          <View key={item.position}>
            <Text>
              {item.position}. {item.productName} {item.variantName}
            </Text>
            <Text>Số lượng còn lại {item.availableReturnQuantity}</Text>
            {item.ineligibleReason && (
              <Text>{labels[item.ineligibleReason]}</Text>
            )}
            {item.allowedRules.map((r) => (
              <Text key={r.reasonCode}>
                {[
                  labels[r.reasonCode],
                  r.windowDays + " ngày (còn " + r.daysRemaining + " ngày)",
                  r.requiresOriginalSeal && "Còn nguyên niêm phong",
                  "Đã dùng tối đa " + r.maxUsagePercentage + "%",
                  r.requiresEvidenceVideo && "Cần video",
                  r.requiresEvidenceImage && "Cần ảnh",
                  r.allowStoreDropoff && "Nhận tại cửa hàng",
                  r.allowCarrierPickup && "Nhận qua vận chuyển",
                  r.requiresManualReview && "Cần xét duyệt",
                  r.shippingFeeBearer === "CUSTOMER"
                    ? "Khách chịu phí"
                    : "GlowUp chịu phí",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            ))}
          </View>
        ))}
        <Text>Kết quả kiểm tra không phải xác nhận duyệt trả hàng.</Text>
      </View>
    );
  return <Text>{orderNotice(card.kind)}</Text>;
}
export function DraftCard({
  draft,
  busy,
  decide,
}: {
  draft: Draft;
  busy: boolean;
  decide: (action: "confirm" | "cancel") => void;
}) {
  return (
    <View style={styles.item}>
      <Text style={styles.title}>
        Lưu {draft.displayName} vào danh sách yêu thích?
      </Text>
      <Text>Hết hạn lúc {time(draft.expiresAt)}</Text>
      <View style={styles.row}>
        <Button
          label={draft.confirmLabel}
          disabled={busy}
          onPress={() => decide("confirm")}
        />
        <Button
          label={draft.cancelLabel}
          disabled={busy}
          onPress={() => decide("cancel")}
        />
      </View>
    </View>
  );
}
