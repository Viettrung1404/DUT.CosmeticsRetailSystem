import type { View } from "react-native";

type Measurable = Pick<React.ComponentRef<typeof View>, "measureInWindow">;

// Android can finish resizing after its initial scroll-to-focus. Measure
// the entire row because the button can wrap below the input.
export function revealComposer<Row extends Measurable>(
  scroll: Measurable & {
    scrollResponderScrollNativeHandleToKeyboard(
      row: NoInfer<Row>,
      offset: number,
      clamp: boolean,
    ): void;
  },
  row: Row,
  keyboardTop: () => number | undefined,
  windowInset = 0,
) {
  const edge = keyboardTop();
  if (edge === undefined) return;
  const deadline = Date.now() + 500;
  function measure(initial: boolean) {
    scroll.measureInWindow((_, top, _width, viewport) => {
      // The viewport may still be animating. measureInWindow excludes the
      // status bar, whereas the keyboard and RN responder use screen Y.
      if (edge === undefined || keyboardTop() !== edge) return;
      const visible = Math.min(viewport, edge - top - windowInset);
      if (visible <= 0) return;
      // A scroll issued mid-resize can be capped at the old content limit.
      // Measure once more at the final size, without animating every frame.
      if (
        viewport > visible + 1 &&
        Date.now() < deadline &&
        typeof requestAnimationFrame === "function"
      ) {
        requestAnimationFrame(() => measure(false));
        if (!initial) return;
      }
      row.measureInWindow((_, y, _width, height) => {
        if (keyboardTop() !== edge || y + height <= top + visible) return;
        scroll.scrollResponderScrollNativeHandleToKeyboard(
          row,
          edge - visible + 8,
          true,
        );
      });
    });
  }
  measure(true);
}
