import {
  MediaSession as NativeSession,
  MediaSessionEvents,
  type NowPlayingInfo,
} from "heya-native";
import { cleanup, computed, effect, platform, signal, untracked } from "nsh";
import { sized, useArt } from "../api/artwork";
import { songOnAir } from "../api/onAir";
import { onAir, stationAbout } from "../components/ListeningControls";
import type { Playable } from "../library";
import {
  advance,
  audioRate,
  canAdvance,
  length,
  paused,
  playing,
  position,
  queue,
  queueIndex,
  radioStreams,
  rate,
  repeat,
  seek,
  skipBy,
  spoken,
  stop,
  togglePause,
  videoTransport,
} from "../store";

type Snapshot = Omit<NowPlayingInfo, "position">;
type Command = "play" | "pause" | "toggle" | "stop" | "next" | "previous" | "seek" | "skip";

function sendCommand(command: Command, seconds = 0) {
  const item = playing();
  if (!item) return;
  switch (command) {
    case "play":
      if (paused()) togglePause();
      break;
    case "pause":
      if (!paused()) togglePause();
      break;
    case "toggle":
      togglePause();
      break;
    case "stop":
      stop();
      break;
    case "next":
      advance(1);
      break;
    case "previous":
      advance(-1);
      break;
    case "seek":
      if (!item.live && Number.isFinite(seconds)) seek(seconds);
      break;
    case "skip":
      if (!item.live && (item.video || spoken(item)) && Number.isFinite(seconds)) skipBy(seconds);
      break;
  }
}

// NSH apps compile without lib.dom. Use only the subset supported by this bridge.
type Action =
  | "play"
  | "pause"
  | "stop"
  | "nexttrack"
  | "previoustrack"
  | "seekto"
  | "seekforward"
  | "seekbackward";
type ActionHandler = (details: { seekTime?: number }) => void;
interface BrowserMetadata {
  title: string;
  artist: string;
  album: string;
  artwork: { src: string }[];
}
interface BrowserSession {
  metadata: BrowserMetadata | null;
  playbackState: "none" | "playing" | "paused";
  setActionHandler(action: Action, handler: ActionHandler | null): void;
  setPositionState?(state?: { duration: number; position: number; playbackRate: number }): void;
}

const browserHandlers: Record<Action, ActionHandler> = {
  play: () => sendCommand("play"),
  pause: () => sendCommand("pause"),
  stop: () => sendCommand("stop"),
  nexttrack: () => sendCommand("next"),
  previoustrack: () => sendCommand("previous"),
  seekto: ({ seekTime }) => {
    if (seekTime != null) sendCommand("seek", seekTime);
  },
  seekforward: () => sendCommand("skip", 10),
  seekbackward: () => sendCommand("skip", -10),
};

function browserPublisher() {
  const { navigator, MediaMetadata } = globalThis as {
    navigator?: { mediaSession?: BrowserSession };
    MediaMetadata?: new (init: BrowserMetadata) => BrowserMetadata;
  };
  const session = navigator?.mediaSession;
  if (!session) return;
  const enabled = new Set<Action>();
  let last: NowPlayingInfo | null = null;
  return (info: NowPlayingInfo | null) => {
    if (
      info?.title !== last?.title || info?.artist !== last?.artist ||
      info?.album !== last?.album || info?.artwork !== last?.artwork
    ) {
      session.metadata = info && MediaMetadata
        ? new MediaMetadata({
          title: info.title,
          artist: info.artist,
          album: info.album,
          artwork: info.artwork ? [{ src: info.artwork }] : [],
        })
        : null;
    }
    if (!info || !last || info.paused !== last.paused) {
      session.playbackState = info ? (info.paused ? "paused" : "playing") : "none";
    }
    const actions: Record<Action, boolean> = {
      play: !!info,
      pause: !!info,
      stop: !!info,
      nexttrack: !!info?.next,
      previoustrack: !!info?.previous,
      seekto: !!info?.duration,
      seekforward: !!info?.skip,
      seekbackward: !!info?.skip,
    };
    for (const action of Object.keys(actions) as Action[]) {
      const on = actions[action];
      if (enabled.has(action) === on) continue;
      try {
        session.setActionHandler(action, on ? browserHandlers[action] : null);
      } catch { /* Browsers support different action subsets. */ }
      if (on) enabled.add(action);
      else enabled.delete(action);
    }
    if (info?.duration) {
      session.setPositionState?.({
        duration: info.duration,
        position: info.position,
        playbackRate: info.rate,
      });
    } else if (last?.duration) session.setPositionState?.();
    last = info;
  };
}

const artworkLimit = 1024 * 1024;

