// The audio engine of the browser: the interface of `Audio` in heya-native, with the
// browser's own means. Two media elements read the server's address, and Web Audio joins them.
// player/audio.tsx chooses between the two engines.
import { later, t } from "../i18n";
import type {
  AudioCorrection,
  AudioDeviceEq,
  AudioLevels,
  AudioOutputDevice,
  AudioStatus,
  AudioToneEq,
  AudioTrack,
} from "heya-native";
import {
  bandFrequencies,
  coefficients,
  correctionResponse,
  type FilterKind,
  toneResponse,
} from "../components/response";
import { meet } from "./mixramp";

// The app compiles without lib.dom. These are the parts of it that the engine uses.
export interface Param {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  setTargetAtTime(value: number, time: number, constant: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
}
export interface Node {
  connect(to: Node, output?: number, input?: number): unknown;
  disconnect(): void;
  channelCount: number;
  channelCountMode: string;
}
export interface Gain extends Node {
  gain: Param;
}
export interface Delay extends Node {
  delayTime: Param;
}
export interface Biquad extends Node {
  type: string;
  frequency: Param;
  Q: Param;
  gain: Param;
}
export interface Analyser extends Node {
  fftSize: number;
  smoothingTimeConstant: number;
  getFloatFrequencyData(into: Float32Array): void;
  getFloatTimeDomainData(into: Float32Array): void;
}
export interface Context {
  state: string;
  currentTime: number;
  sampleRate: number;
  outputLatency?: number;
  baseLatency?: number;
  destination: Node;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  createGain(): Gain;
  createDelay(most: number): Delay;
  createBiquadFilter(): Biquad;
  createIIRFilter(forward: number[], back: number[]): Node;
  createAnalyser(): Analyser;
  createChannelSplitter(channels: number): Node;
  createChannelMerger(channels: number): Node;
  createMediaElementSource(element: Media): Node;
  addEventListener(event: string, heard: () => void): void;
}
export interface Media {
  src: string;
  preload: string;
  crossOrigin: string | null;
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly error: { code: number; message?: string } | null;
  playbackRate: number;
  defaultPlaybackRate: number;
  preservesPitch?: boolean;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  addEventListener(event: string, heard: () => void): void;
}
/** What the engine needs of the page. */
export interface Page {
  context(): Context;
  media(): Media;
  /** Calls back at each click, touch and key on the page, until it returns true. */
  gesture(heard: () => boolean): void;
  /** Whether the page and this address have the same origin. */
  own(url: string): boolean;
  /** Whether an element that starts beside a playing one gives an unbroken sound. */
  joins: boolean;
  /** Learns why an address does not play. */
  look(url: string): Promise<"ok" | "refused" | "away">;
}

type Handler<T> = ((event: T) => void) | undefined;
export interface EngineEvents {
  onTime?: Handler<{ seconds: number; id: string }>;
  onDuration?: Handler<{ seconds: number }>;
  onState?: Handler<{ state: string }>;
  onTrack?: Handler<{ id: string; duration: number }>;
  onEnd?: Handler<{ id: string }>;
  onError?: Handler<{ message: string; id: string | null }>;
  onRetired?: Handler<{ id: string; seconds: number; finished: boolean }>;
  onPreloadFailed?: Handler<{ id: string }>;
  onOutput?: Handler<{ device: AudioOutputDevice | null }>;
}

/** The one output that a page knows. The equalizer and the headphones are kept under this name. */
export const browserOutput: AudioOutputDevice = {
  id: "browser",
  name: later("This browser"),
  stable: true,
  transport: null,
};

/** The next song starts silently when this much of the playing one is left, in seconds. Timers of
 * a page in the background run once a second, so the wait covers more than one. */
const EARLY = 2.6;
/** The overlap of two songs whose loudness the server does not know yet, in seconds. */
const UNKNOWN = 2;
/** The longest wait of the line behind an element. */
const LINE = 6;
/** The clocks are compared this often before a join, and this far apart, in milliseconds. */
const LOOKS = 9;
const LOOK = 30;
/** Clocks that differ by more than this among themselves, in seconds, are not used for a join. */
const DOUBT = 0.08;
const FADE = 0.03;
const TICK = 250;
/** Broken loads of an address that the server does answer, before the song counts as unplayable. */
const TRIES = 3;
/** What the analyser reads for a tone, below what the app's own engine reads, in decibels. */
const WINDOW = 7.5;

const fromDb = (db: number) => 10 ** (db / 20);
/** An equal-power fade in short straight steps. Firefox refuses to end a value curve early. */
function sweep(gain: Param, value: (angle: number) => number, start: number, seconds: number) {
  gain.setValueAtTime(value(0), start);
  for (let i = 1; i <= 32; i++) {
    gain.linearRampToValueAtTime(value(i / 32 * Math.PI / 2), start + seconds * i / 32);
  }
}

interface Deck {
  media: Media;
  line: Delay;
  level: Gain;
  fade: Gain;
  track?: AudioTrack;
  /** Changes when the deck takes another song or gives this one up. */
  serial: number;
  /** Where to begin, until the element knows the song. */
  from?: number;
  loaded: boolean;
  /** The song was announced. */
  heard: boolean;
  /** Seconds that the line holds the sound back. */
  held: number;
  tries: number;
  /** Runs ahead silently for a join. */
  ahead?: { at?: number; overlap: number; failed?: boolean };
  /** The context's time at which the element came to its end. */
  over?: number;
  /** That time as the clocks foresee it. The browser reports the end some moments late. */
  due: number[];
}

export class BrowserAudio {
  private page: Page;
  private context?: Context;
  private decks: [Deck, Deck] | undefined;
  private master?: Master;
  private active?: Deck;
  private queued?: AudioTrack;
  private wanted = false;
  private refused = false;
  private state = "stopped";
  private volume = 1;
  private rate = 1;
  private crossfade = 0;
  private sameAlbum = false;
  private ramp = false;
  private leveling = true;
  private crossfeed = false;
  private tone: AudioToneEq = { gains: [], on: false };
  private profiles: AudioDeviceEq[] = [];
  private listeners = new Set<EngineEvents>();
  private timer?: ReturnType<typeof setInterval>;
  private rest?: ReturnType<typeof setTimeout>;
  private shown = "";
  private bands: number[] = [];
  private pulled = 0;
  private starting = 0;

