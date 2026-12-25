// Plays what the party plays, in time. It decides; a deck makes the sound or the picture.
// Asked once a second and at every change of the party.
import type { Room, RoomState } from "./state";
import { afterNext, correct, type Sound, stateNow, targetPlace, wanted } from "./sync";

/** One loaded title. `id` is what the deck calls it. */
export interface Loaded {
  id: string;
}
export interface DeckState {
  /** The title that sounds, which can be the next one already. */
  id: string;
  /** What is heard or seen now, in milliseconds. */
  place: number;
  stalled: boolean;
}
export interface Deck<T extends Loaded> {
  /** Gets the entry ready to play. Undefined when it cannot play here. */
  load: (entry: Wanted, ahead: boolean) => Promise<T | undefined>;
  /** Puts it on, silent, at this place. */
  put: (title: T, place: number) => void;
  /** It follows without a gap when the one before ends. */
  follow?: (title: T | undefined) => void;
  /** Heard from this place on, at this time of the server. It is silent until then. */
  startAt: (place: number, time: number) => void;
  pause: () => void;
  seek: (place: number) => void;
  speed: (speed: number) => void;
  state: () => DeckState | undefined;
  /** Gives a title back that will not play any more. */
  drop: (title: T) => void;
  clear: () => void;
}
export type Wanted = Pick<RoomState, "item" | "file_id"> & { entry: string };
export interface Report {
  entry: string;
  ready: boolean;
  stalled: boolean;
  place_ms: number;
  at: number;
}
export interface Stage<T extends Loaded> {
  sound: Sound;
  now: () => number;
  room: () => Room | undefined;
  /** This person paused for themselves. */
  apart: () => boolean;
  deck: Deck<T>;
  /** The title on the deck changed. */
  shows: (title: T | undefined, state: RoomState) => void;
  place: (ms: number) => void;
  report: (report: Report) => void;
}

/** How far ahead a player is set that joins while it plays, so that it can load the place. */
const lead: Record<Sound, number> = { music: 600, video: 2500 };
/**
 * How long a start may take to settle. The film player makes up the rest of a start by
 * itself, for up to 12 seconds, and a speed from here would end that.
 */
const settles: Record<Sound, number> = { music: 400, video: 13_000 };
/** How long the deck may take to go to the next title by itself. */
const grace = 1500;
const reportEvery = 10_000;
/** A title that did not load is tried again after this. */
const again = 5000;

export class Conductor<T extends Loaded> {
  private entry: string | null = null;
  private title: T | undefined;
  private next: { entry: string; title?: T } | undefined;
  private mode: "idle" | "held" | "starting" | "running" = "idle";
  private begins = "";
  private beginsAt = 0;
  private correcting = false;
  private jumped = -Infinity;
  private failed: string | null = null;
  private failedAt = -Infinity;
  /** When the server goes to the next entry by itself. */
  private ends: number | null = null;
  private turn = 0;
  private told = "";
  private toldAt = -Infinity;
  private over = false;

  constructor(private stage: Stage<T>) {}

  step() {
    if (this.over) return;
    const { now: clock, deck, apart } = this.stage;
    const room = this.stage.room();
    if (!room) return;
    const now = clock();
    const state = this.stateOf(room, now);
    const want = wanted(state, now);
    if (want.do === "none") return this.empty(state);
    if (this.entry !== state.entry && !this.change(state, now)) return;
    this.ends = state.next?.at ?? null;
    this.lookAhead(state);
    const heard = deck.state();
    if (!this.title) return this.tell(state, now, false, false, 0);
    const own = heard?.id === this.title.id ? heard : undefined;
    if (own) this.stage.place(Math.max(0, own.place));
    this.tell(state, now, true, !!own?.stalled && this.mode === "running", own?.place ?? 0);
    if (apart()) {
      if (this.mode !== "held") this.hold();
      return;
    }
    if (want.do === "hold") {
      if (this.mode === "held" && own && Math.abs(own.place - want.place) < 20) return;
      this.hold();
      deck.seek(want.place);
      this.stage.place(want.place);
      return;
    }
    if (want.do === "start" && this.mode !== "running") {
      const begins = [state.entry, state.at, state.place_ms].join("/");
      if (this.mode === "starting" && this.begins === begins) return;
      return this.begin(state.place_ms, state.at, begins);
    }
    if (this.mode === "starting") {
      // It is just setting in, and its place says nothing yet.
      if (now < this.beginsAt + 400) return;
      this.mode = "running";
    }
    if (this.mode !== "running") return this.join(state, now);
    // It loads. Where it is counts again when it sounds.
    if (!own || own.stalled) return;
    const step = correct(this.stage.sound, own.place - targetPlace(state, now), {
      correcting: this.correcting,
      sinceJump: now - this.jumped,
    });
    if (step.do === "jump") return this.join(state, now);
    if (step.do === "speed") {
      if (now < this.beginsAt + settles[this.stage.sound]) return;
      this.correcting = true;
      deck.speed(step.speed);
    } else if (this.correcting) {
      this.correcting = false;
      deck.speed(1);
    }
  }

