// Shared pieces of the server settings panels: status badges, notices, form
// fields, switches, confirmation, and dense tables that stack in narrow windows.
import {
  type JSX,
  List,
  Scroll,
  type ScrollRef,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
} from "nsh";
import { toneScope } from "../../components/ArtTone";
import { Input, RadioGroup } from "nsh/base";
import {
  center,
  curve,
  eases,
  fieldText,
  handheld,
  ink,
  inset,
  mainWidth,
  radius,
  raised,
  ring,
  rounding,
  row,
  slab,
  sunken,
  type,
} from "../../theme";
import { Button, Tap, Tip } from "../../components/Controls";
import { Modal, modalScope } from "../../components/Modal";
import { MenuButton } from "../../components/Menu";
import { Icon, type SymbolName } from "../../components/Icon";
import { describe as reason } from "../../api/client";
import type { Live } from "../../api/live";
import { clock, type Tone } from "./format";
import type { Cell } from "../../components/Details";
import type { SideLink } from "../../components/Sidebar";
import { capitals, inside, number, said, t, tx } from "../../i18n";
import { current, rememberFocus, restoreFocus } from "../../store";
import { Segment } from "../settings/controls";
import { Retry } from "../../components/Retry";

/** The panel's content is narrower than a dense table needs. */
export const narrow = () => mainWidth() - inset() * 2 < 680;

// Getters read the theme on each use, so badges follow a live accent change.
export const tones: Record<Tone, { color: string; wash: string }> = {
  get good() {
    return { color: ink.good, wash: ink.goodWash };
  },
  get fair() {
    return { color: ink.fair, wash: ink.fairWash };
  },
  get poor() {
    return { color: ink.poor, wash: ink.poorWash };
  },
  get quiet() {
    return { color: ink.muted, wash: ink.ghost };
  },
  get accent() {
    return { color: ink.accent, wash: ink.selected };
  },
};

/** A state named in words, with a colored dot. */
export function Badge(p: { label: string; tone: Tone; id?: string }) {
  return (
    <View
      testID={p.id}
      style={[
        row,
        {
          alignSelf: "flex-start",
          gap: 6,
          paddingHorizontal: 9,
          paddingVertical: 3,
          borderRadius: radius.round,
          backgroundColor: tones[p.tone].wash,
        },
      ]}
    >
      <View
        style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tones[p.tone].color }}
      />
      <Text
        style={[type.meta, {
          fontSize: 12,
          fontWeight: 620,
          color: tones[p.tone].color,
          numberOfLines: 1,
        }]}
      >
        {p.label}
      </Text>
    </View>
  );
}

/** A message near the content it concerns, with an optional action. */
export function Notice(p: { text: string; tone?: Tone; id?: string; action?: JSX.Element }) {
  const tone = () => tones[p.tone ?? "fair"];
  return (
    <View
      testID={p.id}
      role="alert"
      style={[
        row,
        {
          gap: 12,
          paddingHorizontal: 14,
          paddingVertical: 10,
          minHeight: 48,
          ...rounding.button,
          backgroundColor: tone().wash,
          borderLeftWidth: 3,
          borderColor: tone().color,
          flexWrap: "wrap",
          // Native Shell draws specks where a border of one side meets an eased corner.
          borderCurve: "circular",
        },
      ]}
    >
      <Text
        style={[type.label, {
          flex: 1,
          minWidth: 200,
          color: ink.text,
          fontWeight: 520,
          lineHeight: 20,
        }]}
      >
        {p.text}
      </Text>
      {p.action ?? null}
    </View>
  );
}

/** The last update time of polled data, or why it is out of date, with a retry. */
export function Freshness<T>(
  p: { live: Live<T>; id: string; observed?: () => number | undefined },
) {
  const time = () => p.observed?.() ?? p.live.at();
  return (
    <>
      {p.live.error() && p.live.data()
        ? (
          <Notice
            id={p.id + "-stale"}
            tone="fair"
            text={t("{problem} Showing data from {time}.", {
              problem: reason(p.live.error()),
              time: clock(time()),
            })}
            action={
              <Retry
                small
                id={p.id + "-retry"}
                label={t("Retry")}
                icon="restart"
                press={() => void p.live.refresh()}
              />
            }
          />
        )
        : null}
    </>
  );
}

