import { Clipboard, effect, keymap, signal, Text, untracked, View, type ViewRef } from "nsh";
import { t } from "../i18n";
import {
  center,
  handheld,
  ink,
  pane,
  phoneBarHeight,
  reduceMotion,
  rounding,
  row,
  type,
} from "../theme";
import { Circle, Tap } from "./Controls";

// A short confirmation near the bottom of the page ("Added to queue"), with
// an optional action such as Undo. One shows at a time: a newer one
// replaces it. It stays 4 seconds, or 10 with an action, so there is time to
// reach it (WCAG 2.2.1), and longer while the pointer or the keyboard focus is
// on it. F6 moves the focus to the action; Settings › Keyboard lists it.

export interface NotifyOptions {
  /** One action beside the text, such as Undo. Choosing it closes the toast. */
  action?: { label: string; run: () => void };
  /** The outcome's color: good, fair or poor. None: neutral. */
  tone?: "good" | "fair" | "poor";
  /** It stays until it is taken back, a minute at most. */
  stays?: boolean;
}
interface Note extends NotifyOptions {
  id: number;
  text: string;
}

const life = 4000;
const actionLife = 10_000;
const note = signal<Note | null>(null);
let actionNode: ViewRef | undefined;
let serial = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let left = life;
let since = 0;
let hovered = false;
let focused = false;

/** Puts text on the clipboard and says so. Tells whether it worked. */
export async function copyText(text: string, done: string, failed?: string) {
  const ok = await Clipboard.writeText(text).then(() => true, () => false);
  if (ok) notify(done, { tone: "good" });
  else if (failed) notify(failed, { tone: "poor" });
  return ok;
}

/** Shows `text` as a toast. The answer takes it back, for when the change failed after all. */
export function notify(text: string, opts: NotifyOptions = {}): () => void {
  actionNode = undefined;
  const id = ++serial;
  note.set({ id, text, ...opts });
  left = opts.stays ? 60_000 : opts.action ? actionLife : life;
  stop();
  settle();
  return () => {
    if (untracked(note)?.id === id) dismiss();
  };
}

/** Closes the toast that shows. */
export function dismiss(): void {
  stop();
  actionNode = undefined;
  hovered = focused = false;
  note.set(null);
}

function stop() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

// Counts down while nothing holds the toast, and keeps the time left while
// something does.
function settle() {
  if (hovered || focused) {
    if (timer === undefined) return;
    left = Math.max(1000, left - (Date.now() - since));
    stop();
  } else if (timer === undefined && note()) {
    since = Date.now();
    timer = setTimeout(dismiss, left);
  }
}

/** Moves the keyboard focus to the latest toast's action, such as Undo. */
function reachToast() {
  actionNode?.focus();
}

/** The toast area: mount once in the shell, above the playbar. */
export function Toasts() {
  // The shortcut acts only while a toast offers an action.
  effect(() => {
    if (note()?.action) return keymap.bind("f6", reachToast);
  });
  return (
    <View
      testID="toasts"
      accessibilityLiveRegion="polite"
      style={{
        position: "absolute",
        bottom: 20 + (handheld() ? phoneBarHeight : 0),
        alignSelf: "center",
        maxWidth: "100%",
        paddingHorizontal: 16,
        zIndex: 10,
      }}
    >
      <Each of={note() ? [note()!] : []} key={(n) => n.id}>
        {(n) => <Toast note={n()} />}
      </Each>
    </View>
  );
}

function Toast(p: { note: Note }) {
  const shown = signal(reduceMotion());
  queueMicrotask(() => shown.set(true));
  const action = p.note.action;
  return (
    <View
      testID="toast"
      role="status"
      onMouseEnter={() => {
        hovered = true;
        settle();
      }}
      onMouseLeave={() => {
        hovered = false;
        settle();
      }}
      onFocusIn={() => {
        focused = true;
        settle();
      }}
      onFocusOut={() => {
        focused = false;
        settle();
      }}
      style={[
        row,
        {
          gap: 10,
          // Words that stay are longer: wide, so that they cover less of the page.
          maxWidth: p.note.stays ? 760 : 560,
          minHeight: 52,
          paddingVertical: 5,
          paddingLeft: 16,
          paddingRight: 4,
          ...rounding.button,
          borderWidth: 1,
          borderColor: p.note.tone ? ink[p.note.tone] : ink.rule,
          ...pane("panel"),
          opacity: shown() ? 1 : 0,
          transform: [{ translateY: shown() ? 0 : 8 }],
          transitionProperty: "opacity, transform",
          transitionDuration: reduceMotion() ? 0 : 160,
        },
      ]}
    >
      {p.note.tone
        ? (
          <View
            style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ink[p.note.tone] }}
          />
        )
        : null}
      <Text style={[type.label, { flexShrink: 1, fontWeight: 520, paddingVertical: 5 }]}>
        {p.note.text}
      </Text>
      {action
        ? (
          <Tap
            label={action.label}
            node={(node) => (actionNode = node)}
            press={() => {
              dismiss();
              action.run();
            }}
            style={[center, { paddingHorizontal: 12, minHeight: 40, ...rounding.button }]}
          >
            <Text style={[type.label, { color: ink.accent }]}>{action.label}</Text>
          </Tap>
        )
        : null}
      <Circle label={t("Dismiss notification")} icon="close" size={16} press={dismiss} />
    </View>
  );
}