  /** The deck went to the next title by itself. */
  went(id: string) {
    if (this.over || this.next?.title?.id !== id) return;
    const { entry, title } = this.next;
    const old = this.title;
    this.next = undefined;
    this.entry = entry;
    this.title = title;
    this.mode = "running";
    if (old) this.stage.deck.drop(old);
    const room = this.stage.room();
    if (room) this.stage.shows(title, this.stateOf(room, this.stage.now()));
    this.step();
  }

  /** Lets go of everything, when this person leaves or the party ends. */
  end() {
    this.over = true;
    this.turn++;
    this.unload();
  }

  /** The state that holds. The deck can be at the next title a moment before the server. */
  private stateOf(room: Room, now: number) {
    const state = stateNow(room, now);
    const next = state.next;
    if (next && next.at !== null && next.entry === this.entry && next.at - now < grace) {
      return afterNext(state, next.at) ?? state;
    }
    return state;
  }

  /** Another entry is up. False while its title is not here. */
  private change(state: RoomState, now: number) {
    if (this.failed === state.entry && now - this.failedAt < again) return false;
    const ready = this.next?.entry === state.entry ? this.next : undefined;
    const sounds = this.mode === "running" && !!this.stage.deck.follow;
    // Somebody who skips wants the next one now, not at the end of this one.
    const byItself = this.ends !== null && Math.abs(state.at - this.ends) < 250;
    // It is on the deck already and follows by itself, without a gap.
    if (ready?.title && sounds && byItself && state.playing && now - state.at < grace) {
      return false;
    }
    const old = this.title;
    this.stage.deck.pause();
    this.reset();
    this.entry = state.entry;
    this.title = ready?.title;
    this.next = undefined;
    if (old) this.stage.deck.drop(old);
    if (this.title) {
      this.stage.deck.put(this.title, state.place_ms);
      this.stage.shows(this.title, state);
      return true;
    }
    this.stage.shows(undefined, state);
    this.load(state);
    this.tell(state, now, false, false, 0);
    return false;
  }
  private load(state: RoomState) {
    const mine = ++this.turn;
    const entry = { entry: state.entry!, item: state.item, file_id: state.file_id };
    this.stage.deck.load(entry, false).catch(() => undefined).then((title) => {
      if (mine !== this.turn || this.over) return void (title && this.stage.deck.drop(title));
      if (!title) {
        this.failed = state.entry;
        this.failedAt = this.stage.now();
        // Asked again later. Until then the party goes on without this person.
        this.entry = null;
        return;
      }
      this.title = title;
      const room = this.stage.room();
      const now = this.stage.now();
      const latest = room ? this.stateOf(room, now) : state;
      this.stage.deck.put(title, Math.max(0, targetPlace(latest, now)));
      this.stage.shows(title, latest);
      this.step();
    });
  }
  private lookAhead(state: RoomState) {
    const { deck } = this.stage;
    const next = state.next;
    const wants = next && !next.locked ? next.entry : undefined;
    if (this.next?.entry === wants) return;
    if (this.next) {
      deck.follow?.(undefined);
      if (this.next.title) deck.drop(this.next.title);
      this.next = undefined;
    }
    // One at a time: what plays now comes first.
    if (!next || !wants || !this.title) return;
    const mine: { entry: string; title?: T } = { entry: wants };
    this.next = mine;
    const entry = { entry: wants, item: next.item, file_id: next.file_id };
    deck.load(entry, true).catch(() => undefined).then((title) => {
      if (this.next !== mine || this.over) return void (title && deck.drop(title));
      if (!title) return;
      mine.title = title;
      deck.follow?.(title);
    });
  }

  private hold() {
    this.stage.deck.pause();
    this.steady();
    this.mode = "held";
  }
  private begin(place: number, time: number, begins = "") {
    this.steady();
    this.mode = "starting";
    this.begins = begins;
    this.beginsAt = time;
    this.stage.deck.startAt(place, time);
  }
  /** Goes to where the party will be in a moment, and sets in there. */
  private join(state: RoomState, now: number) {
    const time = now + lead[this.stage.sound];
    const place = targetPlace(state, time);
    const length = state.item?.duration_ms ?? 0;
    // Too late for this title. The next one starts in time.
    if (length && place >= length) return;
    this.jumped = now;
    this.begin(place, time);
  }
  private steady() {
    if (this.correcting) this.stage.deck.speed(1);
    this.correcting = false;
  }
  private reset() {
    this.steady();
    this.turn++;
    this.mode = "idle";
    this.begins = "";
    this.jumped = -Infinity;
  }
  private unload() {
    const { deck } = this.stage;
    this.reset();
    if (this.title) deck.drop(this.title);
    if (this.next?.title) deck.drop(this.next.title);
    this.title = this.next = undefined;
    this.entry = null;
    deck.clear();
  }
  /** This account cannot play the entry. */
  private empty(state: RoomState) {
    if (this.entry === null && !this.title) return;
    this.unload();
    this.stage.shows(undefined, state);
  }

  private tell(state: RoomState, now: number, ready: boolean, stalled: boolean, place: number) {
    const key = [state.entry, ready, stalled].join("/");
    if (key === this.told && (!state.playing || now - this.toldAt < reportEvery)) return;
    this.told = key;
    this.toldAt = now;
    this.stage.report({
      entry: state.entry!,
      ready,
      stalled,
      place_ms: Math.max(0, Math.round(place)),
      at: Math.round(now),
    });
  }
}
