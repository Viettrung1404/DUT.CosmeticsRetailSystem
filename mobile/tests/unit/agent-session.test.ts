import { vi, it, expect } from "vitest";
import { watchSession } from "@/agent/session";
import { useAuthStore } from "@/store/useAuthStore";
vi.mock("@/utils/secureStore", () => ({
  getItemAsync: vi.fn(() => new Promise(() => {})),
}));
vi.mock("@/api/apiClient", () => ({ default: {} }));
vi.mock("@/services/behaviorTracker", () => ({
  getMobileBehaviorTracker: vi.fn(),
}));
it("UI-05 before logout can await token storage", () => {
  const clear = vi.fn(),
    stop = watchSession(clear);
  void useAuthStore.getState().logout();
  expect(clear).toHaveBeenCalledWith(true);
  stop();
});
import { watchVisibility } from "@/api/agentApi";
it("UI-05 background invalidates synchronously even if resume batches the renders", () => {
  const hide = vi.fn(),
    clear = vi.fn(),
    stop = watchSession(clear);
  let change!: (s: string) => void;
  const remove = vi.fn();
  const detach = watchVisibility(
    {
      currentState: "background",
      addEventListener: (_, fn) => {
        change = fn;
        return { remove };
      },
    },
    hide,
  );
  expect(hide).toHaveBeenLastCalledWith(false);
  change("active");
  expect(hide).toHaveBeenLastCalledWith(true);
  clear.mockClear();
  change("inactive");
  change("active");
  expect(clear).toHaveBeenCalledWith(true);
  expect(hide.mock.calls.slice(-2)).toEqual([[false], [true]]);
  detach();
  stop();
  expect(remove).toHaveBeenCalledOnce();
});