/** A first load: a status line, or the error with a retry. */
export function Pending<T>(p: { live: Live<T>; id: string; what: string }) {
  return (
    <>
      {p.live.data() ? null : p.live.error()
        ? (
          <Notice
            id={p.id + "-error"}
            tone="poor"
            // Translators: {what} names a part of a page, such as "conversion settings", "the log"
            // or "Plex". Word the sentence so that it fits any of them: "Not loaded: {what}."
            text={t("Could not load {what}. {problem}", {
              what: p.what,
              problem: reason(p.live.error()),
            })}
            action={
              <Retry
                small
                id={p.id + "-retry"}
                label={t("Retry")}
                icon="restart"
                press={() => void p.live.refresh()}
              />
            }
          />
        )
        : (
          <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
            {
              // Translators: {what} names a part of a page, such as "the log". It shows in capitals.
              capitals(t("Loading {what}…", { what: p.what }))
            }
          </Text>
        )}
    </>
  );
}

/** A labeled text field. */
export function Field(p: {
  id: string;
  label: string;
  value: string;
  change: (value: string) => void;
  placeholder?: string;
  masked?: boolean;
  hint?: string;
  error?: string;
  submit?: () => void;
  autoComplete?: "username" | "current-password" | "new-password" | "url" | "off";
  disabled?: boolean;
  /** A text of several lines this tall; Return starts a new line. */
  lines?: number;
}) {
  const scope = modalScope();
  const tall = p.lines ? p.lines * 22 + 20 : 0;
  return (
    <View style={{ gap: 7, flexGrow: 1, minWidth: 200 }}>
      <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(p.label)}</Text>
      <View
        style={{
          paddingHorizontal: 12,
          height: tall || 44,
          justifyContent: "center",
          ...rounding.button,
          backgroundColor: ink.page,
          ...sunken(),
          borderWidth: 1,
          borderColor: p.error ? ink.poor : ink.rule,
          opacity: p.disabled ? 0.5 : 1,
        }}
        focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
      >
        <Input
          testID={p.id}
          accessibilityLabel={p.label}
          value={p.value}
          ref={(node) => scope.claim(node, "input")}
          onChange={(e) => {
            scope.changed();
            p.change(e.value);
          }}
          onSubmit={() => p.submit?.()}
          submitBehavior={tall ? "newline" : "submit"}
          multiline={!!tall}
          placeholder={p.placeholder}
          masked={p.masked}
          readonly={p.disabled}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={p.autoComplete}
          style={{
            height: tall ? tall - 4 : 40,
            paddingVertical: tall ? 8 : undefined,
            fontSize: fieldText(15),
            color: ink.text,
            caretColor: ink.accent,
            placeholderColor: ink.muted,
          }}
        />
      </View>
      {p.error
        ? <Text style={[type.meta, { color: ink.poor }]}>{p.error}</Text>
        : p.hint
        ? <Text style={[type.meta, { fontSize: 12 }]}>{p.hint}</Text>
        : null}
    </View>
  );
}

/** A setting that is on or off, with what it does. */
export function Switch(p: {
  id: string;
  name: string;
  description?: string;
  on: boolean;
  change: (on: boolean) => void;
  disabled?: boolean;
}) {
  const scope = modalScope();
  return (
    <View
      role="switch"
      testID={p.id}
      focusable={!p.disabled}
      disabled={p.disabled}
      accessibilityLabel={p.name}
      accessibilityState={{ checked: p.on, disabled: p.disabled }}
      onPress={() => {
        scope.changed();
        p.change(!p.on);
      }}
      hoverStyle={{ backgroundColor: ink.hover }}
      focusVisibleStyle={ring()}
      style={[eases(), row, {
        gap: 14,
        paddingHorizontal: 14,
        paddingVertical: 11,
        minHeight: 48,
        ...rounding.button,
        backgroundColor: ink.raised,
        cursor: "pointer",
      }, p.disabled && { opacity: 0.4, cursor: "default" }]}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[type.title, { fontSize: 14 }]}>{p.name}</Text>
        {p.description
          ? <Text style={[type.meta, { lineHeight: 18 }]}>{p.description}</Text>
          : null}
      </View>
      <View
        style={{
          width: 38,
          height: 22,
          borderRadius: 11,
          borderCurve: curve(),
          padding: 3,
          backgroundColor: p.on ? ink.primary : ink.track,
          ...sunken(),
          alignItems: p.on ? "flex-end" : "flex-start",
        }}
      >
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            borderCurve: curve(),
            backgroundColor: p.on ? ink.onPrimary : ink.secondary,
            boxShadow: ink.thumbShadow,
          }}
        />
      </View>
    </View>
  );
}

