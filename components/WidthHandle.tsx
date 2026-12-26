// The inner edge of the side menu and of the panel with the queue or the lyrics. Drag it to
// change the width; a double click brings back the usual one. This device keeps both.
import { signal, Storage, untracked, View } from "nsh";
import { ink, panelWidth, sideWidth, widths } from "../theme";

const key = "heya.widths";
void Storage.getItem(key).then((text) => {
  const saved = JSON.parse(text ?? "{}");
  const read = (value: unknown) => typeof value === "number" && value > 0 ? value : undefined;
  widths.set({ side: read(saved?.side), panel: read(saved?.panel) });
}).catch(() => {});

export function WidthHandle(p: { of: "side" | "panel" }) {
  const of = untracked(() => p.of);
  const now = of === "side" ? sideWidth : panelWidth;
  const towards = of === "side" ? 1 : -1;
  const over = signal(false);
  const held = signal(false);
  let from = 0;
  let width = 0;
  let last = 0;
  let moved = false;
  const set = (value?: number) => widths.set({ ...untracked(widths), [of]: value });
  const save = () => void Storage.setItem(key, JSON.stringify(untracked(widths))).catch(() => {});
  /** The width that shows, so the next drag starts where the limits ended this one. */
  const settle = () => {
    held.set(false);
    if (moved) set(untracked(now));
    save();
  };
  const marked = () => over() || held();
  return (
    <View
      testID={"resize-" + of}
      accessibilityLabel={of === "side" ? "Width of the side menu" : "Width of the panel"}
      accessibilityValue={{ now: Math.round(now()) }}
      focusable
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      onTouchStart={(e) => {
        from = e.nativeEvent.pageX;
        width = untracked(now);
        moved = false;
        held.set(true);
      }}
      onTouchMove={(e) => {
        const by = (e.nativeEvent.pageX - from) * towards;
        if (!moved && Math.abs(by) < 3) return;
        moved = true;
        set(Math.round(width + by));
      }}
      onTouchEnd={() => {
        const time = Date.now();
        if (!moved && time - last < 400) set(undefined);
        last = moved ? 0 : time;
        settle();
      }}
      onTouchCancel={settle}
      onKeyDown={(e) => {
        const by = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0;
        if (!by) return;
        set(untracked(now) + by * towards);
        set(untracked(now));
        save();
      }}
      focusVisibleStyle={{ backgroundColor: ink.primary }}
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        width: 9,
        zIndex: 4,
        cursor: "col-resize",
        ...(of === "side" ? { right: 0 } : { left: 0 }),
      }}
    >
      <View
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          width: 2,
          backgroundColor: ink.accent,
          opacity: marked() ? 0.8 : 0,
          ...(of === "side" ? { right: 0 } : { left: 0 }),
        }}
      />
    </View>
  );
}
