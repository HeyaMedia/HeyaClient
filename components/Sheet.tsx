import { type JSX, Scroll, View } from "nsh";
import { ink, row } from "../theme";

/** What a dialog scrolls, over buttons that stay in place. */
export function Sheet(p: { children: JSX.Element; actions: JSX.Element }) {
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: 20, gap: 16 }}>
        {p.children}
      </Scroll>
      <View
        style={[row, {
          gap: 10,
          justifyContent: "flex-end",
          flexWrap: "wrap",
          padding: 16,
          borderTopWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        {p.actions}
      </View>
    </View>
  );
}