/** A row of choices, one selected, as a segmented control that wraps. */
/** A small button that takes a number one step down or up. */
export function Step(
  p: { id: string; label: string; sign: string; disabled: boolean; press: () => void },
) {
  return (
    <Tap
      id={p.id}
      label={p.label}
      disabled={p.disabled}
      press={p.press}
      hover={{ backgroundColor: ink.raised }}
      style={[center, {
        width: 36,
        height: 36,
        ...rounding.button,
        backgroundColor: ink.page,
        opacity: p.disabled ? 0.4 : 1,
      }]}
    >
      <Text style={type.title}>{p.sign}</Text>
    </Tap>
  );
}

/** One choice of a few. Tab stops once per group, and the arrow keys choose inside it. */
export function Choices(
  p: {
    id: string;
    label?: string;
    /** What assistive technology calls the group when it shows no label. */
    name?: string;
    items: { id: string; label: string }[];
    value: string;
    choose: (id: string) => void;
  },
) {
  const scope = modalScope();
  let group: ViewRef | undefined;
  return (
    <View style={{ gap: 7, maxWidth: "100%" }}>
      {p.label ? <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(p.label)}</Text> : null}
      <RadioGroup
        ref={(node) => {
          group = node;
        }}
        axis="horizontal"
        accessibilityLabel={p.label ?? p.name ?? p.id}
        style={[row, {
          alignSelf: "flex-start",
          maxWidth: "100%",
          gap: 3,
          padding: 3,
          flexWrap: "wrap",
          borderRadius: radius.button + 3,
          borderCurve: curve(),
          backgroundColor: ink.surface,
          ...sunken(),
        }]}
      >
        <Each of={p.items} key={(i) => i.id}>
          {(item) => (
            <Segment
              id={p.id + "-" + item().id}
              label={item().label}
              on={item().id === p.value}
              group={() => group}
              choose={() => {
                if (item().id !== p.value) scope.changed();
                p.choose(item().id);
              }}
              style={[row, {
                height: 36,
                paddingHorizontal: 13,
                ...rounding.button,
                backgroundColor: item().id === p.value ? ink.selected : ink.clear,
                ...(item().id === p.value ? raised() : {}),
              }]}
            >
              <Text
                style={[type.label, {
                  fontSize: 13,
                  color: item().id === p.value ? ink.accent : ink.secondary,
                }]}
              >
                {item().label}
              </Text>
            </Segment>
          )}
        </Each>
      </RadioGroup>
    </View>
  );
}

export interface Ask {
  title: string;
  /** What happens, naming the affected item. */
  text: string;
  /** The button that does it: "Revoke session". */
  action: string;
  /** The button that changes nothing. "Keep" when left out. */
  cancel?: string;
  run: () => Promise<unknown>;
}
/**
 * A confirmation for an action that removes access or stops work. `view()`
 * renders the dialog while one is open. The dialog returns focus to the
 * control that opened it.
 */
