// A local trailer over the banner's artwork. It starts after a moment, without
// sound, and never counts as a play. Something in front of Home only pauses it.
import { Surface } from "../player/surfaces";
import {
  cleanup,
  computed,
  effect,
  type JSX,
  lifecycle,
  signal,
  untracked,
  Video as WebVideo,
  View,
  windowSize,
} from "nsh";
import { t } from "../i18n";
import { Video, VideoEvents } from "heya-native";
import { request, way } from "../api/client";
import type { Schema } from "../api/client";
import { bannerTrailer, paused as mainPaused, playing, volume } from "../store";
import { fill, reduceMotion, width } from "../theme";
import { Circle } from "./Controls";
import { overlayShown } from "./Escape";

/** Time to read the title before its picture moves. */
const DELAY = 4000;
const FADE = 600;
/** A trailer that shows no new picture for so long has failed. */
const PATIENCE = 12_000;
const RETRY = 4000;
/** Somebody who comes back to Home soon sees the trailer go on. */
const REMEMBER = 10 * 60_000;

/** One try to play one trailer. What it still sends after its end changes nothing. */
interface Run {
  key: number;
  id: string;
  url: string;
  /** The ticket's own address, to give it back. */
  ticket: string;
  from: number;
  ended: boolean;
}
type Stage = "coming" | "playing" | "over";
/** What the banner on screen does, for the button in its corner. Nothing without a trailer. */
const banner = signal<{ stage: () => Stage | undefined; start: () => void } | null>(null);
const stage = computed(() => banner()?.stage());
const muted = signal(true);
/** One sound at a time: music that starts silences the trailer. */
const silent = computed(() => muted() || !!playing() && !mainPaused());
let keys = 0;
let last: { id: string; at: number; when: number } | undefined;

/** Ends the ticket of a trailer that has stopped. */
function release(id: string, address: string) {
  const ticket = new URL(address, "http://local").searchParams.get("ticket");
  if (ticket) {
    void request("DELETE", "/v1/files/{id}/ticket", { path: { id }, query: { ticket } })
      .catch(() => {});
  }
}

