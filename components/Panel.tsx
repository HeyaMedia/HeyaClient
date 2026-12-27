// The one look of the panels that open from the player bar and the top bar: the glass, the
// corners and the line around it, and the header with what the panel is called.
import { type JSX, Text, View, type ViewStyle } from "nsh";
import { ink, pane, rounding, row, type, width } from "../theme";

/** The surface of a panel. Its popover also takes `popupMacos={popupGlass()}`. */
export const panelSurface = (wide: number): ViewStyle => ({
  width: Math.min(wide, width() - 24),
  ...rounding.card,
  borderWidth: 1,
  borderColor: ink.rule,
  ...pane("panel", true),
});

/** The name of a panel, a line about it below, and its buttons at the right. */
export function PanelHead(p: {
  title: string;
  line?: string;
  /** The color of the line, where it tells more than usual. */
  lineColor?: string;
  children?: JSX.Element;
}) {
  return (
    <View
      style={[row, {
        gap: 6,
        minHeight: 56,
        paddingLeft: 18,
        paddingRight: 10,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="header" style={[type.title, { numberOfLines: 1 }]}>{p.title}</Text>
        {p.line
          ? (
            <Text
              style={[type.meta, {
                fontSize: 11.5,
                numberOfLines: 1,
                color: p.lineColor ?? ink.muted,
              }]}
            >
              {p.line}
            </Text>
          )
          : null}
      </View>
      {p.children ?? null}
    </View>
  );
}
