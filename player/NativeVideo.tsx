import {
  cleanup,
  computed,
  effect,
  gpuView,
  Image,
  lifecycle,
  nativeComponent,
  platform,
  type Signal,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { currentWindow, isAvailable } from "nsh/desktop";
import { Slider } from "nsh/base";
import { Video, type VideoChapter, VideoEvents, type VideoTrack } from "heya-native";
import { languageName, time } from "../library";
import {
  advance,
  partyControls,
  paused,
  playing,
  position,
  queue,
  queueIndex,
  repeat,
  savePosition,
  volume,
} from "../store";
import { readSeekFrame, sessionVersion } from "../api/client";
import type { PlaySource, ServerPlayback } from "../api/library";
import { channelName, discardNext, reachedEnd } from "../api/play";
import { fill, ink, row, thumbRing, type } from "../theme";
import type { RendererStats } from "./Stats";

// The native player: a libmpv session (ext/heya-native/src/video*) that
// plays a server stream or sample, drawn into a GPU view under the
// player's controls. The store keeps the transport state; mpv reports the
// position, duration, pauses, tracks and the end.

/** The GPU view that shows a session's frames. */
const Surface = gpuView<{ session: number }>("heya-native/video", { props: ["session"] });
const EdrSurface = nativeComponent<{ session: number }>("heya-native/edr", { props: ["session"] });

export interface NativeSession {
  remote?: ServerPlayback;
  id: number;
  path: string;
  generation: number;
  playbackId?: string;
  duration: Signal<number>;
  tracks: Signal<VideoTrack[]>;
  chapters: Signal<VideoChapter[]>;
  buffering: Signal<boolean>;
  /** From a load until its first picture. */
  opening: Signal<boolean>;
  /** A jump is on its way and takes long enough to say so. */
  jumping: Signal<boolean>;
  jump?: { target: number; asked: number; timer: ReturnType<typeof setTimeout> };
  /** The saved place of a film that may resume a little before it. */
  resumed?: number;
  /** Where the present load was asked to start, in seconds. */
  start: number;
  error: Signal<string>;
  muted: Signal<boolean>;
  liveStats: Signal<RendererStats | null>;
  /** null enables automatic quality selection. */
  rendition: Signal<number | null>;
  preferredHeight?: number;
}

/**
 * Starts a native session for the mounted player and ends it with the
 * player. Only the offline library needs a local sample file.
 */
export function nativeSession(remote?: ServerPlayback): NativeSession | null {
  if (!Video.available()) return null;
  const path = remote ? untracked(remote.source).url : Video.samplePath();
  if (!path) return null;
  const id = Video.create();
  if (id == null) return null;
  const liveStats = signal<RendererStats | null>(null);
  const sampleStats = () => {
    if (!remote?.qualitySwitch?.()) liveStats.set(Video.stats(id));
  };
  const timer = setInterval(sampleStats, 500);
  cleanup(() => {
    clearInterval(timer);
    clearTimeout(session.jump?.timer);
    Video.dispose(id);
  });
  const session: NativeSession = {
    id,
    remote,
    path,
    generation: 0,
    duration: signal(remote ? untracked(remote.source).duration : 0),
    tracks: signal<VideoTrack[]>([]),
    chapters: signal<VideoChapter[]>([]),
    buffering: signal(false),
    opening: signal(true),
    jumping: signal(false),
    start: 0,
    error: signal(""),
    muted: signal(false),
    liveStats,
    rendition: signal<number | null>(null),
  };
  return session;
}

/** The film on the screen, for a party that runs it. */
export const filmSession = signal<NativeSession | null>(null);

function load(
  s: NativeSession,
  start: number,
  remote: PlaySource | undefined = s.remote && untracked(s.remote.source),
  near = false,
) {
  // A direct file selects the server's streams by FFprobe index.
  const direct = remote?.playback.plan.action === "direct";
  if (remote) s.generation++;
  s.opening.set(true);
  s.start = start;
  landed(s);
  s.playbackId = remote?.playback.id;
  Video.load(
    s.id,
    remote?.url ?? s.path,
    start,
    remote && {
      generation: s.generation,
      duration: remote.duration,
      audioStream: direct ? remote.playback.plan.audio : undefined,
      subtitleStream: direct ? remote.playback.plan.subtitle : undefined,
      subtitleUrl: remote.subtitleUrl,
      styledSubtitleUrl: remote.styled?.url,
      subtitleFontsUrl: remote.styled?.fontsUrl,
      subtitleTitle: remote.subtitleTitle || trackLanguage(remote.subtitleLanguage) || "Subtitles",
      subtitleLanguage: remote.subtitleLanguage,
      renditions: remote.renditions.map(({ url, kbps }) => ({ url, kbps })),
      rendition: untracked(s.rendition),
    },
    near,
  );
}

/** Select a quality from the source's renditions or pass null for automatic. */
export function setNativeRendition(s: NativeSession, rendition: number | null) {
  const renditions = s.remote ? untracked(s.remote.source).renditions : [];
  if (!renditions.length || (rendition !== null && !renditions[rendition])) return;
  if (s.remote) discardNext(untracked(s.remote.source).playback.id);
  s.preferredHeight = rendition === null ? undefined : renditions[rendition].height;
  s.rendition.set(rendition);
  Video.setRendition(s.id, rendition);
}

/** Plays the current source, from its saved position, and follows the transport. */
export function followStore(s: NativeSession) {
  // A few seconds seen again after a break are better than a long wait. Later loads,
  // such as after a lost connection, go on at the exact place.
  s.resumed = untracked(position);
  load(s, s.resumed, undefined, true);
  // The next part, a renewed ticket or other tracks load into the same
  // session, so the picture stays up between them.
  if (s.remote) {
    const remote = s.remote;
    let shown = untracked(remote.source);
    let staged = false;
    effect(() => {
      const accepted = remote.source();
      const candidate = remote.qualitySwitch?.()?.candidate;
      const next = candidate ?? accepted;
      if (next === shown) return;
      const previous = shown;
      const completing = staged && !candidate;
      const restoring = completing && previous.playback.id !== next.playback.id;
      shown = next;
      staged = !!candidate;
      untracked(() => {
        if (next.playback.id === previous.playback.id && next.url === previous.url) {
          if (completing) {
            position.set(next.start);
            s.liveStats.set(null);
          }
          const plan = next.playback.plan;
          if (plan.audio !== previous.playback.plan.audio) Video.setAudioTrack(s.id, plan.audio);
          if (plan.subtitle !== previous.playback.plan.subtitle) {
            Video.setSubtitleTrack(s.id, plan.subtitle);
          }
          return;
        }
        const height = s.preferredHeight;
        const match = height == null ? -1 : next.renditions.findIndex((r) => r.height <= height);
        s.rendition.set(
          height == null || !next.renditions.length
            ? null
            : match < 0
            ? next.renditions.length - 1
            : match,
        );
        const start = restoring ? position() : next.start;
        if (!candidate) {
          s.duration.set(next.duration);
          position.set(start);
          s.liveStats.set(null);
        }
        s.error.set("");
        if (next.item.id !== previous.item.id || next.part_index !== previous.part_index) {
          s.resumed = undefined;
        }
        load(s, start, next);
      });
    });
  }
  filmSession.set(s);
  cleanup(() => {
    if (untracked(filmSession) === s) filmSession.set(null);
  });
  effect(() => {
    // A party starts and pauses for everybody at a set time.
    if (partyControls()) return;
    const switching = s.remote?.qualitySwitch?.();
    if (paused() || switching) Video.pause(s.id);
    else Video.play(s.id);
  });
  effect(() => Video.setVolume(s.id, volume()));
  effect(() => Video.setMuted(s.id, s.muted()));
}

/** Loads the current source again from the store's position, after a failure. */
export function retry(s: NativeSession) {
  if (s.remote) return void s.remote.restartAt(position());
  s.error.set("");
  load(s, position());
}

/** Time and EOF can already be in the bridge queue when a new URL is loaded. */
export function currentVideoLoad(
  s: Pick<NativeSession, "generation" | "playbackId" | "remote">,
  generation: number,
) {
  return generation === s.generation &&
    s.playbackId === (s.remote && untracked(s.remote.source).playback.id);
}

/** The picture after a jump is there, or the jump no longer matters. */
function landed(s: NativeSession) {
  clearTimeout(s.jump?.timer);
  s.jump = undefined;
  s.jumping.set(false);
}

/** Moves the session to `seconds`, within the file. */
export function seekNative(s: NativeSession, seconds: number, near = false) {
  if (s.remote?.qualitySwitch?.()) return;
  if (s.remote) discardNext(untracked(s.remote.source).playback.id);
  const duration = s.duration();
  const limit = s.remote && duration > 0 ? duration - 0.1 : duration || seconds;
  const target = Math.max(0, Math.min(limit, seconds));
  position.set(target);
  s.resumed = undefined;
  s.remote?.update(target);
  clearTimeout(s.jump?.timer);
  s.jump = { target, asked: Date.now(), timer: setTimeout(() => s.jumping.set(true), 250) };
  if (near) Video.seekNear(s.id, target);
  else Video.seek(s.id, target);
}

// Multipart playback can continue immediately. An episode waits for Up next.
function ended(s: NativeSession) {
  // The party's queue says what follows.
  if (untracked(partyControls)) return;
  if (s.remote) {
    if (!s.remote.ended()) paused.set(true);
    return;
  }
  if (repeat() === "one") {
    seekNative(s, 0);
    paused.set(false);
  } else if (!playing()?.episode && queue()[queueIndex() + 1]) advance(1);
  else {
    position.set(s.duration() || playing()?.duration || 0);
    paused.set(true);
    savePosition();
  }
}

/** The session's video under the player's controls, and its events. */
export function NativeVideo(p: { session: NativeSession }) {
  const s = p.session;
  const win = isAvailable ? currentWindow() : null;
  // Ignore focus and other window state changes while the video stays visible.
  const visible = computed(() => lifecycle() !== "background" && !win?.state()?.minimized);
  const candidateId = () => s.remote?.qualitySwitch?.()?.candidate?.playback.id;
  const readiness = {
    onReady: ({ generation }: { generation: number }) => {
      const id = candidateId();
      if (id && s.playbackId === id && s.generation === generation) s.remote?.qualityReady?.(id);
    },
  };
  return (
    <>
      {visible()
        ? (
          <View style={fill}>
            <Surface
              session={s.id}
              style={fill}
              accessible
              accessibilityLabel={"Video: " + (playing()?.title ?? "")}
            />
            {platform.os === "macos"
              ? <EdrSurface session={s.id} style={[fill, { pointerEvents: "none" }]} />
              : null}
          </View>
        )
        : null}
      <VideoEvents
        session={s.id}
        {...readiness}
        onTime={(e) => {
          if (
            !currentVideoLoad(s, e.generation) || s.remote?.qualitySwitch?.() ||
            s.remote?.seekTarget() != null || !Number.isFinite(e.seconds)
          ) return;
          // The engine can report the beginning before it reached the place that was
          // asked for. Taking it would save 0:00 over the place in the film.
          if (untracked(s.opening) && e.seconds < 1 && s.start > 10) return;
          const { jump } = s;
          if (jump) {
            // A time from before the jump would move the timeline back and forth.
            if (Date.now() - jump.asked < 500 && Math.abs(e.seconds - jump.target) > 15) return;
            landed(s);
          }
          s.opening.set(false);
          position.set(e.seconds);
          // Opening and closing a film must not move its saved place back.
          if (s.resumed === undefined || e.seconds >= s.resumed) {
            s.resumed = undefined;
            s.remote?.update(e.seconds);
          }
          if (s.error()) s.error.set("");
        }}
        onDuration={(e) =>
          s.duration.set((s.remote && untracked(s.remote.source).duration) || e.seconds)}
        onPause={(e) => {
          if (!s.remote) paused.set(e.paused);
        }}
        onBuffer={(e) => s.buffering.set(e.state.buffering)}
        onTracks={(e) => s.tracks.set(e.tracks)}
        onChapters={(e) => s.chapters.set(e.chapters)}
        onEnd={(e) => {
          const id = candidateId();
          if (id && s.playbackId === id && s.generation === e.generation) {
            s.remote?.qualityReady?.(id, "The replacement stream ended before it could play.");
            return;
          }
          if (!currentVideoLoad(s, e.generation) || s.remote?.qualitySwitch?.()) return;
          if (s.playbackId) reachedEnd(s.playbackId, s.duration());
          s.remote?.update(s.duration(), true);
          ended(s);
        }}
        onError={(e) => {
          const generation = (e as typeof e & { generation?: number }).generation;
          if (generation != null && generation !== s.generation) return;
          const id = candidateId();
          if (id && s.playbackId === id) {
            s.remote?.qualityReady?.(
              id,
              "The native player could not open the replacement stream.",
            );
            return;
          }
          if (generation != null && !currentVideoLoad(s, generation)) return;
          s.error.set(
            s.remote
              ? "The stream stopped. Check the server connection or reopen the title."
              : e.message,
          );
        }}
      />
    </>
  );
}

/**
 * The playback timeline, with chapter marks when the session reports them.
 * A part of a multipart work shows its place in the whole: `offset` is where
 * the file starts and `total` the work's length.
 */
export function VideoTimeline(p: {
  session: NativeSession | null;
  fileId?: string;
  duration: number;
  move: (seconds: number) => void;
  offset?: number;
  total?: number;
}) {
  const offset = () => p.offset ?? 0;
  const total = () => Math.max(p.total ?? p.duration, offset() + p.duration);
  const marks = () => p.session?.chapters().filter((c) => c.time > 0 && c.time < p.duration) ?? [];
  const width = signal(0);
  const pointer = signal<number>();
  const target = computed(() => {
    const x = pointer();
    if (x == null || !width() || !p.fileId || p.duration <= 0) return undefined;
    const seconds = Math.max(0, Math.min(1, x / width())) * total() - offset();
    return Math.max(0, Math.min(Math.floor(seconds), Math.ceil(p.duration) - 1));
  });
  const frame = signal<{ key: string; url: string }>();
  const key = () => `${sessionVersion()}/${p.fileId}/${target()}`;
  const image = () => frame()?.key === key() ? frame()?.url : undefined;
  effect(() => {
    const file = p.fileId;
    const at = target();
    if (!file || at == null) return;
    const request = key();
    const abort = new AbortController();
    let url: string | undefined;
    const timer = setTimeout(() => {
      void readSeekFrame(file, at * 1000, abort.signal).then((bytes) => {
        if (abort.signal.aborted) return;
        url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        frame.set({ key: request, url });
      }).catch(() => {}); // The timestamp remains useful without a frame.
    }, 140);
    return () => {
      clearTimeout(timer);
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  });
  return (
    <View style={[row, { gap: 9, flexGrow: 1, flexShrink: 1, minWidth: 0, height: 42 }]}>
      <Text style={type.time}>{time(offset() + position())}</Text>
      <View
        style={{ flex: 1, height: 40 }}
        onLayout={(e) => width.set(e.bounds.size.width)}
        onMouseMove={(e) => pointer.set(e.position.x)}
        onMouseLeave={() => pointer.set(undefined)}
      >
        <Slider
          accessibilityLabel="Playback position"
          testID="timeline"
          style={{ flex: 1, height: 40 }}
          min={0}
          max={Math.max(1, total())}
          value={Math.min(offset() + position(), Math.max(1, total()))}
          step={1}
          onChange={(e) => {
            // Seeking stays within the playing part.
            if (typeof e.value === "number") {
              p.move(
                Math.max(0, Math.min(p.duration, e.value - offset())),
              );
            }
          }}
          trackStyle={{ height: 40, justifyContent: "center" }}
          indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
          rangeStyle={{ backgroundColor: ink.accent, borderRadius: 2 }}
          thumbStyle={{ width: 12, height: 12, backgroundColor: ink.text, borderRadius: 6 }}
          thumbClass={thumbRing()}
        />
        <Each of={marks()} key={(c) => String(c.time)}>
          {(c) => (
            <View
              style={{
                pointerEvents: "none",
                position: "absolute",
                left: `${((offset() + c().time) / total()) * 100}%`,
                top: 15,
                width: 3,
                height: 10,
                marginLeft: -1,
                borderRadius: 1,
                backgroundColor: ink.text,
              }}
            />
          )}
        </Each>
        {target() != null
          ? (
            <View
              testID="seek-preview"
              style={{
                position: "absolute",
                pointerEvents: "none",
                bottom: 36,
                width: Math.min(192, width()),
                left: Math.max(0, Math.min((pointer() ?? 0) - 96, width() - 192)),
                alignItems: "center",
                backgroundColor: ink.glass,
                borderRadius: 9,
                padding: 4,
                gap: 4,
              }}
            >
              {image()
                ? (
                  <Image
                    src={image()}
                    style={{ width: "100%", height: 104, objectFit: "contain" }}
                  />
                )
                : null}
              <Text style={type.time}>{time(offset() + (target() ?? 0))}</Text>
            </View>
          )
          : null}
      </View>
      <Text style={type.time}>{time(total())}</Text>
    </View>
  );
}

/** The chapter at the position, for the heading and the statistics. */
export function chapterAt(s: NativeSession) {
  return s.chapters().filter((c) => c.time <= position()).pop();
}

// Matroska names languages with ISO 639-2 codes; the library with 639-1.
const shortCodes: Record<string, string> = {
  eng: "en",
  dan: "da",
  jpn: "ja",
  kor: "ko",
  fre: "fr",
  fra: "fr",
  ger: "de",
  deu: "de",
  spa: "es",
};
const trackLanguage = (code?: string | null) => code ? languageName(shortCodes[code] ?? code) : "";

/** A track's name for the audio and subtitle menu. */
export function trackName(t: VideoTrack) {
  const language = trackLanguage(t.language);
  return t.title || language || (t.kind === "sub" ? "Subtitles" : "Audio") + " " + t.id;
}

/** A track's codec and channels, for the menu's second line. */
export function trackNote(t: VideoTrack) {
  return [t.codec?.toUpperCase(), t.profile, channelName(t.channels)].filter(Boolean).join(" · ");
}

/** The video and audio formats that play, for the player's heading. */
export function nativeQuality(s: NativeSession) {
  const video = s.tracks().find((t) => t.kind === "video" && t.selected);
  const audio = s.tracks().find((t) => t.kind === "audio" && t.selected);
  return [
    video &&
    [video.height && video.height + "p", video.codec, video.profile].filter(Boolean).join(" "),
    audio &&
    [audio.codec, channelName(audio.channels)].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join("  ·  ");
}
