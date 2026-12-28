// The audio engine of this device: the app's own one, or the browser's.
// Everything that plays or draws music takes `Audio` and `AudioEvents` from here.
import { Audio as AppAudio, AudioEvents as AppEvents } from "heya-native";
import { cleanup } from "nsh";
import { pageWindow } from "../api/page";
import {
  BrowserAudio,
  browserOutput,
  type EngineEvents,
  type Media,
  type Page,
} from "./browserAudio";

type Engine = typeof AppAudio;

type MakeContext = new (options?: { latencyHint: string }) => ReturnType<Page["context"]>;

const gestures = ["pointerup", "touchend", "click", "keydown"];

function browserEngine(): BrowserAudio | undefined {
  const window = pageWindow<
    {
      AudioContext: MakeContext;
      webkitAudioContext: MakeContext;
      navigator: { vendor?: string; audioSession?: { type: string } };
    }
  >();
  const Context = window?.AudioContext ?? window?.webkitAudioContext;
  if (!window?.document || typeof Context !== "function") return;
  // An iPhone then plays on with the screen locked, and with its silent switch on.
  const session = window.navigator?.audioSession;
  if (session) session.type = "playback";
  return new BrowserAudio({
    context: () => new Context({ latencyHint: "playback" }),
    media: () => window.document!.createElement("audio") as Media,
    gesture(heard) {
      const options = { capture: true, passive: true };
      const listen = () => {
        if (!heard()) return;
        for (const event of gestures) window.removeEventListener(event, listen, options);
      };
      for (const event of gestures) window.addEventListener(event, listen, options);
    },
    // Safari's sound breaks up while two elements start and play side by side.
    joins: !/Apple/.test(window.navigator?.vendor ?? ""),
    own: (url) => new URL(url, window.location.href).origin === window.location.origin,
    async look(url) {
      try {
        const reply = await fetch(url, { headers: { Range: "bytes=0-0" } });
        await reply.body?.cancel();
        return reply.ok ? "ok" : reply.status >= 500 ? "away" : "refused";
      } catch {
        return "away";
      }
    },
  });
}

const browser = browserEngine();

/** Music plays with the browser's own means. */
export const inBrowser = !!browser;

function browserAudio(engine: BrowserAudio): Engine {
  return {
    available: () => true,
    unavailableReason: () => null,
    play: (track, start) => engine.play(track, start ?? 0),
    queueNext: (track) => engine.queueNext(track),
    pause: () => engine.pause(),
    resume: () => engine.resume(),
    startAt: (time) => engine.startAt(time),
    seek: (seconds) => engine.seek(seconds),
    stop: () => engine.stop(),
    setVolume: (volume) => engine.setVolume(volume),
    setRate: (rate) => engine.setRate(rate),
    setEqualizer: (gains, on) => engine.setEqualizer(gains, on),
    outputDevice: () => browserOutput,
    setDeviceEqualizers: (tone, profiles) => engine.setDeviceEqualizers(tone, profiles),
    // The browser has no means of its own for it, and the setting is not shown there.
    setBass: () => {},
    setNormalization: (on) => engine.setNormalization(on),
    setCrossfeed: (on) => engine.setCrossfeed(on),
    setTrackGain: (id, gainDb) => engine.setTrackGain(id, gainDb),
    // Songs are not mixed on their beats in the browser.
    setTrackBeats: () => {},
    setCrossfade: (seconds, sameAlbum, ramp) =>
      engine.setCrossfade(seconds, sameAlbum ?? false, ramp ?? false),
    status: () => engine.status(),
    spectrum: (bands) => engine.spectrum(bands),
    scope: (points) => engine.scope(points),
    levels: () => engine.levels(),
    // The browser decides by itself, and does not say what.
    facts: () => null,
    milkdropPresets: () => [],
  };
}

export const Audio: Engine = browser ? browserAudio(browser) : AppAudio;

/** Reports what the engine does while it is mounted. It shows nothing. */
export const AudioEvents: (props: EngineEvents) => ReturnType<typeof AppEvents> = browser
  ? (props) => {
    cleanup(browser.listen(props));
    return <></>;
  }
  : AppEvents as unknown as (props: EngineEvents) => ReturnType<typeof AppEvents>;