export function confirmation() {
  const asking = signal<Ask | null>(null);
  const busy = signal(false);
  const error = signal("");
  const close = () => {
    if (!untracked(busy)) asking.set(null);
  };
  async function go() {
    const ask = untracked(asking);
    if (!ask || untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await ask.run();
      asking.set(null);
    } catch (e) {
      error.set(reason(e));
    } finally {
      busy.set(false);
    }
  }
  return {
    ask(a: Ask) {
      error.set("");
      asking.set(a);
    },
    view: () =>
      asking()
        ? (
          <Modal
            label={asking()!.title}
            title={asking()!.title}
            eyebrow={t("Confirm")}
            closeId="confirm-close"
            close={close}
            width={460}
          >
            <View style={{ gap: 16 }}>
              <Text style={[type.body, { color: ink.text }]}>{asking()!.text}</Text>
              {error() ? <Notice id="confirm-error" tone="poor" text={error()} /> : null}
              <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
                <Button
                  id="confirm-cancel"
                  label={asking()!.cancel ?? tx("the button that changes nothing", "Keep")}
                  quiet
                  press={close}
                  disabled={busy()}
                />
                <Button
                  id="confirm-action"
                  label={busy() ? t("Working…") : asking()!.action}
                  primary
                  disabled={busy()}
                  press={() => void go()}
                />
              </View>
            </View>
          </Modal>
        )
        : null,
  };
}

export interface Column<T> {
  label: string;
  /** The share of the row's width (1). */
  flex?: number;
  /** The cell's text; `cell` renders something else. */
  text?: (t: T) => string;
  cell?: (t: T) => JSX.Element;
  /** Right-aligned figures. */
  figure?: boolean;
}
function Cell<T>(p: { column: Column<T>; item: T; first: boolean }) {
  return p.column.cell
    ? (
      p.column.cell(p.item)
    )
    : (
      <Text
        style={[
          p.first
            ? [type.title, { fontSize: 14 }]
            : p.column.figure
            ? [type.time, { fontSize: 13 }]
            : [type.label, { fontSize: 13.5, fontWeight: 480, color: ink.secondary }],
          { numberOfLines: 2, textAlign: p.column.figure && !narrow() ? "right" : "left" },
        ]}
      >
        {p.column.text?.(p.item) ?? ""}
      </Text>
    );
}
function Line<T>(p: {
  id: string;
  item: () => T;
  columns: Column<T>[];
  keyOf: (t: T) => string;
  actions?: (t: T) => JSX.Element;
  actionsWidth?: number;
}) {
  return (
    <>
      {narrow()
        ? (
          <View
            testID={p.id + "-" + p.keyOf(p.item())}
            style={handheld()
              ? {
                marginBottom: 10,
                padding: 15,
                gap: 13,
                ...rounding.card,
                backgroundColor: ink.surface,
                ...slab(),
              }
              : { paddingVertical: 12, gap: 8, borderBottomWidth: 1, borderColor: ink.rule }}
          >
            <Cell column={p.columns[0]} item={p.item()} first />
            <View
              style={[row, {
                flexWrap: "wrap",
                columnGap: 16,
                rowGap: handheld() ? 12 : 6,
                alignItems: handheld() ? "flex-start" : "center",
              }]}
            >
              <Each of={p.columns.slice(1)}>
                {(c) => (
                  <View
                    // A card has two columns, each with its label above the value.
                    style={handheld()
                      ? { width: "46%", flexGrow: 1, gap: 4, alignItems: "flex-start" }
                      : [row, { gap: 7, maxWidth: "100%" }]}
                  >
                    <Text style={[type.mono, { fontSize: 10 }]}>{capitals(c().label)}</Text>
                    <Cell column={c()} item={p.item()} first={false} />
                  </View>
                )}
              </Each>
            </View>
            {p.actions
              ? <View style={[row, { gap: 8, flexWrap: "wrap" }]}>{p.actions(p.item())}</View>
              : null}
          </View>
        )
        : (
          <View
            testID={p.id + "-" + p.keyOf(p.item())}
            style={[row, {
              gap: 14,
              minHeight: 52,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderColor: ink.rule,
            }]}
          >
            <Each of={p.columns}>
              {(c, i) => (
                <View
                  style={{
                    flex: c().flex ?? 1,
                    minWidth: 0,
                    alignItems: c().figure ? "flex-end" : "flex-start",
                  }}
                >
                  <Cell column={c()} item={p.item()} first={i() === 0} />
                </View>
              )}
            </Each>
            {p.actions
              ? (
                <View
                  style={[row, {
                    gap: 8,
                    width: p.actionsWidth ?? 120,
                    justifyContent: "flex-end",
                  }]}
                >
                  {p.actions(p.item())}
                </View>
              )
              : null}
          </View>
        )}
    </>
  );
}
/**
 * A dense table: a heading row of mono labels and one line per item. In a
 * narrow window each item stacks its cells under its first one, and on a phone it is a card. `long`
 * tables render only the rows near the viewport.
 */