  constructor(page: Page) {
    this.page = page;
    // A browser gives sound only to a page that was clicked. Being ready at the first click also
    // lets a song play that the server sends a moment later.
    page.gesture(() => this.unlock());
  }

  listen(events: EngineEvents) {
    this.listeners.add(events);
    this.later(() => this.listeners.has(events) && events.onOutput?.({ device: browserOutput }));
    return () => void this.listeners.delete(events);
  }

  // What the app asks for ----------------------------------------------------

  play(track: AudioTrack, start = 0) {
    const [first, second] = this.open();
    this.starting++;
    this.wanted = true;
    this.queued = undefined;
    const old = this.active;
    const deck = old === first ? second : first;
    for (const used of [first, second]) this.drop(used, used === old && !used.over);
    this.active = deck;
    this.report("buffering");
    this.load(deck, track, Math.max(0, start || 0));
    this.watch(true);
  }

  queueNext(track?: AudioTrack | null) {
    this.queued = track ?? undefined;
    const spare = this.spare();
    if (!spare) return;
    // The outgoing song of an overlap still sounds. The queued one loads after it.
    if (this.overlapping(spare)) return;
    this.drop(spare);
    if (track) this.load(spare, track, 0);
  }

  pause() {
    this.starting++;
    if (!this.active) return;
    this.wanted = false;
    this.settleJoin();
    const deck = this.active;
    deck.due = [];
    this.report("paused");
    this.quiet(deck, () => {
      if (this.wanted) return;
      deck.media.pause();
      this.unhold(deck);
      this.sleepSoon();
    });
  }

  resume() {
    this.starting++;
    const deck = this.active;
    if (!deck?.track) return;
    const spare = this.spare();
    // The song broke, and the next one waits.
    if (deck.media.error && spare?.loaded) return this.change(deck, spare, false);
    this.wanted = true;
    this.run(deck);
  }

  startAt(time: number) {
    const wait = (time - Date.now()) / 1000 - this.latency();
    this.resume();
    const deck = this.active;
    const context = this.context;
    if (!deck?.track || !context || wait <= 0.02) return;
    const turn = ++this.starting;
    // It runs ahead silently, and the line lets it out at the right moment.
    const at = context.currentTime + wait;
    const from = deck.from ?? this.place(deck);
    deck.media.pause();
    this.report("paused");
    const begin = () => {
      if (turn !== this.starting || deck !== this.active) return;
      if (!deck.loaded) return void setTimeout(begin, LOOK);
      if (at - context.currentTime > EARLY) {
        return void setTimeout(begin, (at - context.currentTime - EARLY) * 1000);
      }
      this.runAhead(deck, from, () => at, { overlap: 0, flat: true }, () => {
        if (turn !== this.starting) return;
        deck.ahead = undefined;
        this.sound(deck);
      }, () => {
        const plain = () => {
          if (turn !== this.starting) return;
          deck.ahead = undefined;
          this.move(deck, from);
          this.wanted = true;
          this.run(deck);
        };
        setTimeout(plain, Math.max(0, at - context.currentTime) * 1000);
      });
    };
    begin();
  }

  seek(seconds: number) {
    this.starting++;
    const deck = this.active;
    if (!deck?.track) return;
    this.settleJoin();
    const to = Math.max(0, seconds || 0);
    deck.over = undefined;
    if (!deck.loaded) {
      deck.from = to;
      return;
    }
    this.hush(deck);
    this.move(deck, to);
    if (this.wanted) this.run(deck);
    this.shown = "";
    this.tell();
  }

