import { expect, it, vi } from "vitest";
import { revealComposer } from "@/screens/agent/revealComposer";

function layout(top: number, height: number) {
  return {
    measureInWindow: (
      cb: (x: number, y: number, w: number, h: number) => void,
    ) => cb(0, top, 360, height),
  };
}

it("UI-06 only reveals rows clipped after resizing, including a wrapped send button", () => {
  const scroll = vi.fn();
  const view = {
    ...layout(123, 380),
    scrollResponderScrollNativeHandleToKeyboard: scroll,
  };
  const keyboard = () => 503;
  revealComposer(view, layout(383, 46), keyboard);
  expect(scroll).not.toHaveBeenCalled();
  const hidden = layout(513, 46);
  revealComposer(view, hidden, keyboard);
  expect(scroll).toHaveBeenCalledWith(hidden, 131, true);
  const wrapped = layout(445, 98);
  revealComposer(view, wrapped, keyboard);
  expect(scroll).toHaveBeenLastCalledWith(wrapped, 131, true);
  expect(scroll).toHaveBeenCalledTimes(2);
});

it("UI-06 accounts for the difference between window and screen origins", () => {
  const scroll = vi.fn();
  const view = {
    ...layout(97, 380),
    scrollResponderScrollNativeHandleToKeyboard: scroll,
  };
  // The window excludes the system bar. The keyboard's screen Y includes it.
  const clipped = layout(449, 46);
  revealComposer(view, clipped, () => 503);
  expect(scroll).toHaveBeenCalledWith(clipped, 131, true);
});

it("UI-06 keeps the bottom clear during the Gboard resize animation", () => {
  const scroll = vi.fn();
  const row = layout(487, 46);
  for (const height of [634, 625, 477]) {
    const view = {
      ...layout(97, height),
      scrollResponderScrollNativeHandleToKeyboard: scroll,
    };
    revealComposer(view, row, () => 503, 26);
    expect(scroll).toHaveBeenLastCalledWith(row, 131, true);
  }
  expect(scroll).toHaveBeenCalledTimes(3);
});

it("UI-05/06 ignores late measurements after blur, logout or keyboard close", () => {
  const scroll = vi.fn();
  const view = {
    ...layout(123, 380),
    scrollResponderScrollNativeHandleToKeyboard: scroll,
  };
  const current = vi.fn().mockReturnValueOnce(503).mockReturnValue(undefined);
  revealComposer(view, layout(513, 46), current);
  expect(scroll).not.toHaveBeenCalled();
  expect(current).toHaveBeenCalledTimes(2);
});

it("UI-06 retries after the shrinking viewport initially clamps a long draft", () => {
  const frames: (() => void)[] = [];
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => frames.push(fn));
  try {
    const scroll = vi.fn();
    const row = layout(580, 46);
    const view = {
      ...layout(97, 634),
      scrollResponderScrollNativeHandleToKeyboard: scroll,
    };
    revealComposer(view, row, () => 503, 26);
    expect(scroll).toHaveBeenCalledWith(row, 131, true);
    view.measureInWindow = layout(97, 380).measureInWindow;
    expect(frames).toHaveLength(1);
    frames.shift()?.();
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(frames).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