export function Table<T>(p: {
  id: string;
  rows: readonly T[];
  keyOf: (t: T) => string;
  columns: Column<T>[];
  actions?: (t: T) => JSX.Element;
  actionsWidth?: number;
  long?: boolean;
  empty: string;
  emptyAction?: JSX.Element;
}) {
  const line = (item: () => T) => (
    <Line
      id={p.id}
      item={item}
      columns={p.columns}
      keyOf={p.keyOf}
      actions={p.actions}
      actionsWidth={p.actionsWidth}
    />
  );
  return (
    <View testID={p.id} accessibilityLabel={p.id} style={{ minWidth: 0 }}>
      {narrow() || !p.rows.length ? null : (
        <View
          style={[row, {
            gap: 14,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderColor: ink.rule,
          }]}
        >
          <Each of={p.columns}>
            {(c) => (
              <Text
                role="columnheader"
                style={[type.mono, {
                  flex: c().flex ?? 1,
                  minWidth: 0,
                  fontSize: 10,
                  textAlign: c().figure ? "right" : "left",
                }]}
              >
                {capitals(c().label)}
              </Text>
            )}
          </Each>
          {p.actions ? <View style={{ width: p.actionsWidth ?? 120 }} /> : null}
        </View>
      )}
      {!p.rows.length
        ? (
          <View style={{ gap: 10, paddingVertical: 14, alignItems: "flex-start" }}>
            <Text style={type.meta}>{p.empty}</Text>
            {p.emptyAction ?? null}
          </View>
        )
        : p.long
        ? (
          <List
            each={p.rows}
            viewport="parent"
            keyExtractor={(t) => p.keyOf(t)}
            estimatedItemSize={handheld() ? 170 : narrow() ? 96 : 53}
          >
            {(item) => line(item)}
          </List>
        )
        : (
          <Each of={p.rows} key={p.keyOf}>
            {(item) => line(item)}
          </Each>
        )}
    </View>
  );
}

/** "Show more" under a paged list, or the end of the list. */
export function More(
  p: { id: string; more: boolean; busy: boolean; press: () => void; label?: string },
) {
  return (
    <View style={[row, { paddingTop: 12, gap: 10 }]}>
      {p.more
        ? (
          <Button
            small
            id={p.id}
            label={p.busy ? t("Loading…") : (p.label ?? t("Show more"))}
            disabled={p.busy}
            press={p.press}
          />
        )
        : <Text style={[type.mono, { fontSize: 10 }]}>{capitals(t("End of list"))}</Text>}
    </View>
  );
}

/** The box of something that can be chosen. The row around it takes the press. */
export function TickBox(p: { on: boolean }) {
  return (
    <View
      style={[center, {
        width: 18,
        height: 18,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: p.on ? ink.accent : ink.muted,
      }]}
    >
      {p.on ? <Icon name="check" size={14} color={ink.accent} /> : null}
    </View>
  );
}

/** A panel's column: the page inset and a readable width. */
export function Panel(p: { children: JSX.Element; gap?: number; wide?: boolean }) {
  return (
    <View style={{ paddingHorizontal: inset() }}>
      <View style={{ gap: p.gap ?? 30, maxWidth: p.wide ? 1280 : 860, width: "100%" }}>
        {p.children}
      </View>
    </View>
  );
}

/** A mono heading with a rule, for a section inside a panel. */
/** What a page of settings is about, in a few plain sentences at its top. */
export function Explain(p: { id: string; text: string[] }) {
  return (
    <View
      testID={p.id}
      style={[row, {
        gap: 13,
        alignItems: "flex-start",
        padding: 16,
        ...rounding.button,
        backgroundColor: ink.surface,
        ...slab(),
      }]}
    >
      <Icon name="info" size={18} color={ink.accent} />
      <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
        <Each of={p.text} key={(line) => line}>
          {(line) => (
            <Text style={[type.meta, { fontSize: 14, lineHeight: 21, color: ink.secondary }]}>
              {line()}
            </Text>
          )}
        </Each>
      </View>
    </View>
  );
}

