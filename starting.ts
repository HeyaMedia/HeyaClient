// What somebody started and waits for: a film, a song, a station. The button that they pressed
// shows it, wherever that button is, and nothing else changes until sound or picture comes.
import { batch, computed, signal, untracked } from "nsh";
import { t } from "./i18n";

/** A server that reads from a busy disk can take a minute to deliver the first bytes. */
export const START_WITHIN = 90_000;

interface Waiting {
  id: number;
  /** The button, by its ID where it has one. Undefined for a menu or a key. */
  owner: unknown;
  title: string;
  /** Nothing played before, so there is nothing to show in the bar yet. */
  fromSilence: boolean;
  /** The player has it, and only its first sound is missing. */
  begun: boolean;
  controller: AbortController;
  /** Starts the same thing again. */
  again?: () => void;
  /** It belongs to its page: who leaves the page does not want it anymore. */
  onPage: boolean;
  /** Takes back what the player began. */
  undo?: () => void;
  timer: ReturnType<typeof setTimeout>;
}
export interface Start {
  /** Ends when it was canceled, or when something else was started. */
  signal: AbortSignal;
  /** Whether it is still what somebody waits for. */
  wanted: () => boolean;
  /** Whether somebody took it back, and started nothing else. */
  canceled: () => boolean;
  /** Runs what goes on with this start, such as playing the songs that it loaded. */
  goOn: (run: () => void) => void;
  /** The player has it. `undo` stops it again. */
  begun: (undo: () => void) => void;
  /** It is there, or it is over for another reason. */
  end: () => void;
  /** It did not work. Says so with a way to try again. */
  fail: (reason: string, retry?: boolean) => void;
}

const waiting = signal<Waiting | undefined>(undefined);
let serial = 0;
let owner: unknown;
let carried: { start: Start; taken: boolean } | undefined;

/** Why something did not play, or another problem that stays until it is closed. */
export const playbackError = signal("");
/** Plays again after a failure that can pass. */
export const playbackRetry = signal<(() => void) | null>(null);

/** Runs the press of a button, which owns what starts in it. */
export function pressing(button: unknown, run: () => void) {
  const before = owner;
  owner = button;
  try {
    run();
  } finally {
    owner = before;
  }
}

const clearFailure = () =>
  batch(() => {
    playbackError.set("");
    playbackRetry.set(null);
  });

/** Begins to wait for `title`. Whatever was waited for before is dropped. */
export function beginStart(
  title = "",
  { fromSilence = false, onPage = false, again }: Partial<
    Pick<Waiting, "fromSilence" | "onPage" | "again">
  > = {},
): Start {
  if (carried) {
    carried.taken = true;
    waiting.update((now) => now && { ...now, title: title || now.title, fromSilence });
    return carried.start;
  }
  drop();
  const id = ++serial;
  const controller = new AbortController();
  const button = owner;
  const mine = () => untracked(waiting)?.id === id;
  let canceled = false;
  controller.signal.addEventListener("abort", () => canceled = controller.signal.reason === taken);
  const start: Start = {
    signal: controller.signal,
    wanted: mine,
    canceled: () => canceled && serial === id,
    goOn: (run) => {
      const before = carried;
      const now = carried = { start, taken: false };
      try {
        run();
      } finally {
        carried = before;
        if (!now.taken) start.end();
      }
    },
    begun: (undo) => waiting.update((now) => now?.id === id ? { ...now, begun: true, undo } : now),
    end: () => {
      if (mine()) finish();
    },
    fail: (reason, retry = true) => {
      const now = untracked(waiting);
      if (now?.id !== id) return;
      finish();
      failed(now, reason, retry);
    },
  };
  batch(() => {
    clearFailure();
    waiting.set({
      id,
      owner: button,
      title,
      fromSilence,
      begun: false,
      controller,
      again,
      onPage,
      timer: setTimeout(() => {
        const now = untracked(waiting);
        if (now?.id !== id) return;
        finish();
        controller.abort();
        now.undo?.();
        failed(now, t("The server took too long to answer."));
      }, START_WITHIN),
    });
  });
  return start;
}

function failed(
  { title, owner: button, again }: Waiting,
  reason: string,
  retry = true,
) {
  batch(() => {
    playbackError.set(
      [title && t("Could not play {title}.", { title }), reason].filter(Boolean).join(" "),
    );
    // The same button waits again.
    playbackRetry.set(retry && again ? () => pressing(button, again) : null);
  });
}
function finish() {
  clearTimeout(untracked(waiting)?.timer);
  waiting.set(undefined);
}
const taken = Symbol();
/** Something else takes over, which stops the player itself. */
function drop() {
  const now = untracked(waiting);
  if (!now) return;
  finish();
  now.controller.abort();
}
/** Stops waiting. What was asked of the server is taken back. */
export function cancelStart() {
  const now = untracked(waiting);
  if (!now) return;
  finish();
  now.controller.abort(taken);
  now.undo?.();
}
/** Somebody went to another page. */
export function leaveStart() {
  if (untracked(waiting)?.onPage) cancelStart();
}
/** Forgets everything, as when the player stops or the account changes. */
export const dropStart = drop;

/** Somebody waits for a start that the player does not have yet. */
export const startPending = () => {
  const now = untracked(waiting);
  return !!now && !now.begun;
};
/** The first sound is there. Sound of what played before does not count. */
export function soundStarted() {
  if (untracked(waiting)?.begun) finish();
}
/** The player could not play what was started. False when nobody waits for it. */
export function startFailed(reason: string, title?: string) {
  const now = untracked(waiting);
  if (!now?.begun) return false;
  finish();
  failed(title ? { ...now, title } : now, reason);
  return true;
}

/** The name of a control that waits for what it started. */
export const startingLabel = () => {
  const title = waiting()?.title;
  return title
    ? t("Starting {title}. Press again to cancel.", { title })
    : t("Starting. Press again to cancel.");
};
/** The title that somebody waits for. */
export const starting = computed(() => {
  const now = waiting();
  return now && { id: now.id, title: now.title };
});
/** Whether the button with this ID, or this button itself, started it. */
export const startsAt = (button: unknown) => {
  const now = waiting();
  return !!now && now.owner !== undefined && now.owner === button;
};
/** Something starts where nothing played, so the bar has nothing to show yet. */
export const startsFromSilence = computed(() => !!waiting()?.fromSilence);

const shown = signal(0);
/** A button shows the start. Call the answer when it goes away. */
export function showsStart() {
  // A ring that is drawn does not follow the number of rings.
  shown.set(untracked(shown) + 1);
  return () => shown.set(untracked(shown) - 1);
}
/** No button on the page shows it, such as after a choice in a menu. */
export const startUnseen = computed(() => !!waiting() && shown() === 0);
