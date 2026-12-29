import React from "react";
import { expect, it, vi } from "vitest";
import NativeAgentLab, { NativeHttpLab } from "../manual/NativeAgentLab";
import { channel, type Attempt } from "@/agent/transport";
import { samples } from "../../../frontend/tests/fixtures/agent-clients/samples";
const { renderToStaticMarkup } = require("react-dom/server");

// Check the manual lab controls without claiming native or navigator coverage.
vi.mock("@react-navigation/native", () => ({
  NavigationContainer: React.Fragment,
}));
vi.mock("@react-navigation/native-stack", () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({ children }: React.PropsWithChildren) => children,
    Screen: ({ component }: { component: React.ElementType }) =>
      React.createElement(component),
  }),
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: React.Fragment,
  SafeAreaView: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock("@/screens/agent/CustomerAgentScreen", () => ({ default: () => null }));

it("N · UI-01/04 can select the unverified order, fallback and rejected source", () => {
  const markup = renderToStaticMarkup(React.createElement(NativeAgentLab));
  expect(markup).toContain(">tracking<");
  for (const key of ["unverified", "decline", "outside"])
    expect(markup).toContain(">" + key + "<");
  expect(markup).not.toContain("loopback");
  const http = renderToStaticMarkup(React.createElement(NativeHttpLab));
  expect(http).toContain("loopback");
  expect(http).not.toContain(">results<");
  expect(http).toContain(">logout<");
});

it("N · UI-04/06 only posts the body to the five loopback mock paths", async () => {
  const { postLab } = await import("../manual/postLab");
  const send = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", send);
  try {
    const lane = channel(postLab, () => true);
    for (const sample of [
      samples.results,
      samples.tracking,
      samples.draft,
      samples.saved,
      samples.cancelled,
    ]) {
      const req = {
        path: sample.path,
        body: sample.body,
        pick: "pick" in sample ? sample.pick : undefined,
        until: Date.now() + 5000,
      } as Attempt;
      send.mockResolvedValueOnce(Response.json(sample.data));
      await lane.send(req);
      expect(send).toHaveBeenLastCalledWith(
        "http://127.0.0.1:3118/api/agent/" + sample.path,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
          signal: expect.any(AbortSignal),
          body: JSON.stringify(sample.body),
        },
      );
    }
    await expect(
      postLab(
        { path: "../other", body: {} } as unknown as Attempt,
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(5);
  } finally {
    vi.unstubAllGlobals();
  }
});