export function Part(
  p: { title: string; note?: string; extra?: JSX.Element; children: JSX.Element; id?: string },
) {
  return (
    <View testID={p.id} style={{ gap: 12 }}>
      <View style={[row, { gap: 10, minHeight: 40, flexWrap: "wrap" }]}>
        <Text
          role="header"
          style={[type.label, {
            fontSize: 16,
            flexShrink: 1,
            color: ink.secondary,
          }]}
        >
          {p.title}
        </Text>
        {p.note
          ? (
            <Text style={[type.mono, { color: ink.accent, letterSpacing: 0.4, fontSize: 12 }]}>
              {p.note}
            </Text>
          )
          : null}
        <View style={{ flex: 1 }} />
        {/* Several buttons wrap in a narrow window. */}
        <View style={{ flexShrink: 1, maxWidth: "100%" }}>{p.extra ?? null}</View>
      </View>
      <View style={{ height: 1, backgroundColor: ink.rule, marginTop: -6 }} />
      {p.children}
    </View>
  );
}

/** A part that rarely matters. Its content loads when somebody opens it. */
export function Fold(p: {
  id: string;
  title: string;
  about: string;
  open?: boolean;
  children: JSX.Element;
}) {
  const open = signal(!!p.open);
  return (
    <View testID={p.id} style={{ gap: 14 }}>
      <Tap
        id={p.id + "-fold"}
        label={open() ? t("Hide {part}", { part: p.title }) : t("Show {part}", { part: p.title })}
        press={() => open.update((on) => !on)}
        style={[row, { gap: 12, minHeight: 48, padding: 8, ...rounding.button }]}
      >
        <View style={{ transform: [{ rotate: open() ? "90deg" : "0deg" }] }}>
          <Icon name="right" size={14} color={ink.muted} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={type.label}>
            {open() ? t("Hide {part}", { part: inside(p.title) }) : p.title}
          </Text>
          {open() ? null : <Text style={[type.meta, { fontSize: 12 }]}>{p.about}</Text>}
        </View>
      </Tap>
      {open() ? p.children : null}
    </View>
  );
}

/** Measured progress, or a moving stripe while the total is unknown. */
export function Meter(p: { fraction?: number; label: string }) {
  const known = () => p.fraction !== undefined && Number.isFinite(p.fraction);
  return (
    <View
      role="progressbar"
      accessibilityLabel={p.label}
      accessibilityState={{ busy: !known() }}
      accessibilityValue={known()
        ? { min: 0, max: 100, now: Math.round((p.fraction ?? 0) * 100) }
        : undefined}
      style={{ height: 6, borderRadius: 3, backgroundColor: ink.track, overflow: "hidden" }}
    >
      {known()
        ? (
          <View
            style={{
              width: `${Math.min(1, Math.max(0, p.fraction ?? 0)) * 100}%` as const,
              height: 6,
              backgroundColor: ink.primary,
              borderRadius: 3,
            }}
          />
        )
        : (
          <View
            style={{
              width: "28%",
              height: 6,
              backgroundColor: ink.primary,
              opacity: 0.55,
              borderRadius: 3,
            }}
          />
        )}
    </View>
  );
}

