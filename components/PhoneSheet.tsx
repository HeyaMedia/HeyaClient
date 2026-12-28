// A sheet from the bottom of a phone, in place of the dialogs, menus and popovers of a desktop.
// A swipe down, a tap beside it, Escape and the back button close it.
import { type JSX, Scroll, Text, View, windowSize } from "nsh";
import { Sheet } from "nsh/base";
import { capitals, inside, t } from "../i18n";
import { curve, ink, row, sheetPane, type } from "../theme";
import { Circle } from "./Controls";

export function PhoneSheet(p: {
  label: string;
  title?: string;
  eyebrow?: string;
  /** The ID of its close button. A sheet without one closes by a swipe or a tap beside it. */
  closeId?: string;
  close: () => void;
  /** Buttons beside its title. */
  actions?: JSX.Element;
  /** It takes most of the window, and its content scrolls by itself. */
  tall?: boolean;
  /** A tap beside it or a swipe must not close it, because it holds unsaved input. */
  firm?: boolean;
  /** Runs once it stands. */
  opened?: () => void;
  /** Stands between its title and its content. */
  notice?: JSX.Element;
  /** Its content scrolls inside the sheet. */
  scroll?: boolean;
  children: JSX.Element;
}) {
  const most = () => Math.round(windowSize().height * 0.9);
  return (
    <Sheet
      open
      accessibilityLabel={p.label}
      closeOnEscape={false}
      closeOnBackdropPress={!p.firm}
      closeOnSwipe={!p.firm}
      autoFocus={false}
      onOpen={() => p.opened?.()}
      onCancel={() => {
        if (!p.firm) p.close();
      }}
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropStyle={{ backgroundColor: "#00000099" }}
      popupStyle={{
        height: p.tall ? most() : undefined,
        maxHeight: most(),
        ...sheetPane(),
        // A phone on its side is wide, and rows across all of it are hard to read.
        width: Math.min(640, windowSize().width),
        marginLeft: Math.max(0, (windowSize().width - 640) / 2),
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderCurve: curve(),
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: ink.rule,
        overflow: "hidden",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <View style={{ height: 18, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: ink.track }} />
      </View>
      {p.title
        ? (
          <View
            style={[row, {
              gap: 6,
              minHeight: 48,
              paddingLeft: 20,
              paddingRight: 10,
              paddingBottom: 6,
            }]}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              {p.eyebrow
                ? (
                  <Text style={[type.mono, { color: ink.accent, numberOfLines: 1 }]}>
                    {capitals(p.eyebrow)}
                  </Text>
                )
                : null}
              <Text role="header" style={[type.section, { fontSize: 20, numberOfLines: 2 }]}>
                {p.title}
              </Text>
            </View>
            {p.actions ?? null}
            {p.closeId
              ? (
                <Circle
                  id={p.closeId}
                  label={t("Close {title}", { title: inside(p.title) })}
                  icon="close"
                  size={18}
                  press={p.close}
                />
              )
              : null}
          </View>
        )
        : null}
      {p.notice ?? null}
      {p.scroll
        ? (
          <Scroll
            style={{ flexShrink: 1, minHeight: 0 }}
            contentStyle={{ paddingBottom: 14 }}
            keyboardShouldPersistTaps="handled"
          >
            {p.children}
          </Scroll>
        )
        : <View style={{ flexShrink: 1, flexGrow: 1, minHeight: 0 }}>{p.children}</View>}
    </Sheet>
  );
}
