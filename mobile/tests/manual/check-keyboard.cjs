// UI-06: run while typing on the isolated USB device. Never print the UI tree.
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
function adb(...args) {
  try {
    return execFileSync("adb", ["-d", ...args], {
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      timeout: 15000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw Error(
      "Cannot read device. Check adb -d get-state and the focused window.",
    );
  }
}
const mode = process.argv[2];
assert(["public", "wish"].includes(mode), "Expected public or wish");
const windows = adb("shell", "dumpsys", "window");
assert(/mCurrentFocus.*host\.exp\.exponent/.test(windows), "Focus Expo Go");
const ime = Number(
  /type=ime frame=\[0,(\d+)\].*visible=true/.exec(windows)?.[1],
);
assert(ime > 0, "Open the keyboard first");
const scale =
  Number(adb("shell", "wm", "density").trim().split(/\s+/).at(-1)) / 160;
const nodes = adb("exec-out", "uiautomator", "dump", "/dev/tty")
  .match(/<node [^>]+>/g)
  ?.filter((n) => n.includes('package="host.exp.exponent"'));
assert(
  nodes?.some((n) => n.includes("Fixture ")),
  "Expected agent lab",
);
const labels =
  mode === "wish" ? ["Tin nhắn yêu thích", "Gửi riêng"] : ["Tin nhắn", "Gửi"];
for (const [i, label] of labels.entries()) {
  const node = nodes.find((n) => n.includes('content-desc="' + label + '"'));
  assert(node, "Missing control: " + label);
  assert(node.includes('enabled="true"'), "Disabled: " + label);
  if (!i) assert(node.includes('focused="true"'), "Type in " + label);
  const [, left, top, right, bottom] = node
    .match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
    .map(Number);
  console.log({ label, top, bottom, ime, gap: ime - bottom });
  assert(
    right > left &&
      bottom <= ime &&
      bottom - top >= Math.floor((i ? 44 : 46) * scale),
    "Clipped by viewport or IME: " + label,
  );
}
