import { Text, View } from "nsh";
import { capitals, inside, t } from "../i18n";
import { Tap } from "./Controls";
import { Icon } from "./Icon";
import { center, ink, inset, radius, row, type } from "../theme";
import { Retry } from "./Retry";

export function SeeAll(p: { id: string; label: string; press: () => void }) {
  return (
    <Tap
      id={p.id}
      label={t("See all {label}", { label: inside(p.label) })}
      press={p.press}
      style={[row, center, {
        gap: 4,
        minHeight: 44,
        paddingHorizontal: 10,
        borderRadius: radius.button,
      }]}
    >
      <Text style={[type.label, { fontSize: 13, color: ink.accent }]}>{t("See all")}</Text>
      <Icon name="right" size={14} color={ink.accent} />
    </Tap>
  );
}

/** A list that loads as it scrolls: whether its next page is loading, why it failed, and how to try again. */
export interface Growing {
  more: () => boolean;
  failed: () => string;
  retry: () => void;
}
/** The end of a growing list: a short row while the next page loads, or the failure and a retry. */
export function ListEnd(p: { state: Growing }) {
  return (
    <>
      {p.state.failed()
        ? (
          <View
            testID="list-failed"
            style={[row, center, { gap: 14, paddingVertical: 18, flexWrap: "wrap" }]}
          >
            <Text style={[type.body, { textAlign: "center" }]}>{p.state.failed()}</Text>
            <Retry
              id="list-retry"
              small
              icon="restart"
              label={t("Try again")}
              press={p.state.retry}
            />
          </View>
        )
        : p.state.more()
        ? (
          <View
            testID="list-loading"
            accessible
            accessibilityLabel={t("Loading more")}
            accessibilityState={{ busy: true }}
            style={[row, center, { paddingVertical: 18 }]}
          >
            <Text style={[type.mono, { color: ink.muted }]}>{capitals(t("Loading more…"))}</Text>
          </View>
        )
        : null}
    </>
  );
}

/** The end of a growing page that scrolls on its own: the same row, over the bottom of the page. */
export function PageEnd(p: { state: Growing }) {
  return (
    <>
      {p.state.more() || p.state.failed()
        ? (
          <View
            style={{
              position: "absolute",
              left: inset(),
              right: inset(),
              bottom: 20,
              borderRadius: radius.button,
              backgroundColor: ink.raised,
            }}
          >
            <ListEnd state={p.state} />
          </View>
        )
        : null}
    </>
  );
}

export function PageStatus(p: { state: { problem: () => string; retry: () => void } }) {
  return (
    <View style={[center, { flex: 1, padding: 24, gap: 12 }]}>
      <Text style={type.body}>{p.state.problem() || t("Loading…")}</Text>
      {p.state.problem() ? <Retry label={t("Try again")} press={p.state.retry} /> : null}
    </View>
  );
}
