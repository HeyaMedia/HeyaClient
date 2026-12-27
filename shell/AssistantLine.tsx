// The line at the end of each tab of the assistant.
import { View, type ViewRef } from "nsh";
import { Input } from "nsh/base";
import { t } from "../i18n";
import { Circle } from "../components/Controls";
import { fieldText, ink, radius, row } from "../theme";

/** The line to write in, with one button at its end. */
export function Line(p: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  change: (text: string) => void;
  send: () => void;
  /** Whether it can be sent without words. */
  empty?: boolean;
  /** While something runs, the button ends it. */
  stop?: () => void;
  node: (node: ViewRef) => void;
}) {
  return (
    <View
      style={[row, {
        gap: 2,
        minHeight: 46,
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: radius.round,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.ghost,
      }]}
    >
      <Input
        testID={p.id}
        accessibilityLabel={p.label}
        placeholder={p.placeholder}
        value={p.value}
        ref={p.node}
        onChange={(e) => p.change(e.value.slice(0, 2000))}
        onSubmit={() => p.send()}
        submitBehavior="submit"
        style={{
          flex: 1,
          height: 40,
          fontSize: fieldText(14.5),
          color: ink.text,
          caretColor: ink.accent,
          placeholderColor: ink.muted,
        }}
      />
      {p.stop
        ? (
          <Circle
            id={p.id + "-stop"}
            icon="close"
            size={16}
            filled
            label={t("Stop")}
            press={p.stop}
          />
        )
        : (
          <Circle
            id={p.id + "-send"}
            icon="right"
            size={18}
            filled
            disabled={!p.empty && !p.value.trim()}
            label={t("Send")}
            press={p.send}
          />
        )}
    </View>
  );
}