  stop() {
    this.starting++;
    this.wanted = false;
    this.queued = undefined;
    for (const deck of this.decks ?? []) this.drop(deck);
    this.active = undefined;
    this.report("stopped");
    this.watch(false);
    this.sleepSoon();
  }

  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume || 0));
    this.master?.volume(this.volume);
  }

  setRate(rate: number) {
    const next = Math.max(0.5, Math.min(2, rate || 1));
    if (next === this.rate) return;
    // A join was worked out for the old speed.
    this.settleJoin();
    this.rate = next;
    for (const deck of this.decks ?? []) {
      deck.due = [];
      this.speed(deck.media);
    }
  }

  setEqualizer(gains: number[], on: boolean) {
    this.tone = { gains, on };
    this.shape();
  }

  setDeviceEqualizers(tone: AudioToneEq, profiles: AudioDeviceEq[]) {
    this.tone = tone;
    this.profiles = profiles;
    this.shape();
  }

  setCrossfeed(on: boolean) {
    this.crossfeed = on;
    this.master?.crossfeed(on);
  }

  setNormalization(on: boolean) {
    this.leveling = on;
    for (const deck of this.decks ?? []) this.weigh(deck);
  }

  setTrackGain(id: string, gainDb: number) {
    if (!(gainDb >= -96 && gainDb <= 60)) return;
    if (this.queued?.id === id) this.queued = { ...this.queued, gainDb };
    for (const deck of this.decks ?? []) {
      if (deck.track?.id !== id) continue;
      deck.track = { ...deck.track, gainDb };
      this.weigh(deck);
    }
  }

  /** With `ramp`, the loudness of both songs decides in place of the seconds. */
  setCrossfade(seconds: number, sameAlbum = false, ramp = false) {
    this.ramp = ramp;
    this.crossfade = Math.max(0, Math.min(12, seconds || 0));
    this.sameAlbum = sameAlbum;
  }

  status(): AudioStatus | null {
    if (!this.context) return null;
    const deck = this.active;
    const spare = this.spare();
    const gain = deck?.track ? this.gainOf(deck.track) : 0;
    const rate = this.context.sampleRate;
    return {
      state: this.state,
      position: deck ? this.place(deck) : 0,
      duration: deck ? this.lengthOf(deck) : 0,
      id: deck?.track?.id ?? null,
      queued: spare?.loaded && !this.overlapping(spare) ? spare.track?.id ?? null : null,
      format: deck?.track
        ? `The browser → gain ${gain < 0 ? "-" : "+"}${Math.abs(gain).toFixed(1)} dB${
          spare && this.overlapping(spare) ? " · crossfading" : ""
        } → ${rate} Hz`
        : null,
      delay: this.latency(),
    };
  }

  // What the visualizers read --------------------------------------------------

  spectrum(count: number): number[] {
    const size = Math.max(1, Math.min(512, count));
    const now = Date.now();
    const passed = Math.max(0.001, Math.min(0.5, (now - (this.pulled || now - 16)) / 1000));
    this.pulled = now;
    if (this.bands.length !== size) this.bands = new Array<number>(size).fill(0);
    const bins = this.sounding() ? this.master?.bins() : undefined;
    const step = (this.context?.sampleRate ?? 48000) / 2048;
    const low = 40;
    const high = Math.min(16000, step * 1024);
    const rise = 1 - Math.exp(-passed / 0.03);
    const fall = 1 - Math.exp(-passed / 0.25);
    this.bands = this.bands.map((band, i) => {
      let target = 0;
      if (bins) {
        const from = low * (high / low) ** (i / size);
        const to = low * (high / low) ** ((i + 1) / size);
        const first = Math.max(1, Math.min(bins.length - 1, Math.floor(from / step)));
        const last = Math.max(first + 1, Math.min(bins.length, Math.ceil(to / step)));
        let db = -100;
        for (let n = first; n < last; n++) db = Math.max(db, bins[n] + WINDOW);
        // Music falls off toward the treble: lift it 3 dB per octave above 500 Hz.
        db += Math.max(0, 3 * Math.log2(Math.sqrt(from * to) / 500));
        target = Math.max(0, Math.min(1, (db + 72) / 66));
      }
      return band + (target - band) * (target > band ? rise : fall);
    });
    return this.bands;
  }

  scope(count: number): number[] {
    const points = Math.max(2, Math.min(2048, count));
    const wave = this.sounding() ? this.master?.wave() : undefined;
    if (!wave) return new Array<number>(points).fill(0);
    return Array.from(
      { length: points },
      (_, i) => Math.max(-1, Math.min(1, wave[Math.floor(i * wave.length / points)])),
    );
  }

  levels(): AudioLevels {
    return this.sounding() && this.master?.levels() ||
      { leftRms: 0, rightRms: 0, leftPeak: 0, rightPeak: 0 };
  }

  // The two elements -----------------------------------------------------------

  private open(): [Deck, Deck] {
    if (this.decks) return this.decks;
    const context = this.context = this.page.context();
    const master = this.master = new Master(context);
    // Safari stops a page's sound for a call. The next click brings it back.
    context.addEventListener("statechange", () => {
      if (context.state !== "running" && this.wanted) this.page.gesture(() => this.unlock());
    });
    master.volume(this.volume, true);
    master.crossfeed(this.crossfeed);
    const deck = (): Deck => {
      const media = this.page.media();
      media.preload = "auto";
      const line = context.createDelay(LINE);
      const level = context.createGain();
      const fade = context.createGain();
      const made: Deck = {
        media,
        line,
        level,
        fade,
        serial: 0,
        loaded: false,
        heard: false,
        held: 0,
        tries: 0,
        due: [],
      };
      let joined = false;
      // Joined with its first song: some browsers want the address to be there.
      media.addEventListener("loadstart", () => {
        if (joined || !made.track) return;
        joined = true;
        context.createMediaElementSource(media).connect(line);
      });
      line.connect(level);
      level.connect(fade);
      fade.connect(master.input);
      media.addEventListener("loadedmetadata", () => this.known(made));
      media.addEventListener("canplay", () => this.ready(made));
      media.addEventListener("playing", () => this.playing(made));
      media.addEventListener("waiting", () => this.waits(made));
      media.addEventListener("timeupdate", () => made === this.active && this.tick());
      media.addEventListener("ended", () => this.ended(made));
      media.addEventListener("error", () => void this.broke(made));
      this.speed(media);
      return made;
    };
    this.decks = [deck(), deck()];
    this.shape();
    return this.decks;
  }

  private spare() {
    return this.active && this.decks?.find((deck) => deck !== this.active);
  }

  /** The first click opens the output, and lets both elements play later on without one. */
  private unlock() {
    const fresh = !this.decks;
    const decks = this.open();
    // Safari frees an element that is asked to load within a click.
    if (fresh) { for (const { media } of decks) media.load(); }
    void this.context!.resume().catch(() => {});
    if (this.refused && this.wanted && this.active) this.run(this.active);
    if (!this.wanted) this.sleepSoon();
    return !this.refused;
  }

  private speed(media: Media) {
    media.preservesPitch = true;
    media.defaultPlaybackRate = media.playbackRate = this.rate;
  }

  private load(deck: Deck, track: AudioTrack, from: number) {
    const { media } = deck;
    deck.serial++;
    deck.track = track;
    deck.from = from;
    deck.loaded = deck.heard = false;
    deck.over = deck.ahead = undefined;
    deck.due = [];
    deck.held = 0;
    deck.line.delayTime.value = 0;
    this.weigh(deck, true);
    // Another origin has to allow this page, or Web Audio hears silence.
    media.crossOrigin = this.page.own(track.path) ? null : "anonymous";
    media.src = track.path;
    media.load();
    this.speed(media);
    if (deck === this.active && this.wanted) this.run(deck);
  }

  private drop(deck: Deck, tell = false) {
    if (!deck.track) return;
    const { id } = deck.track;
    const seconds = this.place(deck);
    if (tell && deck.heard) {
      this.emit((e) => e.onRetired?.({ id, seconds, finished: false }));
    }
    deck.serial++;
    deck.track =
      deck.from =
      deck.over =
      deck.ahead =
        undefined;
    deck.loaded = deck.heard = false;
    deck.tries = 0;
    deck.media.pause();
    deck.media.removeAttribute("src");
    deck.media.load();
    this.hush(deck);
  }

  private known(deck: Deck) {
    if (!deck.track || deck.from === undefined) return;
    const from = deck.from;
    deck.from = undefined;
    deck.loaded = true;
    if (from > 0) deck.media.currentTime = from;
  }

  private ready(deck: Deck) {
    // A song that is opened in pause is there as soon as it could sound.
    if (deck === this.active && !this.wanted && !deck.heard && deck.track) {
      this.announce(deck);
      this.report("paused");
    }
  }

  private run(deck: Deck) {
    const { serial } = deck;
    clearTimeout(this.rest);
    this.report(deck.heard && !deck.media.error ? this.state : "buffering");
    void this.context?.resume().catch(() => {});
    if (deck.media.error) return void this.broke(deck);
    if (deck.over !== undefined && deck.held > 0) deck.over = undefined;
    deck.media.play().then(() => {
      if (serial !== deck.serial) return;
      this.refused = false;
      if (deck === this.active && !this.wanted) deck.media.pause();
    }, (error: { name?: string } | undefined) => {
      if (serial !== deck.serial || !this.wanted || error?.name !== "NotAllowedError") return;
      this.refused = true;
      this.report("buffering");
      this.page.gesture(() => this.unlock());
    });
  }

  private playing(deck: Deck) {
    if (deck !== this.active || deck.ahead || !this.wanted) return;
    this.sound(deck);
  }

  /** The song is heard from now on. */
  private sound(deck: Deck) {
    this.wanted = true;
    deck.tries = 0;
    this.swell(deck);
    this.announce(deck);
    this.report("playing");
  }

  private waits(deck: Deck) {
    if (deck === this.active && this.wanted && !deck.ahead && !deck.media.ended) {
      deck.due = [];
      this.report("buffering");
    }
  }

  private announce(deck: Deck) {
    if (deck.heard || !deck.track) return;
    deck.heard = true;
    const { id } = deck.track;
    const duration = this.lengthOf(deck);
    this.shown = "";
    this.emit((e) => {
      e.onTrack?.({ id, duration });
      e.onDuration?.({ seconds: duration });
    });
  }

  private ended(deck: Deck) {
    if (!deck.track || deck.over !== undefined) return;
    const now = this.context!.currentTime;
    const due = deck.due.length ? Math.min(...deck.due) : now;
    deck.over = Math.abs(due - now) < 0.3 ? due : now;
    if (deck !== this.active) return;
    const next = this.spare();
    // A join is on its way.
    if (next?.ahead && !next.ahead.failed) return;
    this.follow(deck);
  }

  /** The plain change of song, after what the line still holds was heard. */
  private follow(deck: Deck) {
    const { serial } = deck;
    const next = this.spare();
    const left = deck.over! + deck.held - this.context!.currentTime;
    setTimeout(() => {
      if (serial !== deck.serial || deck !== this.active || deck.over === undefined) return;
      if (next?.loaded && next.track) return this.change(deck, next, false);
      const { id } = deck.track!;
      const seconds = this.lengthOf(deck);
      this.emit((e) => {
        e.onTime?.({ seconds, id });
        e.onRetired?.({ id, seconds, finished: true });
        e.onEnd?.({ id });
      });
    }, Math.max(0, left) * 1000);
  }

  private async broke(deck: Deck) {
    const { track, serial, media } = deck;
    if (!track || !media.error) return;
    const message = media.error.message || t("The browser could not play this file.");
    const place = deck.from ?? this.place(deck);
    const why = await this.page.look(track.path);
    if (serial !== deck.serial) return;
    // A server that is away is asked again, and a broken connection too.
    if (why === "away" || (why === "ok" && media.error?.code === 2 && deck.tries < TRIES)) {
      const active = deck === this.active;
      if (active && this.wanted) this.report("buffering");
      const pause = Math.min(5000, 1000 * 2 ** Math.min(3, deck.tries));
      const { tries, heard } = deck;
      setTimeout(() => {
        if (serial !== deck.serial) return;
        this.load(deck, deck.track!, place);
        deck.tries = tries + 1;
        deck.heard = heard;
      }, pause);
      return;
    }
    if (deck === this.active) return this.emit((e) => e.onError?.({ message, id: track.id }));
    this.drop(deck);
    this.emit((e) => e.onPreloadFailed?.({ id: track.id }));
  }

  // From song to song ---------------------------------------------------------

  /** Seconds that two songs sound together. */
  private overlapOf(out: Deck, into: Deck) {
    const a = out.track!;
    const b = into.track!;
    if (a.albumPlayback && !this.sameAlbum && a.album && a.album === b.album) return 0;
    const most = Math.min(
      this.ramp ? UNKNOWN : this.crossfade,
      this.lengthOf(out) / 2,
      this.lengthOf(into) / 2,
    );
    return Number.isFinite(most) && most > 0.05 ? most : 0;
  }

  /** The context's time at which this song has been heard to `end`, in seconds of the song. */
  private endOf(deck: Deck, end: number) {
    const now = this.context!.currentTime;
    if (deck.over !== undefined) return deck.over + deck.held;
    return now + (end - deck.media.currentTime) / this.rate + deck.held;
  }

  private plan() {
    const out = this.active;
    const next = this.spare();
    if (
      !out?.heard || !this.wanted || this.state !== "playing" || !next?.loaded || next.ahead ||
      !Number.isFinite(out.media.duration)
    ) return;
    let overlap = this.overlapOf(out, next);
    if (!overlap && !this.page.joins) return;
    // MixRamp knows a song's last minute. There is nothing to compare before it.
    if (this.endOf(out, out.media.duration) - this.context!.currentTime > 65) return;
    let last = overlap && out.track!.audibleEndMs ? out.track!.audibleEndMs / 1000 : Infinity;
    let from = overlap ? (next.track!.audibleStartMs ?? 0) / 1000 : 0;
    const { edges } = out.track!;
    const meeting = this.ramp && overlap && edges && next.track!.edges
      ? meet(edges, next.track!.edges)
      : null;
    if (meeting) {
      last = meeting.at + meeting.overlap;
      ({ overlap, from } = meeting);
    }
    const end = Math.min(out.media.duration, last);
    const at = () => this.endOf(out, end) - overlap;
    if (at() - this.context!.currentTime > EARLY) return;
    const then = () => this.change(out, next, true);
    this.runAhead(next, from, at, { overlap, flat: !!meeting }, then, () => {
      if (out.over !== undefined) this.follow(out);
    });
  }

  /** Runs a song ahead in silence. Comparing the clocks says how long the line must hold it back,
   * so that its first moment is heard at `at`. `flat`: both songs keep their own volume. */
  private runAhead(
    deck: Deck,
    from: number,
    at: () => number,
    { overlap, flat }: { overlap: number; flat: boolean },
    then: () => void,
    plain?: () => void,
  ) {
    const context = this.context!;
    const { serial, media } = deck;
    const ahead: NonNullable<Deck["ahead"]> = deck.ahead = { overlap };
    const mine = () => serial === deck.serial && deck.ahead === ahead;
    this.setLine(deck, LINE);
    deck.fade.gain.cancelScheduledValues(0);
    deck.fade.gain.value = 0;
    if (Math.abs(media.currentTime - from) > 0.001) media.currentTime = from;
    void context.resume().catch(() => {});
    media.play().catch(() => {
      if (mine()) ahead.failed = true;
    });
    // An element's clock walks in steps and never runs before its sound. So of several readings,
    // the earliest begin and the earliest end are the right ones.
    const begins: number[] = [];
    const ends: number[] = [];
    const look = () => {
      if (!mine()) return;
      const now = context.currentTime;
      const run = (media.currentTime - from) / this.rate;
      const end = at();
      if (run > 0.05) {
        begins.push(now - run);
        ends.push(end);
      }
      if (begins.length < LOOKS && end - now > 0.15) return void setTimeout(look, LOOK);
      const start = Math.min(...ends);
      const begin = Math.min(...begins);
      const wait = start - begin;
      const doubt = Math.max(...begins) - begin;
      if (
        begins.length < 3 || doubt > DOUBT || wait <= 0 || wait > LINE || ahead.failed ||
        start <= now
      ) {
        // The numbers do not add up: the song starts the plain way when the other one has ended.
        ahead.failed = true;
        this.abandon(deck);
        return plain?.();
      }
      ahead.at = start;
      this.setLine(deck, wait);
      const gain = deck.fade.gain;
      gain.cancelScheduledValues(0);
      if (overlap && !flat) {
        const out = this.active!.fade.gain;
        out.cancelScheduledValues(0);
        out.setValueAtTime(1, now);
        sweep(gain, Math.sin, start, overlap);
        sweep(out, Math.cos, start, overlap);
      } else gain.setValueAtTime(1, Math.max(now, start - 0.02));
      setTimeout(() => mine() && then(), Math.max(0, start - context.currentTime) * 1000);
    };
    setTimeout(look, LOOK);
  }

  /** The next song takes over: joined by the line already, or started now. */
  private change(out: Deck, next: Deck, joined: boolean) {
    const ahead = next.ahead;
    const { track, serial } = out;
    const broken = !!out.media.error;
    this.active = next;
    this.queued = undefined;
    next.ahead = undefined;
    const retire = () => {
      if (serial !== out.serial || !track) return;
      if (this.ending?.deck === out) this.ending = undefined;
      const seconds = this.lengthOf(out);
      const { heard } = out;
      this.drop(out);
      if (heard) {
        this.emit((e) => e.onRetired?.({ id: track.id, seconds, finished: !broken }));
      }
      if (this.queued && this.spare() === out) this.load(out, this.queued, 0);
    };
    if (joined) {
      this.announce(next);
      this.report("playing");
      this.ending = { deck: out, retire };
      // The clocks can be off by a little. The last moment is not cut.
      setTimeout(retire, (ahead?.overlap || 0.2) * 1000);
      return;
    }
    retire();
    this.wanted = true;
    this.run(next);
  }

  private ending?: { deck: Deck; retire: () => void };
  private overlapping(deck: Deck) {
    return this.ending?.deck === deck && !!deck.track;
  }

  /** Before a pause, a jump or another speed: an overlap ends, and a silent run goes back. */
  private settleJoin() {
    const spare = this.spare();
    if (!spare) return;
    if (this.overlapping(spare)) {
      this.ending!.retire();
      this.swell(this.active!);
    } else if (spare.ahead) {
      this.abandon(spare);
      spare.ahead = undefined;
      this.swell(this.active!);
    }
  }

  private abandon(deck: Deck) {
    deck.media.pause();
    deck.media.currentTime = 0;
    this.setLine(deck, 0);
  }

  // Sound and time ------------------------------------------------------------

  /** Seconds of the song that have been heard. */
  private place(deck: Deck) {
    if (deck.from !== undefined) return deck.from;
    const read = deck.media.currentTime;
    if (deck.over !== undefined && deck.held > 0) {
      const left = deck.over + deck.held - this.context!.currentTime;
      return Math.max(0, read - Math.max(0, left) * this.rate);
    }
    return Math.max(0, read - deck.held * this.rate);
  }

  private lengthOf(deck: Deck) {
    const { duration } = deck.media;
    return deck.loaded && Number.isFinite(duration) ? duration : 0;
  }

  private setLine(deck: Deck, seconds: number) {
    deck.held = seconds;
    deck.line.delayTime.cancelScheduledValues(0);
    deck.line.delayTime.value = seconds;
  }

  private move(deck: Deck, seconds: number) {
    this.setLine(deck, 0);
    deck.due = [];
    deck.media.currentTime = seconds;
  }

  /** What the line held back at a pause is heard after it. */
  private unhold(deck: Deck) {
    if (deck.held <= 0) return;
    const at = this.place(deck);
    deck.over = undefined;
    this.move(deck, at);
  }

  private hush(deck: Deck) {
    const { gain } = deck.fade;
    gain.cancelScheduledValues(0);
    gain.setTargetAtTime(0, this.context!.currentTime, FADE / 4);
  }

  private swell(deck: Deck) {
    const { gain } = deck.fade;
    gain.cancelScheduledValues(0);
    gain.setTargetAtTime(1, this.context!.currentTime, FADE / 4);
  }

  private quiet(deck: Deck, then: () => void) {
    this.hush(deck);
    const { serial } = deck;
    setTimeout(() => serial === deck.serial && then(), FADE * 1000 + 10);
  }

  private gainOf(track: AudioTrack) {
    return this.leveling ? track.gainDb ?? 0 : 0;
  }

  private weigh(deck: Deck, now = false) {
    if (!deck.track) return;
    const gain = fromDb(this.gainOf(deck.track));
    deck.level.gain.cancelScheduledValues(0);
    if (now) deck.level.gain.value = gain;
    else deck.level.gain.setTargetAtTime(gain, this.context!.currentTime, 0.05);
  }

  private shape() {
    const own = this.profiles.find((profile) => profile.id === browserOutput.id);
    this.master?.shape(own?.tone ?? this.tone, own?.correction ?? undefined);
  }

  private latency() {
    return (this.context?.outputLatency ?? 0) || (this.context?.baseLatency ?? 0);
  }

  private sounding() {
    return this.state === "playing";
  }

  /** The output rests while nothing plays. */
  private sleepSoon() {
    clearTimeout(this.rest);
    this.rest = setTimeout(() => {
      if (!this.wanted) void this.context?.suspend().catch(() => {});
    }, 2000);
  }

  private watch(on: boolean) {
    clearInterval(this.timer);
    this.timer = on ? setInterval(() => this.tick(), TICK) : undefined;
  }

  private last = 0;
  private tick() {
    const deck = this.active;
    if (deck?.track && deck.over === undefined && this.state === "playing") {
      const left = (deck.media.duration - deck.media.currentTime) / this.rate;
      if (left > 0 && left < 60) {
        deck.due = [...deck.due.slice(-7), this.context!.currentTime + left];
      }
    }
    this.plan();
    if (Date.now() - this.last >= TICK - 20) this.tell();
  }

  private tell() {
    const deck = this.active;
    if (!deck?.track || !deck.heard || !deck.loaded) return;
    const { id } = deck.track;
    const seconds = this.place(deck);
    const key = id + "/" + seconds;
    if (key === this.shown) return;
    this.shown = key;
    this.last = Date.now();
    this.emit((e) => e.onTime?.({ seconds, id }));
  }

  private report(state: string) {
    if (state === this.state) return;
    this.state = state;
    this.emit((e) => e.onState?.({ state }));
  }

  // The app's engine answers in a later turn, never from within a call.
  private emit(tell: (events: EngineEvents) => void) {
    this.later(() => {
      for (const events of [...this.listeners]) tell(events);
    });
  }
  private later(run: () => void) {
    queueMicrotask(run);
  }
}

