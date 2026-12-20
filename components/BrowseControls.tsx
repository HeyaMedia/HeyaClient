import { Text, View } from "nsh";
import { Button } from "./Controls";
import { center, ink, inset, radius, row, type } from "../theme";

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
      {p.state.failed() ? (
        <View testID="list-failed" style={[row, center, { gap: 14, paddingVertical: 18, flexWrap: "wrap" }]}>
          <Text style={[type.body, { textAlign: "center" }]}>{p.state.failed()}</Text>
          <Button id="list-retry" small icon="restart" label="Try again" press={p.state.retry} />
        </View>
      ) : p.state.more() ? (
        <View
          testID="list-loading"
          accessible
          accessibilityLabel="Loading more"
          accessibilityState={{ busy: true }}
          style={[row, center, { paddingVertical: 18 }]}
        >
          <Text style={[type.mono, { color: ink.muted }]}>LOADING MORE…</Text>
        </View>
      ) : null}
    </>
  );
}

/** The end of a growing page that scrolls on its own: the same row, over the bottom of the page. */
export function PageEnd(p: { state: Growing }) {
  return (
    <>
      {p.state.more() || p.state.failed() ? (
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
      ) : null}
    </>
  );
}

export function PageStatus(p: { state: { problem: () => string; retry: () => void } }) {
  return (
    <View style={[center, { flex: 1, padding: 24, gap: 12 }]}>
      <Text style={type.body}>{p.state.problem() || "Loading…"}</Text>
      {p.state.problem() ? <Button label="Try again" press={p.state.retry} /> : null}
    </View>
  );
}
