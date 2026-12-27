// What the page itself says about a start: why nothing plays, with a way to try again, and what is
// starting when no button on the page shows it.
import { effect, type JSX, signal, Text, untracked, View } from "nsh";
import { t } from "../i18n";
import {
  cancelStart,
  leaveStart,
  playbackError,
  playbackRetry,
  starting,
  startUnseen,
} from "../starting";
import { current } from "../store";
import { ink, pane, reduceMotion, rounding, row, type } from "../theme";
import { Button, Circle } from "./Controls";
import { Spinner } from "./StartRing";

/** Lies at the top center of the page. Mount it once in the shell. */
export function StartNotice() {
  let page = untracked(current).key;
  effect(() => {
    const now = current().key;
    if (now === page) return;
    page = now;
    queueMicrotask(leaveStart);
  });
  // A quick start needs no words.
  const slow = signal(false);
  effect(() => {
    if (!startUnseen()) return;
    const timer = setTimeout(() => slow.set(true), 300);
    return () => {
      clearTimeout(timer);
      queueMicrotask(() => slow.set(false));
    };
  });
  return (
    <View
      testID="start-notice"
      accessibilityLiveRegion="assertive"
      style={{
        position: "absolute",
        top: 20,
        alignSelf: "center",
        maxWidth: "100%",
        paddingHorizontal: 16,
        zIndex: 11,
        pointerEvents: "box-none",
      }}
    >
      {playbackError()
        ? (
          <Panel role="alert" edge={ink.poor}>
            <Text style={[type.label, { flexShrink: 1, fontWeight: 520 }]}>{playbackError()}</Text>
            {playbackRetry()
              ? (
                <Button
                  small
                  primary
                  id="playback-retry"
                  label={t("Try again")}
                  press={() => playbackRetry()?.()}
                />
              )
              : null}
            <Circle
              id="playback-dismiss"
              label={t("Dismiss")}
              icon="close"
              size={16}
              press={() => playbackError.set("")}
            />
          </Panel>
        )
        : slow() && startUnseen()
        ? (
          <Panel role="status" edge={ink.rule}>
            <Spinner size={20} />
            <Text style={[type.label, { flexShrink: 1, fontWeight: 520 }]}>
              {starting()?.title
                ? t("Starting {title}", { title: starting()!.title })
                : t("Starting…")}
            </Text>
            <Button small quiet id="start-cancel" label={t("Cancel")} press={cancelStart} />
          </Panel>
        )
        : null}
    </View>
  );
}

function Panel(p: { role: "alert" | "status"; edge: string; children: JSX.Element }) {
  const shown = signal(untracked(reduceMotion));
  queueMicrotask(() => shown.set(true));
  return (
    <View
      testID="start-panel"
      role={p.role}
      style={[
        row,
        {
          gap: 14,
          maxWidth: 640,
          minHeight: 56,
          paddingLeft: 18,
          paddingRight: 8,
          paddingVertical: 8,
          ...rounding.button,
          borderWidth: 1,
          borderColor: p.edge,
          ...pane("panel"),
          opacity: shown() ? 1 : 0,
          transform: [{ translateY: shown() ? 0 : -8 }],
          transitionProperty: "opacity, transform",
          transitionDuration: reduceMotion() ? 0 : 160,
        },
      ]}
    >
      {p.children}
    </View>
  );
}