const broadcast = computed(() => {
  const station = playing()?.station;
  if (station?.playlist?.length && !(station.stream && radioStreams())) {
    return onAir(station, position())?.track;
  }
  return songOnAir(station);
});
/** The playing item's title and the two lines below it. */
export function nowLines(item: Playable) {
  const series = item.video?.kind !== "movie" ? item.video : undefined;
  const season = series?.seasons.find((s) => s.episodes.some((e) => e.id === item.episode?.id));
  const airing = broadcast();
  // The line that the player bar shows below the title: a podcast's show, and for a station
  // without a song what it is, so that its name does not stand twice.
  const artist = series?.title ?? item.artist?.title ?? item.podcast?.title ??
    item.audiobook?.author ??
    (airing
      ? airing.artist || (item.station?.title ?? "")
      : item.station
      ? stationAbout(item.station)
      : "");
  const album = item.album?.title ??
    (season ? season.title || `Season ${season.number}` : undefined) ??
    item.episode?.server?.parent_title ?? item.podcast?.title ?? item.audiobook?.title ??
    item.station?.title ?? "";
  return {
    title: item.episode?.title || airing?.title || item.title,
    artist,
    // A podcast's show is the line above already.
    album: item.podcast && album === artist ? "" : album,
  };
}

/** Publishes what the shared transport plays and receives system media keys. */
export function MediaSession() {
  const os = platform.os;
  if (os !== "web" && os !== "macos" && os !== "windows" && os !== "linux") return null;
  const publish = os === "web"
    ? browserPublisher()
    : (info: NowPlayingInfo | null) => NativeSession.update(info);
  if (!publish) return null;

  const art = useArt(() => sized(playing()?.image, 240));
  const artworkSource = computed(() => {
    const image = art();
    return typeof image === "string" ? image : image?.url;
  });
  const browserArtwork = signal<{ source: string; url: string }>();
  const artwork = computed(() => {
    const source = artworkSource();
    if (os !== "web" || !source?.startsWith("asset:")) return source;
    const image = browserArtwork();
    return image?.source === source ? image.url : undefined;
  });
  effect(() => {
    const source = artworkSource();
    if (!source) return;
    const browserAsset = os === "web" && source.startsWith("asset:");
    const nativeArt = os !== "web" && (
      /^(asset:|blob:|data:)/.test(source) || os === "macos" && /^https?:\/\//i.test(source)
    );
    if (!browserAsset && !nativeArt) return;
    const abort = new AbortController();
    let url: string | undefined;
    void (async () => {
      const response = await fetch(source, { signal: abort.signal });
      if (!response.ok || Number(response.headers.get("content-length")) > artworkLimit) return;
      const blob = await response.blob();
      if (abort.signal.aborted || blob.size > artworkLimit) return;
      if (browserAsset) {
        url = URL.createObjectURL(blob);
        browserArtwork.set({ source, url });
      } else {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (!abort.signal.aborted) NativeSession.setArtwork(source, bytes);
      }
    })().catch(() => {/* Keep metadata available if the image cannot be read. */});
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  });

  const snapshot = computed<Snapshot | null>(() => {
    const item = playing();
    if (!item) return null;
    const video = !!(item.video || item.serverVideo);
    const duration = item.live ? 0 : length();
    const canSeek = Number.isFinite(duration) && duration > 0;
    const items = queue();
    const index = queueIndex();
    const wraps = repeat() === "all" && items.length > 1;
    const speed = video
      ? videoTransport()?.rate() ?? 1
      : spoken(item)
      ? rate()
      : item.live
      ? 1
      : audioRate();
    return {
      id: item.id,
      ...nowLines(item),
      artwork: artwork(),
      duration: canSeek ? duration : undefined,
      rate: Number.isFinite(speed) && speed > 0 ? speed : 1,
      paused: paused(),
      live: !!item.live,
      video,
      next: item.serverAudio ? canAdvance(1) : !!items[index + 1] || wraps,
      previous: item.serverAudio ? canAdvance(-1) : !!items[index - 1] || wraps,
      skip: canSeek && (video || spoken(item)),
    };
  });

  let current: Snapshot | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sentAt = 0;
  let sentPosition = 0;
  const elapsed = (info: Snapshot) =>
    info.duration ? Math.max(0, Math.min(info.duration, position() || 0)) : 0;
  const send = (info: Snapshot) => {
    sentAt = Date.now();
    sentPosition = untracked(() => elapsed(info));
    publish({ ...info, position: sentPosition });
  };
  effect(() => {
    const info = snapshot();
    clearTimeout(timer);
    timer = undefined;
    if (info) send(info);
    else if (current) publish(null);
    current = info;
  });
  // The host interpolates from the last sample. Publish state changes immediately and coalesce position changes.
  effect(() => {
    const info = snapshot();
    if (!info?.duration || elapsed(info) === sentPosition || timer !== undefined) return;
    const delay = 1000 - (Date.now() - sentAt);
    if (delay <= 0) send(info);
    else {timer = setTimeout(() => {
        timer = undefined;
        if (current) send(current);
      }, delay);}
  });
  cleanup(() => {
    clearTimeout(timer);
    if (current) publish(null);
  });

  if (os === "web") return null;
  return (
    <MediaSessionEvents
      onPlay={() => sendCommand("play")}
      onPause={() => sendCommand("pause")}
      onToggle={() => sendCommand("toggle")}
      onStop={() => sendCommand("stop")}
      onNext={() => sendCommand("next")}
      onPrevious={() => sendCommand("previous")}
      onSeek={(event) => sendCommand("seek", event.seconds)}
      onSkip={(event) => sendCommand("skip", event.seconds)}
    />
  );
}
