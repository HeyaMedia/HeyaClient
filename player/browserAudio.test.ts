import { expect, test } from "nsh/test";
import { BrowserAudio, type Context, type Media, type Page } from "./browserAudio";

const seconds = () => Date.now() / 1000;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function until(done: () => boolean) {
  const end = Date.now() + 5000;
  while (!done()) {
    if (Date.now() > end) throw new Error("It did not happen within five seconds.");
    await wait(10);
  }
}

const param = () => {
  const made = {
    value: 0,
    setValueAtTime: (value: number) => void (made.value = value),
    setTargetAtTime: (value: number) => void (made.value = value),
    linearRampToValueAtTime: (value: number) => void (made.value = value),
    cancelScheduledValues() {},
  };
  return made;
};

const node = () => ({
  connect() {},
  disconnect() {},
  channelCount: 2,
  channelCountMode: "max",
  type: "",
  gain: param(),
  delayTime: param(),
  frequency: param(),
  Q: param(),
  fftSize: 2048,
  smoothingTimeConstant: 0,
  getFloatFrequencyData() {},
  getFloatTimeDomainData() {},
});

/** An element whose songs last `length` seconds. */
class Song {
  src = "";
  preload = "";
  crossOrigin: string | null = null;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  duration = NaN;
  paused = true;
  ended = false;
  error: { code: number } | null = null;
  private from = 0;
  private since = 0;
  private end?: ReturnType<typeof setTimeout>;
  private heard: [string, () => void][] = [];

  constructor(private web: Web) {}

  addEventListener(event: string, heard: () => void) {
    this.heard.push([event, heard]);
  }
  private tell(event: string) {
    for (const [name, heard] of this.heard) if (name === event) heard();
  }
  get currentTime() {
    return this.paused ? this.from : Math.min(this.duration, this.from + seconds() - this.since);
  }
  set currentTime(to: number) {
    this.from = to;
    this.since = seconds();
    this.ended = false;
    this.foresee();
  }
  private foresee() {
    clearTimeout(this.end);
    if (this.paused) return;
    this.end = setTimeout(() => {
      this.from = this.duration;
      this.paused = this.ended = true;
      this.tell("ended");
    }, (this.duration - this.from) * 1000);
  }
  load() {
    clearTimeout(this.end);
    this.from = 0;
    this.paused = true;
    this.ended = false;
    this.error = null;
    this.duration = NaN;
    const { src } = this;
    if (!src) return;
    this.web.asked.push(src);
    this.tell("loadstart");
    setTimeout(() => {
      if (src !== this.src) return;
      if (this.web.broken(src)) {
        this.error = { code: 4 };
        return this.tell("error");
      }
      this.duration = this.web.length;
      this.tell("loadedmetadata");
      this.tell("canplay");
      if (!this.paused) this.start();
    }, 5);
  }
  private start() {
    this.since = seconds();
    this.foresee();
    this.tell("playing");
  }
  play() {
    if (!this.web.clicked) return Promise.reject({ name: "NotAllowedError" });
    if (this.paused) {
      this.paused = false;
      this.since = seconds();
      if (this.duration) this.start();
    }
    return Promise.resolve();
  }
  pause() {
    this.from = this.duration ? this.currentTime : this.from;
    this.paused = true;
    clearTimeout(this.end);
  }
  removeAttribute() {
    this.src = "";
  }
}

/** A page with a browser's rules, and what the engine told the app. */
class Web {
  length = 1;
  clicked = true;
  asked: string[] = [];
  told: string[] = [];
  broken = (_src: string) => false;
  state: "refused" | "away" = "refused";
  private gestures: (() => boolean)[] = [];
  readonly engine: BrowserAudio;

