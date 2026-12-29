import React, { useEffect, useState } from "react";
import {
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  useNavigation,
  useIsFocused,
  type NavigationProp,
} from "@react-navigation/native";
import { generateUUID } from "../../api/apiClient";
import { agentPost, openAgent, watchVisibility } from "../../api/agentApi";
import { useAuthStore } from "../../store/useAuthStore";
import {
  type Client,
  type WishProps,
  useShopping,
  useOrders,
  useWish,
  useSession,
} from "../../agent/use-agent";
import { type Post } from "../../agent/transport";
import { epoch, invalidateAgent } from "../../agent/session";
import { canSave, start, date, labels } from "../../agent/routes";
import { Answer, Button, Details, DraftCard, styles, type Open } from "./Cards";
import { revealComposer } from "./revealComposer";

type ChatView = React.ComponentRef<typeof ScrollView>;
const ChatScroll = React.createContext<React.RefObject<ChatView | null> | null>(
  null,
);

function Composer({
  label,
  value,
  change,
  disabled,
  send,
  button,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  disabled: boolean;
  send: () => void;
  button: string;
}) {
  const scroll = React.useContext(ChatScroll);
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const row = React.useRef<React.ComponentRef<typeof View>>(null);
  const reveal = React.useCallback(() => {
    if (Platform.OS !== "android" || !input.current?.isFocused()) return;
    const view = scroll?.current;
    const field = row.current;
    if (!view || !field) return;
    revealComposer(
      view,
      field,
      () =>
        row.current === field && input.current?.isFocused()
          ? Keyboard.metrics()?.screenY
          : undefined,
      StatusBar.currentHeight ?? 0,
    );
  }, [scroll]);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = Keyboard.addListener("keyboardDidShow", reveal);
    return () => sub.remove();
  }, [reveal]);
  return (
    <View style={styles.row} ref={row} collapsable={false}>
      <TextInput
        ref={input}
        onFocus={reveal}
        style={styles.field}
        accessibilityLabel={label}
        value={value}
        placeholder={label}
        maxLength={1000}
        editable={!disabled}
        onChangeText={change}
        returnKeyType="send"
        onSubmitEditing={send}
      />
      <Button
        label={button}
        disabled={disabled || !value.trim()}
        onPress={send}
      />
    </View>
  );
}
function Status({ busy, text }: { busy: boolean; text: string }) {
  return busy || text ? (
    <Text accessibilityLiveRegion="polite">
      {busy ? "Đang kiểm tra…" : text}
    </Text>
  ) : null;
}
function Wish(props: WishProps & { go: Open }) {
  const w = useWish(props);
  if (!props.active)
    return w.disabled ? null : (
      <Button label="Lưu yêu thích" onPress={w.open} />
    );
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Yêu thích · Riêng tư</Text>
      {w.draft && !w.retry && (
        <DraftCard draft={w.draft} decide={w.decide} busy={w.busy} />
      )}
      <Status busy={w.busy} text={w.notice} />
      {w.retry ? (
        <Button
          label="Thử lại"
          disabled={w.waiting || w.busy}
          onPress={w.again}
        />
      ) : (
        w.turn && (
          <Composer
            label="Tin nhắn yêu thích"
            button="Gửi riêng"
            value={w.message}
            change={w.setMessage}
            disabled={w.busy}
            send={w.send}
          />
        )
      )}
      <Button label="Mở Yêu thích" onPress={() => props.go("WISH")} />
      {!w.busy && !w.retry && !w.draft && (
        <Button label="Quay lại" onPress={w.back} />
      )}
    </View>
  );
}
function Orders({ client, go }: { client: Client; go: Open }) {
  const o = useOrders(client);
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Đơn hàng riêng</Text>
      <Button
        label={start}
        disabled={o.busy || o.disabled || !!o.retry}
        onPress={o.list}
      />
      <Button label="Trang đơn hàng" onPress={() => go("ORDERS")} />
      <Status busy={o.busy} text={o.error} />
      {o.retry && (
        <Button label="Thử lại" disabled={o.waiting} onPress={o.again} />
      )}
      {o.card && (
        <>
          <Text>Kiểm tra lúc {date(o.card.checkedAt)}</Text>
          <Details card={o.card} />
        </>
      )}
      {o.choices?.map((p) => (
        <View style={styles.item} key={p.ref}>
          {"createdAt" in p &&
            "status" in p &&
            typeof p.createdAt === "string" &&
            typeof p.status === "string" && (
              <Text>
                {p.ref} · {date(p.createdAt)} · {labels[p.status]}
              </Text>
            )}
          <Button
            label={"Theo dõi " + p.ref}
            onPress={() => o.pick(p.trackChoiceId)}
          />
          <Button
            label={"Điều kiện trả " + p.ref}
            onPress={() => o.pick(p.returnChoiceId)}
          />
        </View>
      ))}
    </View>
  );
}
function Shopping({
  client,
  go,
  personal,
}: {
  client: Client;
  go: Open;
  personal: boolean;
}) {
  const s = useShopping(client),
    r = s.reply;
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Trợ lý mua sắm</Text>
      <Button label="Bắt đầu lại" onPress={s.reset} disabled={s.disabled} />
      {!!s.question && <Text>{s.question}</Text>}
      <Status busy={s.busy} text={s.error} />
      {s.retry && (
        <Button label="Gửi lại" disabled={s.waiting} onPress={s.again} />
      )}
      {!s.busy &&
        !s.error &&
        (r ? (
          <>
            <Answer reply={r} open={go} />
            {personal && canSave(r) && (
              <Wish
                client={client}
                key={r.requestId}
                source={r}
                active={s.saving}
                setActive={s.setSaving}
                go={go}
              />
            )}
            {!s.saving &&
              r.choices.map((c) => (
                <Button
                  key={c.id}
                  label={c.label}
                  onPress={() => s.send(c.label, c.id)}
                />
              ))}
          </>
        ) : (
          <Button
            label="Tìm hai serum dưới 300k"
            onPress={() => s.send("Tìm hai serum dưới 300k")}
          />
        ))}
      {!s.saving && !s.disabled && (
        <Composer
          label="Tin nhắn"
          button="Gửi"
          value={s.value}
          change={s.setValue}
          send={() => s.send(s.value)}
          disabled={s.busy || !!s.retry}
        />
      )}
    </View>
  );
}
export function Conversation({
  post,
  go,
  synthetic = false,
}: {
  post: Post;
  go: Open;
  synthetic?: boolean;
}) {
  const { client, key, lost } = useSession(post, generateUUID);
  const personal = !lost && (synthetic || !!epoch());
  return (
    <View style={{ gap: 12 }} key={key}>
      {!personal && (
        <Button label="Vui lòng đăng nhập lại" onPress={() => go("LOGIN")} />
      )}
      <Shopping client={client} go={go} personal={personal} />
      {personal && <Orders client={client} go={go} />}
    </View>
  );
}
export default function CustomerAgentScreen({ fixture }: { fixture?: Post }) {
  const scroll = React.useRef<ChatView>(null);
  const nav =
    useNavigation<NavigationProp<Record<string, object | undefined>>>();
  const [visible, setVisible] = useState(
    Platform.OS === "web" || AppState.currentState === "active",
  );
  const focused = useIsFocused();
  const [error, fail] = useState("");
  const origin = Platform.OS === "web" ? window.location.origin : undefined;
  const post = __DEV__ && fixture ? fixture : agentPost(origin);
  useEffect(() => {
    const detach =
      Platform.OS === "web" ? undefined : watchVisibility(AppState, setVisible);
    const stop = useAuthStore.subscribe((s, p) => {
      if (s.token !== p.token || s.user !== p.user) invalidateAgent();
    });
    return () => {
      stop();
      detach?.();
    };
  }, []);
  const go: Open = (key, slug) => {
    fail("");
    try {
      if (
        openAgent(
          key,
          slug,
          (name, params) => nav.navigate(name, params),
          (path) => window.location.assign(path),
          origin,
        )
      )
        return;
    } catch {
      /* Do not fall through to an untrusted URL. */
    }
    fail("Không thể mở đích này. Hãy dùng tìm kiếm hoặc Trợ giúp.");
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#fcf2f6" }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{ padding: 12, gap: 12 }}
        >
          <Text style={styles.title}>GlowUp · Dữ liệu thử nghiệm</Text>
          <View style={styles.row}>
            <Button label="Mở tìm kiếm" onPress={() => go("SEARCH")} />
            <Button label="Trợ giúp" onPress={() => go("open_help")} />
            <Button label="FAQ" onPress={() => go("/faq")} />
          </View>
          <Status text={error} busy={false} />
          {visible &&
            focused &&
            (post ? (
              <ChatScroll.Provider value={scroll}>
                <Conversation post={post} go={go} synthetic={!!fixture} />
              </ChatScroll.Provider>
            ) : (
              <Text>Trợ lý hiện chưa khả dụng.</Text>
            ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