/** A small figure card for the dashboard grid. */
export function Card(
  p: {
    title: string;
    icon?: SymbolName;
    children: JSX.Element;
    id?: string;
    tone?: Tone;
    basis?: number;
    calm?: boolean;
    tip?: string;
  },
) {
  return (
    <View
      testID={p.id}
      tooltip={p.tip ? <Tip label={p.tip} /> : undefined}
      style={{
        flexGrow: 1,
        flexBasis: p.basis ?? 260,
        minWidth: 0,
        padding: 16,
        gap: p.calm ? 4 : 12,
        ...rounding.card,
        backgroundColor: ink.surface,
        ...slab(),
        borderWidth: 1,
        borderColor: p.tone && p.tone !== "quiet" ? tones[p.tone].wash : ink.rule,
      }}
    >
      <View style={[row, { gap: 8 }]}>
        {p.icon ? <Icon name={p.icon} size={15} color={ink.muted} /> : null}
        <Text
          role="header"
          style={p.calm
            ? [type.meta, { fontSize: 14, color: ink.secondary, flexShrink: 1 }]
            : [type.mono, { fontSize: 10.5, color: ink.secondary }]}
        >
          {p.calm ? p.title : capitals(p.title)}
        </Text>
      </View>
      {p.children}
    </View>
  );
}
/** A big figure with a note, in a card. */
export function Figure(p: { value: string; note?: string; color?: string }) {
  return (
    <View style={[row, { gap: 8, alignItems: "flex-end", flexWrap: "wrap" }]}>
      <Text style={[type.figure, { fontSize: 24, color: p.color ?? ink.text }]}>{p.value}</Text>
      {p.note
        ? <Text style={[type.meta, { fontSize: 12, paddingBottom: 3 }]}>{p.note}</Text>
        : null}
    </View>
  );
}
/** Label and figure lines in a card. */
export function Pairs(p: { rows: [string, string, Tone?][] }) {
  return (
    <View style={{ gap: 6 }}>
      <Each of={p.rows} key={(r) => r[0]}>
        {(r) => (
          <View style={[row, { gap: 10 }]} accessible accessibilityLabel={r()[0] + ": " + r()[1]}>
            <Text style={[type.meta, { flex: 1, fontSize: 12.5, numberOfLines: 1 }]}>{r()[0]}</Text>
            <Text
              style={[type.time, {
                fontSize: 12.5,
                color: r()[2] ? tones[r()[2]!].color : ink.text,
              }]}
            >
              {r()[1]}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** The empty state of a panel that needs a server or an administrator. */
export function Blocked(p: { title: string; text: string; action?: JSX.Element }) {
  return (
    <View style={[center, { gap: 12, paddingVertical: 50, paddingHorizontal: inset() }]}>
      <Text style={[type.section, { textAlign: "center" }]}>{p.title}</Text>
      <Text style={[type.body, { textAlign: "center", maxWidth: 520 }]}>{p.text}</Text>
      {p.action ?? null}
    </View>
  );
}

/** A compact menu that picks one value, such as a filter. */
export function Pick(
  p: {
    id: string;
    label: string;
    value: string;
    items: { id: string; label: string }[];
    choose: (id: string) => void;
    /** It takes the room of its row, and leaves out its name. */
    fill?: boolean;
  },
) {
  const page = untracked(current);
  const chosen = () => p.items.find((i) => i.id === p.value)?.label ?? (p.value || p.label);
  const tone = toneScope();
  return (
    <MenuButton
      testID={p.id}
      ref={(node) => restoreFocus(page, p.id, node)}
      accessibilityLabel={p.label + ": " + chosen()}
      items={p.items.map((i) => ({ id: i.id, label: i.label, checked: i.id === p.value }))}
      onSelect={(e) => {
        rememberFocus(p.id);
        p.choose(e.id);
      }}
      boxStyle={p.fill ? { flex: 1, minWidth: 0 } : undefined}
      style={[row, {
        gap: 8,
        height: 36,
        paddingHorizontal: 12,
        ...rounding.button,
        backgroundColor: ink.glass,
        ...raised("raised", tone()),
      }]}
      lit
    >
      {p.fill ? null : <Text style={[type.mono, { fontSize: 10 }]}>{capitals(p.label)}</Text>}
      <Text style={[type.label, { fontSize: 13, numberOfLines: 1 }, p.fill ? { flex: 1 } : null]}>
        {chosen()}
      </Text>
      <Icon name="sort" size={13} color={ink.muted} />
    </MenuButton>
  );
}

/** The result of the last action on a panel, until the next one. */
export function outcome() {
  const state = signal<{ text: string; tone: Tone } | null>(null);
  return {
    say: (text: string, tone: Tone = "good") => state.set({ text, tone }),
    clear: () => state.set(null),
    view: (
      id: string,
    ) => (state()
      ? (
        <Notice
          id={id}
          tone={state()!.tone}
          text={state()!.text}
          action={
            <Button
              small
              quiet
              label={t("Dismiss")}
              press={() => state.set(null)}
            />
          }
        />
      )
      : null),
  };
}

/** Tabs are routes, so Back returns to the same section and scroll offset. */
export function Tabs(p: { pages: SideLink[]; active: string; open: (key: string) => void }) {
  const key = (x: SideLink) => x.key ?? x.name;
  let scroll: ScrollRef | undefined;
  let width = 0;
  let end = 0;
  function reveal() {
    if (width && end > width) scroll?.scrollTo({ x: end - width + 12, animated: false });
  }
  return (
    <Scroll
      horizontal
      scrollbar={false}
      ref={(ref) => scroll = ref}
      onLayout={(e) => {
        width = e.bounds.size.width;
        reveal();
      }}
      contentStyle={{ flexDirection: "row", alignItems: "center", gap: 3 }}
      style={{ flexShrink: 0, marginTop: 8, borderBottomWidth: 1, borderColor: ink.rule }}
    >
      <Each of={p.pages} key={key}>
        {(x) => {
          const selected = () => key(x()) === p.active;
          return (
            <View
              onLayout={(e) => {
                if (selected()) {
                  end = e.bounds.origin.x + e.bounds.size.width;
                  reveal();
                }
              }}
              style={{
                borderBottomWidth: 3,
                borderColor: selected() ? ink.accent : ink.clear,
                paddingBottom: 2,
              }}
            >
              <Tap
                id={x().id ?? "area-" + key(x())}
                label={said(x().name)}
                selected={selected()}
                press={() => !selected() && p.open(key(x()))}
                style={[row, {
                  minHeight: 46,
                  gap: 6,
                  ...rounding.button,
                  flexShrink: 0,
                  paddingHorizontal: narrow() ? 6 : 12,
                }]}
              >
                <Text
                  style={[type.label, {
                    fontSize: 15,
                    flexShrink: 1,
                    color: selected() ? ink.text : ink.muted,
                  }]}
                >
                  {said(x().name)}
                </Text>
                {x().count
                  ? (
                    <View
                      style={{
                        backgroundColor: ink.fairWash,
                        borderRadius: radius.round,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                      }}
                    >
                      <Text style={[type.time, { fontSize: 12, color: ink.fair }]}>
                        {number(x().count!)}
                      </Text>
                    </View>
                  )
                  : null}
              </Tap>
            </View>
          );
        }}
      </Each>
    </Scroll>
  );
}

export function SettingsTiles(p: { cells: Cell[]; inside?: boolean }) {
  const tone = (color?: string) =>
    (Object.keys(tones) as Tone[]).find((key) => tones[key].color === color);
  return (
    <View style={{ paddingHorizontal: p.inside ? 0 : inset() }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, maxWidth: 1280 }}>
        <Each of={p.cells} key={(c) => c.label}>
          {(c) => (
            <Tile title={c().label} value={c().value} note={c().note} tone={tone(c().color)} />
          )}
        </Each>
      </View>
    </View>
  );
}

export function Tile(
  p: {
    title: string;
    value: string;
    note?: string;
    tone?: Tone;
    id?: string;
    press?: () => void;
    tip?: string;
  },
) {
  const basis = () => narrow() ? 120 : 155;
  const content = () => (
    <>
      <Text
        style={[type.figure, {
          fontSize: p.value.length > 10 ? (narrow() ? 18 : 22) : narrow() ? 23 : 30,
          color: p.tone ? tones[p.tone].color : ink.text,
        }]}
      >
        {p.value}
      </Text>
      {p.note ? <Text style={type.meta}>{p.note}</Text> : null}
    </>
  );
  if (p.press) {
    return (
      <Tap
        id={p.id}
        label={p.title + ", " + p.value}
        press={p.press}
        style={{
          flexGrow: 1,
          flexBasis: basis(),
          minWidth: 0,
          gap: 4,
          padding: 16,
          ...rounding.card,
          backgroundColor: ink.surface,
          ...slab(),
          borderWidth: 1,
          borderColor: ink.rule,
        }}
      >
        <View style={[row, { gap: 6 }]}>
          <Text style={[type.meta, { flex: 1, fontSize: 14, color: ink.secondary }]}>
            {p.title}
          </Text>
          <Icon name="right" size={14} color={ink.muted} />
        </View>
        {content()}
      </Tap>
    );
  }
  return <Card calm id={p.id} title={p.title} basis={basis()} tip={p.tip}>{content()}</Card>;
}
