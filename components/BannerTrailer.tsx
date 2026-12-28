// A local trailer over the banner's artwork. It starts after a moment, without
// sound, and never counts as a play.
import { Surface } from "../player/surfaces";
import {
  cleanup,
  computed,
  effect,
  lifecycle,
  signal,
  untracked,
  Video as WebVideo,
  View,
  windowSize,
} from "nsh";
import { t } from "../i18n";
import { Power, Video, VideoEvents } from "heya-native";
import { request, way } from "../api/client";
import type { Schema } from "../api/client";
import { bannerTrailer, expanded, paused as mainPaused, playing, volume } from "../store";
import { fill, reduceMotion, width } from "../theme";
import { Circle } from "./Controls";
import { overlayShown } from "./Escape";

/** Time to read the title before its picture moves. */
const DELAY = 4000;
const FADE = 600;
const running = signal(false);
const muted = signal(true);
/** One sound at a time: music that starts silences the trailer. */
const silent = computed(() => muted() || !!playing() && !mainPaused());

interface Trailer {
  url: string;
  still: () => boolean;
  started: () => void;
  over: () => void;
}

/** What moves only for looks waits while the computer runs on its battery. */
const onBattery = () => {
  try {
    return Power.onBattery();
  } catch {
    return false;
  }
};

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
  },
) {
  const url = signal("");
  const visible = signal(false);
  const wanted = computed(() =>
    bannerTrailer() && !reduceMotion() && !expanded() && !overlayShown() && !p.hidden
      ? p.trailer?.id
      : undefined
  );
  // The picture of the title comes back softly, and then the trailer goes.
  let held: { id: string; url: string } | undefined;
  const drop = () => {
    url.set("");
    if (held) release(held.id, held.url);
    held = undefined;
  };
  const over = () => {
    if (!held) return;
    visible.set(false);
    running.set(false);
    muted.set(true);
    setTimeout(drop, FADE);
  };
  effect(() => {
    const id = wanted();
    if (!id) return;
    let open = true;
    const timer = setTimeout(() => {
      if (onBattery()) return;
      void request("POST", "/v1/files/{id}/ticket", { path: { id } }).then((ticket) => {
        if (!open) return release(id, ticket.url);
        held = { id, url: ticket.url };
        muted.set(true);
        url.set(untracked(way) + ticket.url);
      }, () => {});
    }, DELAY);
    return () => {
      open = false;
      clearTimeout(timer);
      over();
    };
  });
  const still = () => lifecycle() === "background";
  const started = () => {
    visible.set(true);
    running.set(true);
  };
  // Wider than the banner, and moved up: many trailers have black bars.
  const size = () => {
    const wide = Math.max(width() * 1.2, windowSize().height * 0.8 * 16 / 9);
    const high = wide * 9 / 16;
    return { width: wide, height: high, left: (width() - wide) / 2, top: -high * 0.13 };
  };
  return (
    <>
      {url()
        ? (
          <View
            testID="banner-trailer"
            style={[fill, {
              overflow: "hidden",
              opacity: visible() ? 1 : 0,
              transitionProperty: "opacity",
              transitionDuration: FADE,
            }]}
          >
            <View style={{ position: "absolute", ...size() }}>
              {Video.available()
                ? <NativeTrailer url={url()} still={still} started={started} over={over} />
                : <BrowserTrailer url={url()} still={still} started={started} over={over} />}
            </View>
          </View>
        )
        : null}
    </>
  );
}

function NativeTrailer(p: Trailer) {
  const id = Video.create();
  if (id == null) {
    queueMicrotask(p.over);
    return null;
  }
  cleanup(() => Video.dispose(id));
  Video.setMuted(id, true);
  Video.load(id, untracked(() => p.url), 0);
  effect(() => {
    if (p.still()) Video.pause(id);
    else Video.play(id);
  });
  effect(() => Video.setMuted(id, silent()));
  effect(() => Video.setVolume(id, volume()));
  return (
    <>
      <Surface session={id} style={fill} />
      <VideoEvents
        session={id}
        onTime={(e) => {
          if (e.seconds > 0 && !untracked(running)) p.started();
        }}
        onEnd={p.over}
        onError={p.over}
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
      onProgress={(e) => {
        if (e.currentTime > 0 && !untracked(running)) p.started();
      }}
      onEnd={p.over}
      onError={p.over}
    />
  );
}

/** Turns the sound of the banner's trailer on and off. Music pauses for it. */
export function TrailerSound() {
  return (
    <>
      {running()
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
        : null}
    </>
  );
}