export function BannerTrailer(
  p: {
    trailer?: Schema["Trailer"] | null;
    /** The page is scrolled, so somebody looks at something else. */
    hidden?: boolean;
    /** What plays it. A test hands in its own. */
    player?: (parts: Trailer) => JSX.Element;
  },
) {
  const run = signal<Run | null>(null);
  /** The run whose picture moves. */
  const moving = signal(0);
  const wanted = computed(() => bannerTrailer() && !reduceMotion() ? p.trailer?.id : undefined);
  /** A new number for each title that comes, also one that comes back. */
  let visits = 0;
  const visit = computed(() => (wanted(), ++visits));
  /** The visit whose trailer is through, or did not play. */
  const over = signal(0);
  const clear = computed(() => !overlayShown() && !p.hidden && lifecycle() !== "background");
  /** Whether the trailer itself is on screen. Behind something else the title's picture is. */
  const visible = computed(() => !!run() && moving() === run()!.key && clear());

  const drop = (it: Run) => {
    if (untracked(run) === it) run.set(null);
    release(it.id, it.ticket);
  };
  /** The picture of the title comes back softly, and then the trailer goes. */
  const end = (it: Run) => {
    if (it.ended) return;
    it.ended = true;
    moving.set(0);
    muted.set(true);
    setTimeout(() => drop(it), FADE);
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let turn = 0;
  let tries = 0;
  /** Somebody pressed the button, so nothing waits. */
  let soon = false;
  /** Counts up to look again whether a trailer should start. */
  const again = signal(0);
  const fail = (why: string) => {
    const more = ++tries < 2;
    console.warn(`The trailer in the banner stopped: ${why}.${more ? " One more try." : ""}`);
    if (!more) over.set(untracked(visit));
    again.update((n) => n + 1);
  };
  const begin = (id: string) => {
    const mine = ++turn;
    request("POST", "/v1/files/{id}/ticket", { path: { id } }).then((ticket) => {
      if (mine !== turn) return release(id, ticket.url);
      const before = untracked(run);
      if (before) drop(before);
      const from = last?.id === id && Date.now() - last.when < REMEMBER ? last.at : 0;
      run.set({
        key: ++keys,
        id,
        url: untracked(way) + ticket.url,
        ticket: ticket.url,
        from,
        ended: false,
      });
    }, (e) => {
      if (mine === turn) fail("no-ticket: " + String((e as Error)?.message ?? e));
    });
  };
  // Another title, or leaving Home, ends the trailer.
  effect(() => {
    visit();
    tries = 0;
    return () => {
      const now = untracked(run);
      if (now) end(now);
    };
  });
  // Until it plays, something in front of Home starts the wait again.
  effect(() => {
    again();
    const id = wanted();
    if (!id || !clear() || over() === visit() || run()) return;
    timer = setTimeout(() => begin(id), soon ? 0 : tries ? RETRY : DELAY);
    soon = false;
    return () => {
      turn++;
      clearTimeout(timer);
    };
  });

  const own = {
    stage: (): Stage | undefined =>
      !wanted() ? undefined : visible() ? "playing" : over() === visit() ? "over" : "coming",
    start: () => {
      if (untracked(run)) return;
      tries = 0;
      soon = true;
      over.set(0);
      again.update((n) => n + 1);
    },
  };
  untracked(() => banner.set(own));
  cleanup(() => {
    if (untracked(banner) === own) banner.set(null);
  });

  // Wider than the banner, and moved up: many trailers have black bars.
  const size = () => {
    const wide = Math.max(width() * 1.2, windowSize().height * 0.8 * 16 / 9);
    const high = wide * 9 / 16;
    return { width: wide, height: high, left: (width() - wide) / 2, top: -high * 0.13 };
  };
  return (
    <Each of={run() ? [run()!] : []} key={(it) => String(it.key)}>
      {(it) => {
        const mine = untracked(it);
        let quiet: ReturnType<typeof setTimeout> | undefined;
        // It counts only while the trailer should move.
        const watch = () => {
          clearTimeout(quiet);
          if (!mine.ended && untracked(clear)) {
            quiet = setTimeout(() => stop("no-picture"), PATIENCE);
          }
        };
        const stop = (why?: string) => {
          if (mine.ended) return;
          clearTimeout(quiet);
          end(mine);
          if (why) return fail(why);
          last = undefined;
          over.set(untracked(visit));
        };
        effect(() => {
          clear();
          watch();
        });
        cleanup(() => clearTimeout(quiet));
        const parts: Trailer = {
          url: mine.url,
          from: mine.from,
          still: () => !clear(),
          at: (seconds) => {
            if (mine.ended) return;
            watch();
            if (seconds <= mine.from) return;
            last = { id: mine.id, at: seconds, when: Date.now() };
            if (untracked(moving) !== mine.key) moving.set(mine.key);
          },
          over: () => stop(),
          failed: stop,
        };
        return (
          <View
            testID="banner-trailer"
            style={[fill, {
              overflow: "hidden",
              opacity: moving() === mine.key && clear() ? 1 : 0,
              transitionProperty: "opacity",
              transitionDuration: FADE,
            }]}
          >
            <View style={{ position: "absolute", ...size() }}>
              {p.player
                ? p.player(parts)
                : Video.available()
                ? <NativeTrailer {...parts} />
                : <BrowserTrailer {...parts} />}
            </View>
          </View>
        );
      }}
    </Each>
  );
}

export interface Trailer {
  url: string;
  /** Where it goes on, in seconds. */
  from: number;
  still: () => boolean;
  at: (seconds: number) => void;
  over: () => void;
  failed: (why: string) => void;
}

function NativeTrailer(p: Trailer) {
  const id = Video.create();
  if (id == null) {
    queueMicrotask(() => p.failed("no-player"));
    return null;
  }
  cleanup(() => Video.dispose(id));
  Video.setMuted(id, true);
  untracked(() => Video.load(id, p.url, p.from));
  effect(() => {
    if (p.still()) Video.pause(id);
    else Video.play(id);
  });
  effect(() => Video.setMuted(id, silent()));
  effect(() => Video.setVolume(id, volume()));
  // Time goes on also where no picture reaches the screen, so only drawn pictures count.
  let drawn = 0;
  const time = (seconds: number) => {
    const now = Video.stats(id)?.renderedFrames ?? 0;
    if (now <= drawn) return;
    drawn = now;
    p.at(seconds);
  };
  return (
    <>
      <Surface session={id} style={fill} />
      <VideoEvents
        session={id}
        onTime={(e) => time(e.seconds)}
        onEnd={() => p.over()}
        onError={(e) => p.failed(e.message)}
      />
    </>
  );
}

function BrowserTrailer(p: Trailer) {
  return (
    <WebVideo
      style={[fill, { objectFit: "cover" }]}
      src={p.url}
      paused={p.still()}
      muted={silent()}
      volume={volume()}
      progressUpdateInterval={250}
      onProgress={(e) => p.at(e.currentTime)}
      onEnd={() => p.over()}
      onError={() => p.failed("refused-by-browser")}
    />
  );
}

/** Says that a trailer is coming, and then turns its sound on and off. Music pauses for it. */
export function TrailerSound() {
  const plays = computed(() => stage() === "playing");
  const some = computed(() => !!stage());
  return (
    <>
      {!some() ? null : plays()
        ? (
          <Circle
            id="trailer-sound"
            label={silent() ? t("Turn the trailer's sound on") : t("Turn the trailer's sound off")}
            icon={silent() ? "mute" : "volume"}
            filled
            press={() => {
              const on = untracked(silent);
              if (on && untracked(playing)) mainPaused.set(true);
              muted.set(!on);
            }}
          />
        )
        : (
          <Circle
            id="trailer-start"
            label={t("Play the trailer now")}
            icon="movie"
            filled
            press={() => untracked(banner)?.start()}
          />
        )}
    </>
  );
}
