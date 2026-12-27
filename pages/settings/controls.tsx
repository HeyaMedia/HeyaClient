// The rows of the settings pages. Settings sit in grouped cards: a heading,
// then rows divided by rules. A row is an on/off switch, a choice among a few
// options, or a label beside its own control.
import {
  type JSX,
  type Signal,
  type StyleProp,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { capitals, plain, said, t } from "../../i18n";
import { Radio, RadioGroup } from "nsh/base";
import {
  center,
  compact,
  curve,
  eases,
  handheld,
  ink,
  radius,
  raised,
  ring,
  rounding,
  row,
  slab,
  sunken,
  type,
} from "../../theme";
import { toneScope } from "../../components/ArtTone";
import { Icon } from "../../components/Icon";
import { focusTarget } from "../../shell/focus";
import { current, restoreFocus } from "../../store";

// Getters read the theme when a row renders, so a live theme change reaches them.
export const divided = {
  borderTopWidth: 1,
  get borderColor() {
    return ink.rule;
  },
};
const heading =
  () => [type.mono, { fontSize: 12, letterSpacing: 2.4, fontWeight: 650, color: ink.text }];

/** A group of settings under a mono heading, in one card. */
export function Group(
  p: { title?: string; note?: string; footer?: string; children: JSX.Element },
) {
  return (
    <View style={{ gap: 10 }}>
      {p.title
        ? (
          <View style={[row, { gap: 10, paddingHorizontal: 2, flexWrap: "wrap" }]}>
            <Text role="header" style={heading()}>
              {capitals(p.title)}
            </Text>
            {p.note
              ? <Text style={[type.mono, { color: ink.accent, letterSpacing: 0.4 }]}>{p.note}</Text>
              : null}
          </View>
        )
        : null}
      <View
        style={{
          ...rounding.card,
          backgroundColor: ink.surface,
          ...slab(),
          borderWidth: 1,
          borderColor: ink.rule,
          overflow: "hidden",
        }}
      >
        {/* Every row draws the rule above it; the card hides the first one. */}
        <View style={{ marginTop: -1 }}>{p.children}</View>
      </View>
      {p.footer
        ? <Text style={[type.meta, { lineHeight: 19, paddingHorizontal: 2 }]}>{p.footer}</Text>
        : null}
    </View>
  );
}

/** A setting's name and what it does. */
export function Label(p: { name: string; description?: string; spoken?: string }) {
  return (
    // On a phone a wide control goes below the text rather than squeeze it.
    <View style={{ flex: 1, minWidth: handheld() ? 180 : 0, gap: 4 }}>
      <Text style={[type.title, { fontSize: 15 }]}>{p.name}</Text>
      {p.description
        ? (
          <Text
            accessibilityLabel={p.spoken}
            style={[type.meta, { fontSize: 13, lineHeight: 19 }]}
          >
            {p.description}
          </Text>
        )
        : null}
    </View>
  );
}

/** The track and knob of an on/off switch. */
export function Knob(p: { on: boolean }) {
  const tone = toneScope();
  return (
    <View
      style={{
        width: 42,
        height: 24,
        borderRadius: 12,
        borderCurve: curve(),
        padding: 3,
        flexShrink: 0,
        backgroundColor: p.on ? tone().flow[0] : ink.track,
        ...sunken(),
        alignItems: p.on ? "flex-end" : "flex-start",
      }}
    >
      <View
        style={{
          width: 18,
          height: 18,
          borderRadius: 9,
          borderCurve: curve(),
          backgroundColor: p.on ? tone().onPrimary : ink.secondary,
          boxShadow: ink.thumbShadow,
        }}
      />
    </View>
  );
}

/** An on/off setting. The whole row toggles it. */
export function Setting(
  p: { name: string; description: string; state: Signal<boolean>; id?: string },
) {
  // The switch rows and the segments (Tap) are stops of the TV layout's arrow
  // keys. A swatch's `ref` does not take the focus, so Tab reaches the swatches.
  const target = focusTarget();
  return (
    <View
      role="switch"
      testID={p.id ?? p.name}
      {...target}
      focusable
      accessibilityLabel={p.name}
      accessibilityState={{ selected: p.state(), checked: p.state() }}
      onPress={() => p.state.update((v) => !v)}
      hoverStyle={{ backgroundColor: ink.hover }}
      focusVisibleStyle={ring()}
      style={[eases(), row, divided, {
        gap: 16,
        paddingHorizontal: 18,
        paddingVertical: 14,
        minHeight: 64,
        cursor: "pointer",
      }]}
    >
      <Label name={p.name} description={p.description} />
      <Knob on={p.state()} />
    </View>
  );
}

/**
 * Options shown side by side, one selected. They are keys: `later` marks them and they show in the
 * chosen language. Tab stops once per group, and the
 * arrow keys choose inside it. Test IDs are `<id>-<option>`.
 */
export function Segments(
  p: { name: string; id: string; options: string[]; value: string; choose: (v: string) => void },
) {
  let group: ViewRef | undefined;
  const tone = toneScope();
  return (
    <RadioGroup
      ref={(node) => {
        group = node;
      }}
      accessibilityLabel={p.name}
      axis="horizontal"
      style={[row, {
        alignSelf: "flex-start",
        flexWrap: "wrap",
        gap: 3,
        padding: 3,
        borderRadius: radius.button + 3,
        borderCurve: curve(),
        backgroundColor: ink.page,
        ...sunken(),
      }]}
    >
      <Each of={p.options}>
        {(opt) => (
          <Segment
            label={p.name + ": " + said(opt())}
            id={p.id + "-" + plain(opt())}
            on={opt() === p.value}
            choose={() => p.choose(opt())}
            group={() => group}
            style={[
              row,
              {
                height: 34,
                paddingHorizontal: compact() ? 10 : 14,
                ...rounding.button,
                backgroundColor: opt() === p.value ? tone().selected : ink.clear,
                ...(opt() === p.value ? raised() : {}),
              },
            ]}
          >
            <Text
              style={[type.label, {
                fontSize: 13,
                color: opt() === p.value ? tone().accent : ink.secondary,
              }]}
            >
              {said(opt())}
            </Text>
          </Segment>
        )}
      </Each>
    </RadioGroup>
  );
}

export function Segment(p: {
  id: string;
  label: string;
  on: boolean;
  choose: () => void;
  group: () => ViewRef | undefined;
  style: StyleProp<ViewStyle>;
  children: JSX.Element;
}) {
  // Only the checked option takes the focus. The TV layout's arrow keys enter the
  // group there, and Left and Right choose inside it.
  const target = focusTarget(() => p.on, undefined, p.group);
  const page = untracked(current);
  return (
    // A Radio does not report its own focus.
    <View onFocusIn={target.onFocus} onFocusOut={target.onBlur}>
      <Radio
        ref={(node) => {
          target.ref(node);
          restoreFocus(page, p.id, node);
        }}
        testID={p.id}
        accessibilityLabel={p.label}
        checked={p.on}
        onChange={p.choose}
        focusVisibleStyle={ring()}
        hoverStyle={{ backgroundColor: p.on ? ink.selected : ink.hover }}
        style={[eases(), { cursor: "pointer" }, p.style]}
      >
        {p.children}
      </Radio>
    </View>
  );
}

/**
 * One labeled choice among a few, such as a preferred language. With `id`,
 * each option's test ID is `<id>-<option>`; without, `filter-<option>`.
 */
export function Choice(p: {
  name: string;
  description: string;
  options: string[];
  value: string;
  choose: (v: string) => void;
  id?: string;
  children?: JSX.Element;
}) {
  return (
    <View style={[divided, { paddingHorizontal: 18, paddingVertical: 16, gap: 12 }]}>
      <Label name={p.name} description={p.description} />
      <Segments
        name={p.name}
        id={p.id ?? "filter"}
        options={p.options}
        value={p.value}
        choose={p.choose}
      />
      {p.children ?? null}
    </View>
  );
}

/** A setting's name beside a control of its own, or a fact beside its value. */
export function Row(
  p: {
    name: string;
    description?: string;
    /** The description for a screen reader, when it has to differ. */
    spoken?: string;
    children?: JSX.Element;
    id?: string;
  },
) {
  return (
    <View
      testID={p.id}
      style={[row, divided, {
        gap: 16,
        paddingHorizontal: 18,
        paddingVertical: 12,
        minHeight: 56,
        flexWrap: "wrap",
      }]}
    >
      <Label name={p.name} description={p.description} spoken={p.spoken} />
      {p.children ?? null}
    </View>
  );
}

/** A plain value at the end of a row. */
export function Value(p: { text: string; tone?: "good" | "fair" | "quiet" }) {
  const color = p.tone === "good"
    ? ink.good
    : p.tone === "fair"
    ? ink.fair
    : p.tone === "quiet"
    ? ink.muted
    : ink.secondary;
  return (
    <View style={[row, { gap: 7, flexShrink: 1 }]}>
      {p.tone && p.tone !== "quiet"
        ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
        : null}
      <Text style={[type.label, { color, fontWeight: 560, textAlign: "right", flexShrink: 1 }]}>
        {p.text}
      </Text>
    </View>
  );
}

// Keys that read as one cap though they have a space in their name.
const multiword = ["Page Up", "Page Down"];
function caps(combo: string) {
  return multiword.includes(combo) ? [combo] : combo.split(" ");
}
/** A shortcut as keycaps: "⌘ K", or alternatives such as "← / J". */
export function Keys(p: { combo: string }) {
  return (
    <View style={[row, { gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }]}>
      <Each of={p.combo.split(" / ")}>
        {(alt, i) => (
          <View style={[row, { gap: 6 }]}>
            {i() ? <Text style={[type.meta, { fontSize: 12 }]}>{t("or")}</Text> : null}
            <View style={[row, { gap: 4 }]}>
              <Each of={caps(alt())}>
                {(key) => (
                  <Text
                    style={[
                      type.mono,
                      {
                        minWidth: 26,
                        textAlign: "center",
                        fontSize: 12,
                        letterSpacing: 0.4,
                        color: ink.text,
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor: ink.raised,
                        borderWidth: 1,
                        borderBottomWidth: 2,
                        borderColor: ink.rule,
                        // Native Shell draws specks where a border of one side meets an eased corner.
                        borderCurve: "circular",
                      },
                    ]}
                  >
                    {key()}
                  </Text>
                )}
              </Each>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

/** A switch whose stored value is represented by a separate setting. */
export function SwitchChoice(p: {
  id: string;
  name: string;
  description: string;
  checked: boolean;
  change: (checked: boolean) => void;
}) {
  const target = focusTarget();
  return (
    <View
      role="switch"
      testID={p.id}
      {...target}
      focusable
      accessibilityLabel={p.name}
      accessibilityState={{ selected: p.checked, checked: p.checked }}
      onPress={() => p.change(!p.checked)}
      hoverStyle={{ backgroundColor: ink.hover }}
      focusVisibleStyle={ring()}
      style={[eases(), row, divided, {
        gap: 16,
        paddingHorizontal: 18,
        paddingVertical: 14,
        minHeight: 64,
        cursor: "pointer",
      }]}
    >
      <Label name={p.name} description={p.description} />
      <Knob on={p.checked} />
    </View>
  );
}

/** A labeled set of colors with arrow-key selection and a visible check. */
export function Swatches<K extends string>(p: {
  name: string;
  options: { id: K; label: string; color: string; check: string }[];
  value: K;
  choose: (value: K) => void;
}) {
  return (
    <View style={[divided, { gap: 10, paddingHorizontal: 18, paddingVertical: 16 }]}>
      <Label name={p.name} />
      <RadioGroup
        accessibilityLabel={p.name}
        axis="horizontal"
        style={[row, { flexWrap: "wrap", alignItems: "flex-start", gap: 6 }]}
      >
        {p.options.map((option) => (
          <Radio
            testID={"accent-" + option.id}
            accessibilityLabel={option.label}
            checked={option.id === p.value}
            onChange={() => p.choose(option.id)}
            focusVisibleStyle={ring()}
            hoverStyle={{ backgroundColor: ink.hover }}
            style={[eases(), center, {
              ...rounding.button,
              minWidth: 54,
              minHeight: 58,
              cursor: "pointer",
              gap: 4,
            }]}
          >
            <View
              style={[
                center,
                {
                  width: 30,
                  height: 30,
                  borderRadius: radius.swatch,
                  backgroundColor: option.color,
                },
              ]}
            >
              {option.id === p.value ? <Icon name="check" size={17} color={option.check} /> : null}
            </View>
            <Text style={[type.meta, { color: option.id === p.value ? ink.text : ink.muted }]}>
              {option.label}
            </Text>
          </Radio>
        ))}
      </RadioGroup>
    </View>
  );
}