/** Everything behind the two elements: tone, crossfeed, the measuring points and the volume. */
class Master {
  readonly input: Gain;
  private context: Context;
  private corrected: Gain;
  private filters: Node[] = [];
  private preamp: Gain;
  private bands: Biquad[];
  private room: Gain;
  private feed: Gain;
  private out: Gain;
  private mono: Analyser;
  private sides: Analyser[];
  private correction = "";
  private spectrum = new Float32Array(1024);
  private samples = new Float32Array(2048);

  constructor(context: Context) {
    this.context = context;
    const stereo = () => {
      const gain = context.createGain();
      gain.channelCount = 2;
      gain.channelCountMode = "explicit";
      return gain;
    };
    this.input = stereo();
    this.preamp = stereo();
    this.corrected = this.preamp;
    this.bands = bandFrequencies.map((frequency, i) => {
      const band = context.createBiquadFilter();
      band.type = i === 0 ? "lowshelf" : i === bandFrequencies.length - 1 ? "highshelf" : "peaking";
      band.frequency.value = frequency;
      band.Q.value = 1.4;
      band.gain.value = 0;
      return band;
    });
    this.room = stereo();
    this.input.connect(this.corrected);
    ([this.preamp, ...this.bands, this.room] as Node[]).reduce((from, to) => {
      from.connect(to);
      return to;
    });

    // Crossfeed takes a part of the low difference of the sides from one and gives it to the other.
    const split = context.createChannelSplitter(2);
    const join = context.createChannelMerger(2);
    const minus = context.createGain();
    minus.gain.value = -1;
    const share = 1 - Math.exp(-2 * Math.PI * 700 / context.sampleRate);
    const low = context.createIIRFilter([share], [1, share - 1]);
    this.feed = context.createGain();
    this.feed.gain.value = 0;
    const back = context.createGain();
    back.gain.value = -1;
    this.room.connect(split);
    split.connect(join, 0, 0);
    split.connect(join, 1, 1);
    split.connect(low, 0);
    split.connect(minus, 1);
    minus.connect(low);
    low.connect(this.feed);
    this.feed.connect(back);
    back.connect(join, 0, 0);
    this.feed.connect(join, 0, 1);

    // The visualizers read before the volume, as in the app.
    const analyser = (size: number) => {
      const made = context.createAnalyser();
      made.fftSize = size;
      made.smoothingTimeConstant = 0;
      return made;
    };
    this.mono = analyser(2048);
    this.sides = [analyser(1024), analyser(1024)];
    const parts = context.createChannelSplitter(2);
    join.connect(this.mono);
    join.connect(parts);
    this.sides.forEach((side, i) => parts.connect(side, i));
    this.out = context.createGain();
    join.connect(this.out);
    this.out.connect(context.destination);
  }

