// A whole number that can be typed, or changed by one with the buttons beside it.
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { capitals, t } from "../../i18n";
import { modalScope } from "../../components/Modal";
import { fieldText, ink, rounding, row, sunken, type } from "../../theme";
import { Step } from "./parts";

/** The typed number, or nothing when it is none from 1 to `most`. */
export function amountOf(text: string, most: number) {
  const n = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  return n >= 1 && n <= most ? n : undefined;
}

export function Amount(p: {
  id: string;
  label: string;
  /** What the two buttons say to assistive technology. */
  fewer: string;
  more: string;
  /** What is in the field, which may be no number yet. */
  value: string;
  most: number;
  /** Stands behind the number: "GB". */
  unit?: string;
  note: string;
  change: (value: string) => void;
  submit?: () => void;
}) {
  const scope = modalScope();
  const n = () => amountOf(p.value, p.most);
  function set(value: string) {
    scope.changed();
    p.change(value);
  }
  return (
    <View style={{ gap: 8 }}>
      <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(p.label)}</Text>
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Step
          id={p.id + "-fewer"}
          label={p.fewer}
          sign="−"
          disabled={(n() ?? 1) <= 1}
          press={() => set(String(n()! - 1))}
        />
        <View
          style={[row, {
            width: p.unit ? 92 : 64,
            height: 36,
            gap: 6,
            paddingHorizontal: 10,
            ...rounding.button,
            backgroundColor: ink.page,
            ...sunken(),
            borderWidth: 1,
            borderColor: n() ? ink.rule : ink.poor,
          }]}
          focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
        >
          <Input
            testID={p.id + "-count"}
            accessibilityLabel={p.label}
            value={p.value}
            onChange={(e) => set(e.value)}
            onSubmit={() => p.submit?.()}
            autoCorrect={false}
            style={{
              flex: 1,
              minWidth: 0,
              height: 32,
              fontSize: fieldText(15),
              textAlign: "center",
              color: ink.text,
              caretColor: ink.accent,
            }}
          />
          {p.unit ? <Text style={type.meta}>{p.unit}</Text> : null}
        </View>
        <Step
          id={p.id + "-more"}
          label={p.more}
          sign="+"
          disabled={!n() || n()! >= p.most}
          press={() => set(String(n()! + 1))}
        />
        <Text
          style={[type.meta, {
            flex: 1,
            minWidth: 180,
            lineHeight: 19,
            color: n() ? ink.secondary : ink.poor,
          }]}
        >
          {n() ? p.note : t("Write a number from 1 to {most}.", { most: p.most })}
        </Text>
      </View>
    </View>
  );
}

/** The same words for songs at once under Music analysis and under Activity. */
export const songsNote = (usual?: number) =>
  usual === undefined
    ? t("More songs finish a library sooner and leave less power for playback.")
    : t("Default {n}. More songs finish a library sooner and leave less power for playback.", {
      n: usual,
    });