  constructor(joins: boolean) {
    const make = node as unknown as () => never;
    const context = {
      state: "running",
      get currentTime() {
        return seconds();
      },
      sampleRate: 48000,
      destination: node(),
      resume: () => Promise.resolve(),
      suspend: () => Promise.resolve(),
      createGain: make,
      createDelay: make,
      createBiquadFilter: make,
      createIIRFilter: make,
      createAnalyser: make,
      createChannelSplitter: make,
      createChannelMerger: make,
      createMediaElementSource: make,
      addEventListener() {},
    } as unknown as Context;
    const page: Page = {
      context: () => context,
      media: () => new Song(this) as unknown as Media,
      gesture: (heard) => void this.gestures.push(heard),
      own: () => true,
      joins,
      look: () => Promise.resolve(this.state),
    };
    this.engine = new BrowserAudio(page);
    this.engine.listen({
      onTrack: (e) => this.told.push("track " + e.id),
      onRetired: (e) => this.told.push("retired " + e.id + (e.finished ? " finished" : "")),
      onEnd: (e) => this.told.push("end " + e.id),
      onError: (e) => this.told.push("error " + e.id),
      onPreloadFailed: (e) => this.told.push("no preload " + e.id),
    });
  }
  click() {
    this.clicked = true;
    this.gestures = this.gestures.filter((heard) => !heard());
  }
}

const song = (id: string) => ({ id, path: "/" + id }) as Parameters<BrowserAudio["play"]>[0];

for (const joins of [true, false]) {
  test(`one song follows the other and each is reported once (${joins ? "joined" : "plain"})`, async () => {
    const web = new Web(joins);
    web.engine.play(song("a"));
    web.engine.queueNext(song("b"));
    const start = Date.now();
    await until(() => web.told.includes("end b"));
    web.engine.stop();
    expect(web.told).toEqual(
      joins
        ? ["track a", "track b", "retired a finished", "retired b finished", "end b"]
        : ["track a", "retired a finished", "track b", "retired b finished", "end b"],
    );
    // Two songs of a second each, with nothing cut and no long wait.
    expect(Date.now() - start).toBeGreaterThan(1900);
    expect(Date.now() - start).toBeLessThan(2900);
  });
}

test("a pause keeps the place, and a jump moves it", async () => {
  const web = new Web(true);
  web.length = 60;
  web.engine.play(song("a"), 10);
  await until(() => web.told.includes("track a"));
  web.engine.pause();
  await wait(80);
  const { position } = web.engine.status()!;
  expect(position).toBeGreaterThanOrEqual(10);
  await wait(80);
  expect(web.engine.status()!.position).toBe(position);
  web.engine.seek(30);
  expect(web.engine.status()!.position).toBe(30);
  web.engine.resume();
  await until(() => web.engine.status()!.position > 30);
  web.engine.stop();
  expect(web.told).toEqual(["track a"]);
});

test("a page without a click waits for one", async () => {
  const web = new Web(true);
  web.clicked = false;
  web.engine.play(song("a"));
  await wait(60);
  expect(web.told).toEqual([]);
  web.click();
  await until(() => web.told.includes("track a"));
  web.engine.stop();
});

test("a song is asked for again while the server is away", async () => {
  const web = new Web(true);
  web.length = 60;
  let away = true;
  web.broken = () => away;
  web.state = "away";
  web.engine.play(song("a"));
  await wait(60);
  away = false;
  await until(() => web.told.includes("track a"));
  expect(web.asked).toEqual(["/a", "/a"]);
  web.engine.stop();
});

test("a song that the server refuses is reported, and a refused next song does not stop the music", async () => {
  const web = new Web(true);
  web.length = 60;
  web.broken = (src) => src !== "/good";
  web.engine.play(song("bad"));
  await until(() => web.told.includes("error bad"));
  web.engine.play(song("good"));
  web.engine.queueNext(song("worse"));
  await until(() => web.told.includes("no preload worse") && web.told.includes("track good"));
  expect(web.told).toEqual(
    ["error bad", "no preload worse", "track good"].sort((a, b) =>
      web.told.indexOf(a) - web.told.indexOf(b)
    ),
  );
  web.engine.stop();
});
