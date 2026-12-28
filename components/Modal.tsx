import { context, type JSX, signal, Text, untracked, View, type ViewRef } from "nsh";
import { Dialog } from "nsh/base";
import { capitals, inside, t } from "../i18n";
import { center, handheld, ink, pane, reduceMotion, rounding, row, type, width } from "../theme";
import { Circle, Tap } from "./Controls";
import { onEscape } from "./Escape";
import { PhoneSheet } from "./PhoneSheet";

/** What the controls inside a modal tell it (`modalScope()` while they render). */
export interface ModalScope {
  /** An input's value changed: in a `form` modal, Escape asks before it discards the change. */
  changed: () => void;
  /** An input or the primary action: the modal focuses the first input as it opens, else the primary action. */
  claim: (node: ViewRef, kind: "input" | "primary") => void;
}
export const modalScope = context<ModalScope>({ changed: () => {}, claim: () => {} });

// A short task over the page: an eyebrow and title, a close button, and
// the content. Escape closes the topmost modal only, and closing returns
// focus to the control that opened it.
export function Modal(p: {
  label: string;
  title: string;
  eyebrow?: string;
  closeId: string;
  close: () => void;
  width?: number;
  tall?: boolean;
  actions?: JSX.Element;
  /** The modal holds inputs: a click on the backdrop does not close it and lose them. */
  form?: boolean;
  /** Whether closing would lose something. Otherwise any typing counts. */
  unsaved?: () => boolean;
  /** The part of the window's height it takes, such as "90%"; the content fills it. */
  height?: `${number}%`;
  children: JSX.Element;
}) {
  const asking = signal(false);
  const fills = () => !!(p.tall || p.height);
  let changed = false;
  let input: ViewRef | undefined;
  let primary: ViewRef | undefined;
  let keep: ViewRef | undefined;
  const scope: ModalScope = {
    changed: () => {
      changed = true;
    },
    claim: (node, kind) => {
      if (kind === "input") input ??= node;
      else primary ??= node;
    },
  };
  const resume = () => {
    asking.set(false);
    input?.focus();
  };
  const ask = () => {
    asking.set(true);
    queueMicrotask(() => keep?.focus());
  };
  onEscape(() => {
    if (asking()) resume();
    else if (p.form && (p.unsaved ? p.unsaved() : changed)) ask();
    else p.close();
  });
  const asks = () => (
    <View
      testID="discard-changes"
      accessibilityLiveRegion="polite"
      style={[row, {
        gap: 10,
        paddingLeft: 20,
        paddingRight: 10,
        paddingVertical: 10,
        backgroundColor: ink.fairWash,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }]}
    >
      <Text style={[type.label, { flex: 1 }]}>{t("Discard changes?")}</Text>
      <Choice
        id="discard-keep"
        label={t("Keep editing")}
        press={resume}
        node={(n) => (keep = n)}
      />
      <Choice id="discard-confirm" label={t("Discard")} press={p.close} />
    </View>
  );
  if (untracked(handheld)) {
    return (
      <PhoneSheet
        label={p.label}
        title={p.title}
        eyebrow={p.eyebrow}
        closeId={p.closeId}
        close={() => p.unsaved?.() ? ask() : p.close()}
        actions={p.actions}
        tall={fills()}
        firm={p.form}
        notice={asking() ? asks() : null}
        scroll={!fills()}
      >
        <View style={fills() ? { flex: 1, minHeight: 0 } : { padding: 20, paddingTop: 6 }}>
          <modalScope.Provider value={scope}>{p.children}</modalScope.Provider>
        </View>
      </PhoneSheet>
    );
  }
  return (
    <Dialog
      open
      accessibilityLabel={p.label}
      animation={reduceMotion() ? "none" : "slide"}
      closeOnEscape={false}
      closeOnBackdropPress={!p.form}
      onOpen={() => (input ?? primary)?.focus()}
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropStyle={{ backgroundColor: ink.darkGlass }}
      backdropTestID={p.closeId + "-backdrop"}
      style={{
        alignSelf: "center",
        marginVertical: "auto",
        width: Math.min(p.width ?? 520, width() - 32),
        height: p.height ?? (p.tall ? "78%" : undefined),
        ...pane("dialog"),
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        overflow: "hidden",
      }}
    >
      <View
        style={[row, {
          gap: 10,
          paddingLeft: 20,
          paddingRight: 10,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <View style={{ flex: 1, gap: 4 }}>
          {p.eyebrow
            ? <Text style={[type.mono, { color: ink.accent }]}>{capitals(p.eyebrow)}</Text>
            : null}
          <Text style={[type.section, { fontSize: 20 }]}>{p.title}</Text>
        </View>
        {p.actions ?? null}
        <Circle
          id={p.closeId}
          label={t("Close {title}", { title: inside(p.title) })}
          icon="close"
          press={() => p.unsaved?.() ? ask() : p.close()}
        />
      </View>
      {asking() ? asks() : null}
      <View style={{ padding: fills() ? 0 : 20, flex: fills() ? 1 : undefined, minHeight: 0 }}>
        <modalScope.Provider value={scope}>{p.children}</modalScope.Provider>
      </View>
    </Dialog>
  );
}

function Choice(
  p: { id: string; label: string; press: () => void; node?: (node: ViewRef) => void },
) {
  return (
    <Tap
      depth="raised"
      id={p.id}
      label={p.label}
      press={p.press}
      node={p.node}
      style={[row, center, {
        paddingHorizontal: 14,
        minHeight: 39,
        ...rounding.button,
        backgroundColor: ink.glass,
      }]}
    >
      <Text style={[type.label, { fontSize: 13 }]}>{p.label}</Text>
    </Tap>
  );
}
