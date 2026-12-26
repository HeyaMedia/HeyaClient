// The inner edge of the side menu and of the panel with the queue or the lyrics. Drag it to
// change the width; a double click brings back the usual one. This device keeps both.
import { batch, cleanup, signal, Storage, untracked, View } from "nsh";
import { t } from "../i18n";
import { dragged, ink, limitWidth, panelWidth, sideWidth, widths } from "../theme";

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
  let wanted: number | undefined;
  let frame: number | undefined;
  const settle = (value?: number) => widths.set({ ...untracked(widths), [of]: value });
  const save = () => void Storage.setItem(key, JSON.stringify(untracked(widths))).catch(() => {});
  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
  cleanup(() => {
    stop();
    if (untracked(dragged)?.of === of) dragged.set(undefined);
  });
  /** Several moves can come within one frame. Only the last one counts. */
  const follow = () => {
    frame = undefined;
    dragged.set({ of, width: untracked(() => limitWidth[of](wanted!)) });
  };
  const end = () => {
    stop();
    batch(() => {
      if (wanted !== undefined) settle(untracked(() => limitWidth[of](wanted!)));
      dragged.set(undefined);
      held.set(false);
    });
    save();
  };
  const marked = () => over() || held();
  return (
    <View
      testID={"resize-" + of}
      role="adjustable"
      accessibilityLabel={of === "side" ? t("Width of the side menu") : t("Width of the panel")}
      accessibilityValue={{ now: Math.round(now()) }}
      focusable
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      onTouchStart={(e) => {
        from = e.nativeEvent.pageX;
        width = untracked(now);
        wanted = undefined;
        held.set(true);
      }}
      onTouchMove={(e) => {
        const by = (e.nativeEvent.pageX - from) * towards;
        if (wanted === undefined && Math.abs(by) < 3) return;
        wanted = width + by;
        frame ??= requestAnimationFrame(follow);
      }}
      onTouchEnd={() => {
        const time = Date.now();
        const twice = wanted === undefined && time - last < 400;
        last = wanted === undefined ? time : 0;
        if (twice) settle(undefined);
        end();
      }}
      onTouchCancel={end}
      onKeyDown={(e) => {
        const by = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0;
        if (!by) return;
        settle(untracked(() => limitWidth[of](now() + by * towards)));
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