  volume(volume: number, now = false) {
    const { gain } = this.out;
    if (now) gain.value = volume;
    else {
      gain.cancelScheduledValues(0);
      gain.setTargetAtTime(volume, this.context.currentTime, 0.015);
    }
  }

  crossfeed(on: boolean) {
    this.feed.gain.setTargetAtTime(on ? 0.3 : 0, this.context.currentTime, 0.02);
  }

  shape(tone: AudioToneEq, correction?: AudioCorrection) {
    const now = this.context.currentTime;
    const gains = this.bands.map((_, i) =>
      tone.on ? Math.max(-12, Math.min(12, tone.gains[i] ?? 0)) : 0
    );
    this.bands.forEach((band, i) => band.gain.setTargetAtTime(gains[i], now, 0.02));
    // Raised bands need room below full scale.
    const at = Array.from({ length: 256 }, (_, i) => 10 * 2000 ** (i / 255));
    const most = tone.on ? Math.max(0, ...toneResponse(gains, at)) : 0;
    this.room.gain.setTargetAtTime(fromDb(-most), now, 0.02);

    const key = JSON.stringify(correction ?? null);
    if (key === this.correction) return;
    this.correction = key;
    this.input.disconnect();
    for (const filter of this.filters) filter.disconnect();
    const rate = this.context.sampleRate;
    this.filters = (correction?.filters ?? []).filter((f) => f.frequency < rate / 2).map((f) => {
      const c = coefficients(f.kind as FilterKind, f.frequency, f.q, f.gainDb, rate);
      return this.context.createIIRFilter(c.slice(0, 3), c.slice(3));
    });
    ([this.input, ...this.filters, this.corrected] as Node[]).reduce((from, to) => {
      from.connect(to);
      return to;
    });
    const peak = correction ? Math.max(0, ...correctionResponse(correction, at)) : 0;
    const room = correction ? Math.min(correction.preampDb, -peak) : 0;
    this.preamp.gain.setTargetAtTime(fromDb(room), now, 0.02);
  }

  bins() {
    this.mono.getFloatFrequencyData(this.spectrum);
    return this.spectrum;
  }

  wave() {
    this.mono.getFloatTimeDomainData(this.samples);
    return this.samples;
  }

  levels(): AudioLevels {
    const [left, right] = this.sides.map((side) => {
      const samples = this.samples.subarray(0, 1024);
      side.getFloatTimeDomainData(samples);
      let squares = 0;
      let peak = 0;
      for (const sample of samples) {
        squares += sample * sample;
        peak = Math.max(peak, Math.abs(sample));
      }
      return { rms: Math.min(1, Math.sqrt(squares / 1024)), peak: Math.min(1, peak) };
    });
    return {
      leftRms: left.rms,
      rightRms: right.rms,
      leftPeak: left.peak,
      rightPeak: right.peak,
    };
  }
}
