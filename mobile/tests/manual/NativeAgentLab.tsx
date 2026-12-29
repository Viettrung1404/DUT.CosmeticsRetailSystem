// Isolated development entry only. Never imported by App.js or the release navigator.
import React, { useRef, useState } from "react";
import { Button, View, ScrollView, Text } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import CustomerAgentScreen from "../../src/screens/agent/CustomerAgentScreen";
import type { Post } from "../../src/agent/transport";
import { invalidateAgent } from "../../src/agent/session";
import { postLab } from "./postLab";
import { reply } from "./reply.cjs";

// The lab setup copies the same public test file used by both Vitest runs.
const readSamples = () =>
  require("./samples") as {
    samples: Record<
      string,
      { data: Record<string, unknown>; status: number; path: string }
    >;
  };
const Stack = createNativeStackNavigator();
function Lab({ network }: { network: boolean }) {
  const selected = useRef("results");
  const [session, renew] = useState(0);
  const [count, show] = useState(0);
  const [post] = useState<Post>(
    () => async (req: Parameters<Post>[0], signal: AbortSignal) => {
      show((n) => n + 1);
      const key = selected.current;
      if (network) return postLab(req, signal);
      await new Promise((r) => setTimeout(r, 600));
      if (key === "offline") throw Error("offline");
      const sample = readSamples().samples[key];
      if (!sample || sample.path !== req.path)
        throw Error("select matching channel");
      const data = reply(sample, req.body);
      return {
        status: sample.status,
        headers: new Headers(),
        json: async () => data,
      };
    },
  );
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Text>
        Fixture {network ? "loopback" : "cục bộ"} · Số lần gửi {count}
      </Text>
      <View style={{ height: 52 }}>
        <ScrollView keyboardShouldPersistTaps="handled" horizontal>
          {!network &&
            [
              "results",
              "comparison",
              "clarify",
              "stock",
              "policy",
              "unknown",
              "decline",
              "outside",
              "orders",
              "tracking",
              "unverified",
              "eligibility",
              "ready",
              "draft",
              "cancelled",
              "saved",
              "pending",
              "offline",
            ].map((key) => (
              <Button
                title={key}
                key={key}
                onPress={() => {
                  selected.current = key;
                }}
              />
            ))}
          <Button title="logout" onPress={invalidateAgent} />
          <Button title="login" onPress={() => renew((n) => n + 1)} />
        </ScrollView>
      </View>
      <CustomerAgentScreen fixture={post} key={session} />
    </SafeAreaView>
  );
}
function Local() {
  return <Lab network={false} />;
}
function Http() {
  return <Lab network />;
}
export function NativeHttpLab() {
  return <Entry screen={Http} />;
}
export default function NativeAgentLab() {
  return <Entry screen={Local} />;
}
function Entry({ screen }: { screen: typeof Local }) {
  if (!__DEV__) throw Error("Test entry only");
  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Lab" component={screen} />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
