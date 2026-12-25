import { FindSubtitles } from "./Tracks";
import { deleteSubtitle } from "../api/subtitles";
import {
  cleanup,
  computed,
  effect,
  fontScale,
  inputModality,
  type JSX,
  keymap,
  linkedSignal,
  List,
  Overlay,
  platform,
  type PressEvent,
  Scroll,
  type Signal,
  signal,
  Storage,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
  windowSize,
} from "nsh";
import { Dialog, Menu, Popover, Slider, TitleBar } from "nsh/base";
import { currentWindow, isAvailable } from "nsh/desktop";
import { Video } from "heya-native";
import { longDate, type Playable, time, trackQuality } from "../library";
import {
  advance,
  audioRate,
  audioTrack,
  autoplay,
  back,
  bands,
  canAdvance,
  closeNowPlaying,
  current,
  cycleRepeat,
  type EditFailure,
  endRevokedStream,
  isLoved,
  length,
  musicRates,
  notice,
  nowOpen,
  openAlbum,
  openAudiobook,
  openStation,
  openTitle,
  outputCorrection,
  outputTone,
  paused,
  playing,
  playlistNameProblem,
  position,
  presets,
  queue,
  queueIndex,
  queueOpen,
  queueSource,
  react,
  reactions,
  repeat,
  seek,
  selectView,
  setOutputTone,
  setOutputToneBand,
  shownSubtitleStyle,
  shuffled,
  skipIntros,
  skipPreviews,
  sleep,
  songPlaylists,
  spoken,
  start,
  stop,
  subtitleSize,
  subtitleStyle,
  tick,
  toggleNowPlaying,
  togglePause,
  toggleShuffle,
  trackId,
  upNextItem,
  videoTransport,
  volume,
} from "../store";
import { seedRadio } from "../components/PlayFrom";
import type { Stream } from "../model";
import { subtitleStyles } from "../api/profile";
import type { SkipMarker } from "../api/types";
import { SubtitleText } from "./Captions";
import {
  barHeight,
  center,
  compact,
  fill,
  ink,
  inset,
  radius,
  reduceMotion,
  ring,
  row,
  tv,
  type,
  width,
} from "../theme";
import { ArtView, Button, Circle, returnFocus, Tap } from "../components/Controls";
import { Facts, Section } from "../components/Details";
import { onEscape } from "../components/Escape";
import { Page } from "../components/Layout";
import { hydrate, latest } from "../api/catalog";
import { hasQueue, resumeQueue } from "../api/userState";
import { activeAudio, type Analysis, analysis, audioQuality, similar } from "../api/music";
import { Modal } from "../components/Modal";
import { BarPopover } from "./BarPopover";
import { HeadphonePicker, OutputEqualizer } from "../components/OutputEqualizer";
import { MenuButton, MenuRow, menuSurface } from "../components/Menu";
import { Icon, type SymbolName } from "../components/Icon";
import { TrackFacts } from "../components/TrackDetails";
import { TrackRow } from "../components/Tracks";
import { addSongs, love, NameField } from "../components/Cards";
import { notify } from "../components/Toast";
import { nudgeVolume, toggleMute as toggleAudioMute } from "../shell/menus";
import { type Direction, moveFocus } from "../shell/focus";
import { describe, fixtures, type SourceState, sourceState } from "../api/client";
import {
  chapterAt,
  followStore,
  nativeQuality,
  nativeSession,
  NativeVideo,
  retry,
  seekNative,
  setNativeRendition,
  trackName,
  trackNote,
  VideoTimeline,
} from "./NativeVideo";
import { dynamicRangeLabel, formatBitrate, Stats } from "./Stats";
import { webSession } from "./WebVideo";
import { ListeningControls, stationSong } from "../components/ListeningControls";
import { openingAudio, playsAlone, waitingAudio } from "./ServerAudio";
import { Lyrics } from "./Lyrics";
import { engineFormat, nativeActive } from "./audio";
import { SignalPath } from "./SignalPath";
import { episodeCode, type ServerPlayback } from "../api/library";
import {
  discardNext,
  prepareNext,
  requestCompatibleStream,
  trackLabel,
  trackNote as serverTrackNote,
  versionLabel,
} from "../api/play";
import { QueuePanel } from "./Queue";
import { Devices } from "./Remote";
import { VisualizerButton, WaveformSeek } from "./Visualizer";

// The fixture clock belongs to the mounted transport. A native video
// session reports positions instead (NativeVideo.tsx).
function clock() {
  effect(() => {
    if (paused() || playing()?.live) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });
}
/** True once a song has been opening for a moment, so a quick start shows nothing. */
function slowOpening() {
  const slow = signal(false);
  effect(() => {
    if (!openingAudio()) return;
    const timer = setTimeout(() => slow.set(true), 400);
    return () => {
      clearTimeout(timer);
      queueMicrotask(() => slow.set(false));
    };
  });
  return computed(() => slow() && openingAudio());
}
function Play() {
  const opening = slowOpening();
  return (
    <View style={center}>
      <Tap
        label={paused() ? "Play" : "Pause"}
        tip
        id="play-pause"
        press={togglePause}
        style={[center, { width: 42, height: 42, borderRadius: 22, backgroundColor: ink.accent }]}
        hover={{ backgroundColor: ink.text }}
      >
        <Icon name={paused() ? "play" : "pause"} color={ink.onPrimary} size={19} />
      </Tap>
      {opening()
        ? (
          <View
            testID="audio-opening"
            role="status"
            accessibilityLabel="Opening audio"
            style={[
              {
                position: "absolute",
                top: -4,
                left: -4,
                width: 50,
                height: 50,
                borderRadius: 25,
                borderWidth: 2,
                borderColor: ink.rule,
                borderTopColor: ink.accent,
                pointerEvents: "none",
              },
              reduceMotion() ? null : {
                animationName: "spin",
                animationDuration: "1s",
                animationTimingFunction: "linear",
                animationIterationCount: "infinite",
                animationFrameRate: 30,
              },
            ]}
          />
        )
        : null}
    </View>
  );
}
function Skip(p: { by: number }) {
  return (
    <Circle
      label={p.by > 0 ? "Next" : "Previous"}
      icon={p.by > 0 ? "next" : "prev"}
      id={p.by > 0 ? "next-item" : "previous-item"}
      disabled={!canAdvance(p.by)}
      press={() => advance(p.by)}
    />
  );
}
function Timeline() {
  return (
    <View style={[row, { gap: 9, flexGrow: 1, flexShrink: 1, minWidth: 0, height: 42 }]}>
      <Text style={type.time}>{time(position())}</Text>
      <Slider
        accessibilityLabel="Playback position"
        testID="timeline"
        style={{ flex: 1, height: 40 }}
        min={0}
        max={length()}
        value={position()}
        step={1}
        onChange={(e) => {
          if (typeof e.value === "number") seek(e.value);
        }}
        trackStyle={{ height: 40, justifyContent: "center" }}
        indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
        rangeStyle={{ backgroundColor: ink.accent, borderRadius: 2 }}
        thumbStyle={{ width: 12, height: 12, backgroundColor: ink.text, borderRadius: 6 }}
      />
      <Text style={type.time}>{time(length())}</Text>
    </View>
  );
}
// Songs seek on their waveform, as the old playbar did; everything else
// keeps the plain timeline.
function Scrubber() {
  return (
    <>
      {now().album || now().serverAudio?.kind === "track"
        ? <WaveformSeek height={32} />
        : <Timeline />}
    </>
  );
}
const streamName = (s: Stream) => [s.language, s.title].filter(Boolean).join(" ");
function quality(f: NonNullable<ReturnType<typeof playing>["file"]>) {
  const audio = f.audio[audioTrack()] ?? f.audio[0];
  return [f.resolution, f.hdr, audio?.codec].filter(Boolean).join("  ·  ");
}
const audioOptions = () => playing()?.file?.audio ?? [];
// The playing file's subtitle streams, or the sample languages for a
// fixture without file details.
const subtitleOptions = () => {
  const file = playing()?.file;
  return file ? ["Off", ...new Set(file.subtitles.map(streamName))] : languages;
};
const languages = ["Off", "English", "Danish"];
/** The sample player's subtitles. A server playback lists and selects its own tracks. */
const sampleSubtitle = signal("Off");

function Option(p: {
  id: string;
  label: string;
  note?: string;
  selected: boolean;
  focus?: boolean;
  press: () => void;
}) {
  return (
    <Tap
      label={p.label}
      id={p.id}
      selected={p.selected}
      node={(v) => {
        if (p.focus) queueMicrotask(() => v.focus());
      }}
      press={p.press}
      style={[
        row,
        {
          gap: 10,
          paddingVertical: 12,
          paddingHorizontal: 14,
          backgroundColor: p.selected ? ink.selected : ink.clear,
          borderRadius: radius.button,
        },
      ]}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[type.label, { color: p.selected ? ink.accent : ink.text }]}>{p.label}</Text>
        {p.note ? <Text style={[type.meta, { fontSize: 12 }]}>{p.note}</Text> : null}
      </View>
      {p.selected ? <Icon name="check" size={16} color={ink.accent} /> : null}
    </Tap>
  );
}

const subtitleSizes: ("Small" | "Medium" | "Large")[] = ["Small", "Medium", "Large"];

function SubtitleChoice<T extends string>(p: {
  name: "size" | "style";
  choices: readonly T[];
  value: T;
  choose: (choice: T) => void;
}) {
  return (
    <View style={[row, { gap: 6, paddingTop: 12, borderTopWidth: 1, borderColor: ink.rule }]}>
      <Text style={[type.mono, { flexGrow: 1, flexShrink: 0, paddingHorizontal: 14 }]}>
        {p.name.toUpperCase()}
      </Text>
      <Each of={p.choices}>
        {(choice) => (
          <Tap
            id={`subtitle-${p.name}-${choice()}`}
            label={p.name === "size" ? choice() + " subtitles" : "Subtitle style, " + choice()}
            selected={p.value === choice()}
            press={() => p.choose(choice())}
            style={{
              paddingVertical: 7,
              paddingHorizontal: 12,
              borderRadius: radius.button,
              backgroundColor: p.value === choice() ? ink.selected : ink.clear,
            }}
          >
            <Text style={[type.label, { color: p.value === choice() ? ink.accent : ink.text }]}>
              {choice()}
            </Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}

/** Shifts subtitles or sound against the picture. The time in the middle resets it. */
function Timing(p: {
  name: "subtitle" | "audio";
  label: string;
  steps: number[];
  value: number;
  choose: (seconds: number) => void;
}) {
  const move = (by: number) => p.choose(Math.round((p.value + by) * 100) / 100);
  const signed = (s: number) => (s > 0 ? "+" : s < 0 ? "−" : "") + Math.abs(s);
  const step = (by: number) => (
    <Tap
      id={`${p.name}-timing-${by}`}
      label={`${p.label} ${Math.abs(by)} seconds ${by > 0 ? "later" : "earlier"}`}
      press={() => move(by)}
      style={{ paddingVertical: 7, paddingHorizontal: 9, borderRadius: radius.button }}
    >
      <Text style={type.label}>{signed(by)}</Text>
    </Tap>
  );
  return (
    <View style={[row, { gap: 4, paddingTop: 12, borderTopWidth: 1, borderColor: ink.rule }]}>
      <Text style={[type.mono, { flexGrow: 1, flexShrink: 0, paddingHorizontal: 14 }]}>
        {p.label.toUpperCase()}
      </Text>
      {[...p.steps].reverse().map((s) => step(-s))}
      <Tap
        id={p.name + "-timing-reset"}
        label={p.value ? `${p.label} ${signed(p.value)} seconds. Reset` : p.label + " unchanged"}
        press={() => p.choose(0)}
        style={[center, {
          minWidth: 68,
          paddingVertical: 7,
          borderRadius: radius.button,
          backgroundColor: p.value ? ink.selected : ink.clear,
        }]}
      >
        <Text style={[type.label, { color: p.value ? ink.accent : ink.secondary }]}>
          {signed(p.value) + " s"}
        </Text>
      </Tap>
      {p.steps.map(step)}
    </View>
  );
}

function UpNext(p: {
  title: string;
  image?: Playable["image"];
  counting: boolean;
  waiting: boolean;
  confirm?: boolean;
  focus: (inside: boolean) => void;
  restoreFocus: () => void;
  play: (automatic: boolean) => void;
  cancel: () => void;
}) {
  const left = signal(10);
  const canceled = signal(false);
  const counting = computed(() => p.counting && !p.confirm && !canceled() && left() > 0);
  keymap.bind("n", () => {
    if (!p.waiting) p.play(false);
  }, { when: "notEditing" });
  let prompt: ViewRef | undefined;
  let tookFocus = false;
  cleanup(() => {
    p.focus(false);
    if (tookFocus) p.restoreFocus();
  });
  effect(() => {
    if (p.confirm) {
      tookFocus = true;
      queueMicrotask(() => {
        if (p.confirm) prompt?.focus();
      });
    } else if (tookFocus) {
      tookFocus = false;
      p.restoreFocus();
    }
  });
  effect(() => {
    if (!counting() || p.waiting) return;
    const timer = setInterval(() => {
      if (!untracked(counting) || p.waiting) return;
      const remaining = untracked(left) - 1;
      left.set(remaining);
      if (!remaining) p.play(true);
    }, 1000);
    return () => clearInterval(timer);
  });
  return (
    <View
      testID="up-next"
      accessible={!!p.confirm}
      accessibilityLabel={p.confirm ? "Still watching? " + p.title : undefined}
      focusable={!!p.confirm}
      ref={(node) => {
        prompt = node;
      }}
      style={[row, {
        position: "absolute",
        right: inset(),
        top: barHeight + 18,
        gap: 14,
        padding: 12,
        width: Math.min(width() - 2 * inset(), compact() ? 320 : 410),
        borderRadius: radius.card,
        backgroundColor: ink.glass,
        borderWidth: 1,
        borderColor: ink.rule,
      }]}
      onFocusIn={() => p.focus(true)}
      onFocusOut={() => p.focus(false)}
    >
      <View style={{ width: compact() ? 96 : 128, aspectRatio: 16 / 9 }}>
        <ArtView src={p.image} radius={radius.art} fallback={p.title} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <Text accessibilityLiveRegion="polite" style={[type.mono, { color: ink.accent }]}>
          {p.confirm ? "Still watching?" : "Up next"}
        </Text>
        <Text style={[type.title, { numberOfLines: 2 }]}>{p.title}</Text>
        {counting() ? <Text style={type.meta}>Playing in {left()} s</Text> : null}
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Button
            small
            primary
            id="play-next"
            icon="play"
            disabled={p.waiting}
            label={p.confirm ? "Keep watching" : counting() ? "Play now" : "Play next"}
            press={() => p.play(false)}
          />
          {p.confirm
            ? <Button small id="stop-watching" label="Stop watching" press={stop} />
            : counting()
            ? (
              <Button
                small
                id="cancel-next"
                label="Cancel"
                press={() => {
                  canceled.set(true);
                  p.cancel();
                  p.restoreFocus();
                }}
              />
            )
            : null}
        </View>
      </View>
    </View>
  );
}

// The bar stays mounted for a moment after playback stops; read a blank
// item then rather than the missing one.
const blank: Playable = { id: "", title: "", subtitle: "", duration: 0 };
const now = () => playing() ?? blank;

export function Toggle(
  p: { id: string; label: string; icon: SymbolName; on: boolean; press: () => void },
) {
  return (
    <Circle
      id={p.id}
      label={p.label}
      icon={p.icon}
      size={18}
      selected={p.on}
      color={p.on ? ink.accent : ink.secondary}
      press={p.press}
    />
  );
}
// The transport stays in the middle of the window, so both sides get the same
// room. Controls that do not fit fold into the More menu: each side lists its
// own with their widths, the ones that stay longest first.
const leftControls = [["love", 44], ["add", 40], ["thumbs", 88]] as const;
const rightControls = [
  ["mute", 46],
  ["expand", 46],
  ["lyrics", 46],
  ["slider", 80],
  ["equalizer", 46],
  ["visualizer", 46],
  ["sleep", 46],
  ["percent", 50],
] as const;
type BarControl = (typeof leftControls)[number][0] | (typeof rightControls)[number][0];
// Artwork and the start of a title; More, the queue, the devices and Stop.
const leftLeast = 210;
const rightLeast = 184;
const barLayout = computed(() => {
  if (compact()) return { middle: 0, shown: ["love", "expand", "lyrics"] as BarControl[] };
  const inner = width() - 76;
  const middle = Math.min(600, Math.max(262, Math.round(width() * 0.34)));
  const side = (inner - middle) / 2;
  const shown: BarControl[] = [];
  const fit = (room: number, controls: readonly (readonly [BarControl, number])[]) => {
    for (const [name, size] of controls) {
      room -= size;
      if (room < 0) return;
      shown.push(name);
    }
  };
  const text = Math.max(1, fontScale());
  fit(side - leftLeast * text, leftControls);
  fit(side - rightLeast * text, rightControls);
  return { middle, shown };
});
const barShows = (name: BarControl) => computed(() => barLayout().shown.includes(name));
const showsLove = barShows("love");
const showsAdd = barShows("add");
const showsThumbs = barShows("thumbs");
const showsMute = barShows("mute");
const showsExpand = barShows("expand");
const showsLyrics = barShows("lyrics");
const showsSlider = barShows("slider");
const showsEqualizer = barShows("equalizer");
const showsVisualizer = barShows("visualizer");
const showsSleep = barShows("sleep");
const showsPercent = barShows("percent");
/** The middle has no room for shuffle and repeat beside the other buttons. */
const tight = computed(() => barLayout().middle < 350 * Math.max(1, fontScale()));
/** Room for the file's format beside the buttons. */
const chipFits = computed(() => barLayout().middle >= 460);
const barSide = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } as const;

// Scrolling over the volume changes it, as in the old client.
function VolumeSlider(p: { value: number; width: number; change: (value: number) => void }) {
  return (
    <Slider
      accessibilityLabel="Volume"
      style={{ width: p.width, height: 32 }}
      min={0}
      max={1}
      step={0.05}
      value={p.value}
      onChange={(e) => {
        if (typeof e.value === "number") p.change(e.value);
      }}
      trackStyle={{ height: 32, justifyContent: "center" }}
      indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
      rangeStyle={{ backgroundColor: ink.secondary, borderRadius: 2 }}
      thumbStyle={{ width: 10, height: 10, backgroundColor: ink.text, borderRadius: 5 }}
    />
  );
}

function Volume() {
  return (
    <View
      style={[row, { gap: 2 }]}
      onWheel={(e) => nudgeVolume(-e.delta.y * (e.deltaMode === "lines" ? 0.05 : 0.004))}
    >
      <Circle
        id="mute"
        label={volume() ? "Mute" : "Unmute"}
        icon={volume() ? "volume" : "mute"}
        size={18}
        color={ink.secondary}
        press={toggleAudioMute}
      />
      {showsSlider()
        ? (
          <VolumeSlider
            value={volume()}
            width={78}
            change={(value) => volume.set(value)}
          />
        )
        : null}
      {showsPercent()
        ? (
          <Text style={[type.mono, { width: 46, textAlign: "right", fontSize: 10 }]}>
            {Math.round(volume() * 100)}%
          </Text>
        )
        : null}
    </View>
  );
}
export function PlayingFrom(p: { id: string; close?: () => void; maxWidth?: number }) {
  const source = computed(() => {
    const stored = queueSource();
    if (stored) return stored;
    const item = now();
    const name = playbackSource(item);
    if (!name) return null;
    const { artist, album } = item;
    return { name, open: artist && album ? () => openAlbum(artist, album) : undefined };
  });
  const linked = computed(() => !!source()?.open);
  const shown = computed(() => !!source());
  const label = () => "Playing from " + (source()?.name ?? "");
  return (
    <>
      {linked()
        ? (
          <Tap
            id={p.id}
            label={label()}
            press={() => {
              const open = source()?.open;
              p.close?.();
              open?.();
            }}
            style={{
              minWidth: 0,
              maxWidth: p.maxWidth,
              minHeight: 26,
              flexShrink: 1,
              justifyContent: "center",
              borderRadius: radius.button,
            }}
          >
            <Text style={[type.meta, { color: ink.accent, numberOfLines: 1 }]}>{label()}</Text>
          </Tap>
        )
        : shown()
        ? (
          <Text testID={p.id} style={[type.meta, { color: ink.muted, numberOfLines: 1 }]}>
            {label()}
          </Text>
        )
        : null}
    </>
  );
}

// Title, artist, and album of the playing track, each a link where the
// library has the page.
function NowPlaying() {
  const p = () => now();
  // A station's song stands where a song's title does, with the station below it.
  const song = () => p().station ? stationSong(p().station!) : undefined;
  const stationLine = () => {
    const s = p().station!;
    const on = song();
    return (on
      ? [on.artist, s.title]
      : [s.genre === s.country ? "" : s.genre, s.country ?? "Live radio"])
      .filter(Boolean).join("  ·  ");
  };
  return (
    <View style={[row, barSide, { gap: 12 }]}>
      <Tap
        label={p().album ? "Open " + p().album!.title : p().title}
        disabled={!p().album && !p().audiobook}
        press={() => (p().audiobook
          ? openAudiobook(p().audiobook!)
          : openAlbum(p().artist!, p().album!))}
        style={[
          center,
          {
            width: compact() ? 40 : 56,
            aspectRatio: 1,
            borderRadius: 7,
            backgroundColor: p().serverAudio ? ink.selected : ink.clear,
          },
        ]}
      >
        <ArtView
          src={p().image || undefined}
          radius={7}
          fallbackIcon={p().station ? "radio" : p().podcast ? "podcast" : "music"}
        />
      </Tap>
      <View style={{ flexShrink: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{song()?.title ?? p().title}</Text>
        <View style={[row, { gap: 5, minWidth: 0 }]}>
          {waitingAudio()
            ? (
              <Text
                testID="audio-waiting"
                accessibilityLiveRegion="polite"
                style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}
              >
                Waiting for the server
              </Text>
            )
            : p().station
            ? (
              <Tap
                id="open-station"
                label={"Open " + p().station!.title}
                press={() => openStation(p().station!)}
                hover={{ opacity: 0.75 }}
                style={{ flexShrink: 1, minWidth: 0, minHeight: 24, justifyContent: "center" }}
              >
                <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>
                  {stationLine()}
                </Text>
              </Tap>
            )
            : p().artist
            ? (
              <Tap
                label={"Open " + p().artist!.title}
                press={() => openTitle(p().artist!)}
                hover={{ opacity: 0.75 }}
                style={{ flexShrink: 1, minWidth: 0 }}
              >
                <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>
                  {p().artist!.title}
                </Text>
              </Tap>
            )
            : <Text style={[type.meta, { numberOfLines: 1 }]}>{p().subtitle}</Text>}
          {p().album && !compact() && !waitingAudio()
            ? (
              <>
                <Text style={type.meta}>·</Text>
                <Tap
                  label={"Open " + p().album!.title}
                  press={() => openAlbum(p().artist!, p().album!)}
                  hover={{ opacity: 0.75 }}
                  style={{ flexShrink: 1, minWidth: 0 }}
                >
                  <Text style={[type.meta, { numberOfLines: 1 }]}>{p().album!.title}</Text>
                </Tap>
              </>
            )
            : null}
          {playsAlone()
            ? (
              <Text
                testID="audio-offline"
                accessibilityLabel="The server does not answer. Music plays from this device."
                style={[type.meta, { flexShrink: 0 }]}
              >
                · Offline
              </Text>
            )
            : null}
        </View>
        <View>{p().station ? null : <PlayingFrom id="playing-source" />}</View>
      </View>
      {p().album && compact() ? <Love item={p()} /> : null}
      {p().album && !compact()
        ? (
          <View style={row}>
            {showsAdd() ? <AddToPlaylist ids={[trackId(p())]} /> : null}
            {showsLove() ? <Love item={p()} /> : null}
            {showsThumbs() ? <Reaction id={p().id} value={1} /> : null}
            {showsThumbs() ? <Reaction id={p().id} value={-1} /> : null}
          </View>
        )
        : null}
    </View>
  );
}

export function Love(p: { item: Playable; id?: string; narrow?: boolean }) {
  const on = () => isLoved(trackId(p.item));
  return (
    <Tap
      id={p.id ?? "love"}
      label={on()
        ? p.id ? "Remove " + p.item.title + " from loved songs" : "Remove from loved songs"
        : "Love " + (p.id ? p.item.title : "this song")}
      selected={on()}
      press={() => love(p.item)}
      tip
      style={[center, {
        width: p.narrow ? 28 : 44,
        height: p.narrow ? 36 : 44,
        borderRadius: radius.round,
        backgroundColor: on() && !p.narrow ? ink.selected : ink.clear,
      }]}
    >
      <Icon
        name={on() ? "heartFilled" : "heart"}
        size={p.narrow ? 14 : 18}
        color={on() ? ink.accent : p.narrow ? ink.muted : ink.secondary}
      />
    </Tap>
  );
}

function Reaction(p: { id: string; value: 1 | -1 }) {
  const on = () => reactions()[p.id] === p.value;
  return (
    <Circle
      id={p.value > 0 ? "thumb-up" : "thumb-down"}
      label={p.value > 0 ? "More like this" : "Less like this"}
      icon={p.value > 0 ? "thumbUp" : "thumbDown"}
      size={17}
      selected={on()}
      color={on() ? ink.accent : ink.secondary}
      press={() => react(p.id, p.value)}
    />
  );
}

const playlistChoices = (ids: string[]) => [
  ...songPlaylists().map((list) => ({
    id: list.id,
    label: list.name,
    checked: ids.every((id) => list.tracks.includes(id)),
  })),
  { id: "new", label: "New playlist", icon: "plus" as const, divided: true },
];
// Adds songs to a playlist, or to a new one.
export function AddToPlaylist(p: { ids: string[] }) {
  return (
    <MenuButton
      accessibilityLabel="Add to playlist"
      testID="add-to-playlist"
      items={playlistChoices(p.ids)}
      several
      boxStyle={{ borderRadius: radius.round }}
      onSelect={(e) => void addSongs(e.id === "new" ? undefined : e.id, p.ids)}
      style={[center, { width: 40, height: 40, borderRadius: radius.round }]}
    >
      <Icon name="plus" size={18} color={ink.secondary} />
    </MenuButton>
  );
}

/** Asks for a playlist's name: a new one, or a rename. A server's refusal,
 * such as a taken name, shows in the dialog, which stays open. */
export function PlaylistName(p: {
  title: string;
  action: string;
  initial: string;
  /** The playlist being renamed. */
  except?: string;
  close: () => void;
  /** Resolves to null, or to why the name was refused. */
  save: (name: string) => Promise<EditFailure | null>;
}) {
  const name = signal(p.initial);
  const checked = signal(false);
  const refused = signal("");
  const busy = signal(false);
  const problem = () => playlistNameProblem(name(), p.except);
  // An unconfirmed save is sent again unchanged while the name stays the same.
  let unsure: { name: string; again: () => Promise<EditFailure | null> } | undefined;
  const submit = async () => {
    checked.set(true);
    if (untracked(busy) || untracked(problem)) return;
    busy.set(true);
    const typed = untracked(name);
    const failed = unsure?.name === typed ? await unsure.again() : await p.save(typed);
    busy.set(false);
    unsure = failed?.again ? { name: typed, again: failed.again } : undefined;
    if (failed) refused.set(failed.text);
    else p.close();
  };
  return (
    <Modal
      form
      label={p.title}
      title={p.title}
      eyebrow="Playlist"
      closeId="close-playlist-name"
      close={p.close}
      width={460}
    >
      <View style={{ gap: 14 }}>
        <NameField
          id="playlist-name"
          label="Name"
          value={name}
          change={(v) => {
            name.set(v);
            refused.set("");
          }}
          error={() => refused() || (checked() || name().trim() ? problem() : "")}
          hint={fixtures()
            ? "Up to 120 characters."
            : "Leave it empty for the next New playlist number."}
          placeholder="New playlist"
          errorId="playlist-name-error"
          submit={() => void submit()}
        />
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="playlist-name-save"
            primary
            label={p.action}
            disabled={busy()}
            press={() => void submit()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** Where a dragged song lands: a line above or below the row under the pointer. */
export function DropLine(p: { below: boolean }) {
  return (
    <View
      style={[
        {
          position: "absolute",
          left: 8,
          right: 8,
          height: 2,
          borderRadius: 1,
          backgroundColor: ink.accent,
          pointerEvents: "none",
        },
        p.below ? { bottom: 0 } : { top: 0 },
      ]}
    />
  );
}

// Ten bands with presets; turning a band switches the preset to Custom.
const eqOpen = signal(false);
const bandHeight = 130;

/** One band: its gain above, its frequency below, filled from the 0 dB line. */
function ToneBand(p: { band: string; index: number }) {
  const gain = () => outputTone().gains[p.index];
  return (
    <View style={{ flex: 1, minWidth: 0, alignItems: "center", gap: 6 }}>
      <Text
        style={[type.time, {
          fontSize: 10,
          color: gain() ? ink.accent : ink.muted,
          numberOfLines: 1,
        }]}
      >
        {(gain() > 0 ? "+" : "") + gain() + (compact() ? "" : " dB")}
      </Text>
      <View style={{ width: "100%", height: bandHeight, alignItems: "center" }}>
        <View
          style={{
            position: "absolute",
            width: 6,
            top: 0,
            bottom: 0,
            borderRadius: 3,
            backgroundColor: ink.track,
          }}
        />
        <View
          style={{
            position: "absolute",
            width: 16,
            height: 1,
            top: bandHeight / 2,
            backgroundColor: ink.muted,
          }}
        />
        <View
          style={{
            position: "absolute",
            width: 6,
            top: bandHeight / 2 - Math.max(0, gain()) / 12 * (bandHeight / 2 - 6),
            height: Math.abs(gain()) / 12 * (bandHeight / 2 - 6),
            borderRadius: 3,
            backgroundColor: ink.accent,
          }}
        />
        <Slider
          axis="vertical"
          accessibilityLabel={p.band + " hertz"}
          style={{ width: "100%", height: bandHeight }}
          min={-12}
          max={12}
          step={1}
          value={gain()}
          onChange={(e) => {
            if (typeof e.value === "number") setOutputToneBand(p.index, e.value);
          }}
          trackStyle={{ height: bandHeight, alignItems: "center" }}
          indicatorStyle={{ width: 6, backgroundColor: ink.clear }}
          rangeStyle={{ backgroundColor: ink.clear }}
          thumbStyle={{ width: 16, height: 12, backgroundColor: ink.accent, borderRadius: 4 }}
        />
      </View>
      <Text style={[type.mono, { fontSize: 9.5 }]}>{p.band}</Text>
    </View>
  );
}

/** The tone controls, in a popover over the bar or in a dialog on small windows. */
function EqualizerPanel() {
  return (
    <View style={{ gap: 14 }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "flex-start",
          columnGap: "2%",
          rowGap: 6,
        }}
      >
        <Each of={Object.keys(presets)}>
          {(name) => (
            <Tap
              id={"preset-" + name()}
              label={name()}
              selected={outputTone().preset === name()}
              press={() => setOutputTone({ on: true, preset: name(), gains: presets[name()] })}
              hover={{ backgroundColor: ink.hover }}
              style={[center, {
                width: "32%",
                minHeight: 32,
                borderRadius: radius.button,
                borderWidth: 1,
                borderColor: outputTone().preset === name() ? ink.accent : ink.rule,
                backgroundColor: outputTone().preset === name() ? ink.selected : ink.clear,
              }]}
            >
              <Text
                style={[type.label, {
                  fontSize: 12,
                  numberOfLines: 1,
                  color: outputTone().preset === name() ? ink.accent : ink.text,
                }]}
              >
                {name()}
              </Text>
            </Tap>
          )}
        </Each>
      </View>
      <View style={[row, { opacity: outputTone().on ? 1 : 0.5 }]}>
        <Each of={bands}>{(band, i) => <ToneBand band={band()} index={i()} />}</Each>
      </View>
      <View style={{ gap: 10, paddingTop: 14, borderTopWidth: 1, borderColor: ink.rule }}>
        <Text style={[type.mono, { fontSize: 10 }]}>DEVICE PROFILE</Text>
        <OutputEqualizer id="player-eq" choosing={() => eqOpen.set(false)} />
      </View>
    </View>
  );
}

function EqualizerPopover() {
  onEscape(() => eqOpen.set(false));
  return (
    <View testID="equalizer-panel">
      <View
        style={[row, {
          gap: 8,
          paddingLeft: 16,
          paddingRight: 10,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="header" style={type.label}>Equalizer</Text>
          <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
            {outputTone().on ? outputTone().preset : "Off"}
          </Text>
        </View>
        <EqualizerActions />
      </View>
      <Scroll style={{ maxHeight: Math.min(480, windowSize().height - 190) }}>
        <View style={{ padding: 14 }}>
          <EqualizerPanel />
        </View>
      </Scroll>
    </View>
  );
}

const EqualizerActions = () => (
  <View style={row}>
    <Button
      small
      quiet
      id="equalizer-reset"
      label="Reset"
      disabled={outputTone().gains.every((gain) => !gain)}
      press={() => setOutputTone({ ...outputTone(), preset: "Flat", gains: presets.Flat })}
    />
    <Button
      small
      id="equalizer-power"
      selected={outputTone().on}
      label={outputTone().on ? "EQ on" : "EQ off"}
      press={() => setOutputTone({ ...outputTone(), on: !outputTone().on })}
    />
  </View>
);

function Equalizer() {
  const on = () => outputTone().on || !!outputCorrection()?.enabled;
  const dialog = computed(() => eqOpen() && !showsEqualizer());
  return (
    <>
      {showsEqualizer()
        ? (
          <BarPopover
            id="equalizer"
            label="Equalizer"
            icon="equalizer"
            on={on()}
            open={eqOpen}
            width={380}
          >
            <EqualizerPopover />
          </BarPopover>
        )
        : null}
      {dialog()
        ? (
          <Modal
            label="Equalizer"
            title="Equalizer"
            eyebrow={outputTone().on ? outputTone().preset : "Tone EQ off"}
            closeId="close-equalizer"
            close={() => eqOpen.set(false)}
            actions={<EqualizerActions />}
          >
            <Scroll style={{ maxHeight: Math.max(200, windowSize().height - 150) }}>
              <EqualizerPanel />
            </Scroll>
          </Modal>
        )
        : null}
      <HeadphonePicker />
    </>
  );
}

// Pauses after a while, or when the current track ends.
const sleepItems = () => [
  { id: "off", label: "Off", checked: !sleep() },
  ...[15, 30, 45, 60].map((m) => ({ id: String(m), label: m + " minutes", checked: false })),
  {
    id: "track",
    label: now().audiobook ? "End of chapter" : now().episode ? "End of episode" : "End of track",
    checked: sleep()?.kind === "track",
  },
];
const chooseSleep = (id: string) =>
  sleep.set(
    id === "off"
      ? null
      : id === "track"
      ? { kind: "track" }
      : { kind: "minutes", left: Number(id) * 60 },
  );

function SleepTimer() {
  const label = () => {
    const t = sleep();
    if (!t) return "";
    if (t.kind === "track") {
      return now().audiobook ? "END OF CHAPTER" : now().episode ? "END OF EPISODE" : "END OF TRACK";
    }
    return Math.floor(t.left / 60) + ":" + String(t.left % 60).padStart(2, "0");
  };
  return (
    <MenuButton
      accessibilityLabel={sleep() ? "Sleep timer, " + label() : "Sleep timer"}
      testID="sleep-timer"
      items={sleepItems()}
      placement="top"
      boxStyle={{ borderRadius: radius.round }}
      onSelect={(e) => chooseSleep(e.id)}
      style={[row, center, {
        gap: 5,
        minWidth: 40,
        height: 40,
        paddingHorizontal: 8,
        borderRadius: radius.round,
      }]}
    >
      <Icon name="moon" size={17} color={sleep() ? ink.accent : ink.secondary} />
      {sleep()
        ? <Text style={[type.mono, { color: ink.accent, fontSize: 10 }]}>{label()}</Text>
        : null}
    </MenuButton>
  );
}

const music = () => !!now().album || now().serverAudio?.kind === "track";
const showingVisualizer = () => current().views?.["now-playing"] === "visualizer";
export function toggleVisualizer() {
  if (showingVisualizer()) back();
  else selectView("now-playing", "visualizer", "next", "close-visualizer");
}

// What the bar has no room for on narrower windows, in one native menu, and
// the music speed at every width. A speed other than 1× shows on the button.
function More(p: { lyrics: boolean; toggleLyrics: () => void }) {
  const id = () => now().id;
  const reaction = () => reactions()[id()];
  const fast = () => music() && audioRate() !== 1;
  const repeats = [
    { id: "repeat-off", label: "Off", value: "off" as const },
    { id: "repeat-all", label: "All", value: "all" as const },
    { id: "repeat-one", label: "One", value: "one" as const },
  ];
  return (
    <MenuButton
      accessibilityLabel={fast() ? "More, speed " + speedLabel(audioRate()) : "More"}
      testID="more"
      several
      placement="top"
      align="end"
      boxStyle={{ borderRadius: radius.round }}
      items={[
        ...(tight()
          ? [
            { id: "shuffle", label: "Shuffle", checked: shuffled() },
            {
              id: "repeat",
              label: "Repeat",
              items: repeats.map((r) => ({
                id: r.id,
                label: r.label,
                checked: repeat() === r.value,
              })),
            },
          ]
          : []),
        ...(now().album && !showsLove()
          ? [{ id: "love", label: "Love this song", checked: isLoved(trackId(now())) }]
          : []),
        ...(now().album && !showsAdd() && !compact()
          ? [{
            id: "playlists",
            label: "Add to playlist",
            items: playlistChoices([trackId(now())]).map((list) => ({
              ...list,
              id: "add-" + list.id,
            })),
          }]
          : []),
        ...(now().album && !showsThumbs()
          ? [
            { id: "up", label: "More like this", checked: reaction() === 1 },
            { id: "down", label: "Less like this", checked: reaction() === -1 },
          ]
          : []),
        ...(!fixtures() && now().serverAudio?.kind === "track"
          ? [{ id: "radio", label: "Track radio" }]
          : []),
        ...(music()
          ? [
            {
              id: "speed",
              label: "Speed",
              items: musicRates.map((r) => ({
                id: "speed-" + r,
                label: speedLabel(r),
                checked: audioRate() === r,
              })),
            },
          ]
          : []),
        ...(music() && !showsLyrics()
          ? [{ id: "lyrics", label: "Lyrics", checked: p.lyrics }]
          : []),
        ...(music() && !showsVisualizer()
          ? [{ id: "visualizer", label: "Visualizer", checked: showingVisualizer() }]
          : []),
        ...(!showsEqualizer() ? [{ id: "equalizer", label: "Equalizer…" }] : []),
        ...(!showsSleep()
          ? [
            {
              id: "sleep",
              label: "Sleep timer",
              items: sleepItems().map((i) => ({ ...i, id: "sleep-" + i.id })),
            },
          ]
          : []),
        ...(!showsExpand()
          ? [{ id: "now-playing", label: "Now playing", checked: nowOpen() }]
          : []),
        ...(!showsMute() && !compact() ? [{ id: "mute", label: "Mute", checked: !volume() }] : []),
      ]}
      onSelect={(e) => {
        if (e.id === "up") react(id(), 1);
        else if (e.id === "radio") seedRadio(trackId(now()));
        else if (e.id === "down") react(id(), -1);
        else if (e.id === "love") love(now());
        else if (e.id === "lyrics") p.toggleLyrics();
        else if (e.id === "now-playing") toggleNowPlaying();
        else if (e.id === "mute") toggleAudioMute();
        else if (e.id.startsWith("add-")) {
          const list = e.id.slice(4);
          void addSongs(list === "new" ? undefined : list, [trackId(now())]);
        } else if (e.id === "equalizer") eqOpen.set(true);
        else if (e.id === "visualizer") toggleVisualizer();
        else if (e.id === "shuffle") toggleShuffle();
        else if (e.id.startsWith("repeat-")) repeat.set(repeats.find((r) => r.id === e.id)!.value);
        else if (e.id.startsWith("sleep-")) chooseSleep(e.id.slice(6));
        else if (e.id.startsWith("speed-")) audioRate.set(Number(e.id.slice(6)));
      }}
      style={[row, center, {
        gap: 5,
        minWidth: 40,
        height: 40,
        paddingHorizontal: 8,
        borderRadius: radius.round,
      }]}
    >
      <Icon
        name="more"
        size={18}
        color={fast() || (!showsSleep() && sleep()) || (!showsThumbs() && reaction())
          ? ink.accent
          : ink.secondary}
      />
      {fast()
        ? (
          <Text testID="music-speed" style={[type.mono, { color: ink.accent, fontSize: 10 }]}>
            {speedLabel(audioRate())}
          </Text>
        )
        : null}
    </MenuButton>
  );
}

const musicDockWidth = 360;
const musicPanelKey = "heya.musicPanel";
type MusicPanelTab = "queue" | "lyrics";
type MusicPanelPreference = { open: boolean; pinned: boolean; tab: MusicPanelTab };
const musicPanel = signal<MusicPanelPreference>({ open: false, pinned: false, tab: "queue" });
const queueRequested = signal(false);

export function showQueue() {
  queueRequested.set(true);
  if (showingVisualizer()) back();
}

// Leave room for the regular page layout and keep the visualizer full width.
const musicDockFits = () =>
  width() >= musicDockWidth + 710 * Math.max(1, fontScale()) &&
  !showingVisualizer();

/** The page the panel was opened or pinned on. Leaving it closes an unpinned
 * panel without a write: `panelOpen` simply stops holding. */
const panelPage = signal<number | undefined>(undefined);
const panelOpen = () => {
  const { open, pinned } = musicPanel();
  return open && (pinned || panelPage() === current().key);
};

function saveMusicPanel(change: Partial<MusicPanelPreference>) {
  const next = { ...untracked(musicPanel), ...change };
  musicPanel.set(next);
  if (change.open || change.pinned !== undefined) panelPage.set(untracked(current).key);
  void Storage.setItem(musicPanelKey, JSON.stringify(next)).catch(() => {});
}

export function useMusicPanel() {
  let mounted = true;
  const initial = untracked(musicPanel);
  void Storage.getItem(musicPanelKey).then((raw) => {
    if (!raw || !mounted || untracked(musicPanel) !== initial) return;
    const saved: Partial<MusicPanelPreference> = JSON.parse(raw);
    musicPanel.set({
      open: saved.open === true,
      pinned: saved.pinned === true,
      tab: saved.tab === "lyrics" ? "lyrics" : "queue",
    });
    panelPage.set(untracked(current).key);
  }).catch(() => {});
  cleanup(() => {
    mounted = false;
  });
}

function PanelLyrics() {
  const id = () => now().serverAudio?.id;
  return (
    <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 16, paddingTop: 12 }}>
      {id()
        ? <Lyrics id={id()!} />
        : <Text style={type.meta}>No lyrics are available for this track.</Text>}
    </View>
  );
}

export function PlayerSidePanel() {
  const tab = () => musicPanel().tab;
  return (
    <>
      {music()
        ? musicDockFits() && panelOpen()
          ? (
            <View
              testID="music-dock"
              style={{
                width: musicDockWidth,
                minHeight: 0,
                backgroundColor: ink.frame,
              }}
            >
              <View
                style={[row, { gap: 4, padding: 10, borderBottomWidth: 1, borderColor: ink.rule }]}
              >
                <Button
                  small
                  id="music-dock-queue"
                  label="Queue"
                  selected={tab() === "queue"}
                  press={() => saveMusicPanel({ tab: "queue" })}
                />
                <Button
                  small
                  id="music-dock-lyrics"
                  label="Lyrics"
                  selected={tab() === "lyrics"}
                  press={() => saveMusicPanel({ tab: "lyrics" })}
                />
                <View style={{ flex: 1 }} />
                <Circle
                  id="pin-music-dock"
                  icon="pin"
                  size={17}
                  label={musicPanel().pinned ? "Unpin" : "Pin"}
                  selected={musicPanel().pinned}
                  press={() => saveMusicPanel({ pinned: !musicPanel().pinned })}
                />
                <Circle
                  id="close-queue"
                  label={tab() === "queue" ? "Close queue" : "Close lyrics"}
                  icon="close"
                  size={17}
                  press={() => saveMusicPanel({ open: false })}
                />
              </View>
              {tab() === "queue" ? <QueuePanel docked /> : <PanelLyrics />}
            </View>
          )
          : null
        : queueOpen() && !compact()
        ? <QueuePanel />
        : null}
    </>
  );
}

// Music keeps its playbar in place while nothing plays, as the old client did.
// The music profile's notices, such as a refused queue edit or what Shuffle
// off did, as toasts in their live region. Each shows once.
let lastNotice = 0;
function useNotices() {
  lastNotice = Math.max(lastNotice, untracked(notice)?.id ?? 0);
  effect(() => {
    const n = notice();
    if (!n || n.id <= lastNotice) return;
    lastNotice = n.id;
    untracked(() =>
      notify(n.text, {
        tone: n.tone,
        action: n.again ? { label: "Try again", run: n.again } : undefined,
      })
    );
  });
}

/** The player bar with nothing in it. Play continues the saved queue, or shuffles the library. */
export function IdleBar(p: { shuffle: () => void }) {
  useNotices();
  const play = () => hasQueue() ? void resumeQueue() : p.shuffle();
  const shuffle = () => (
    <Circle
      id="idle-shuffle"
      label="Shuffle library"
      icon="shuffle"
      size={18}
      color={ink.secondary}
      press={p.shuffle}
    />
  );
  const playButton = () => (
    <Tap
      label={hasQueue() ? "Resume queue" : "Play your library"}
      tip
      id="play-pause"
      press={play}
      style={[center, { width: 42, height: 42, borderRadius: 22, backgroundColor: ink.accent }]}
      hover={{ backgroundColor: ink.text }}
    >
      <Icon name="play" color={ink.onPrimary} size={19} />
    </Tap>
  );
  return (
    <View
      testID="idle-bar"
      style={[row, {
        gap: compact() ? 6 : 18,
        backgroundColor: ink.frame,
        paddingHorizontal: compact() ? 10 : 20,
        paddingVertical: 8,
      }]}
    >
      <View style={[row, barSide, { gap: 12 }]}>
        <View
          style={[center, {
            width: compact() ? 40 : 56,
            aspectRatio: 1,
            borderRadius: 7,
            backgroundColor: ink.selected,
          }]}
        >
          <Icon name="music" size={22} color={ink.muted} />
        </View>
        <View style={{ flexShrink: 1, minWidth: 0, gap: 3 }}>
          <Text style={[type.title, { numberOfLines: 1, color: ink.secondary }]}>
            Nothing playing
          </Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>
            {hasQueue() ? "Your queue is ready." : "Choose something, or shuffle your music."}
          </Text>
        </View>
      </View>
      {compact()
        ? (
          <View style={[row, { gap: 2 }]}>
            {shuffle()}
            {playButton()}
          </View>
        )
        : (
          <View style={{ flexShrink: 0, width: barLayout().middle }}>
            <View style={[row, center, { gap: 6 }]}>
              {shuffle()}
              <Circle id="previous-item" label="Previous" icon="prev" disabled press={() => {}} />
              {playButton()}
              <Circle id="next-item" label="Next" icon="next" disabled press={() => {}} />
              <Toggle
                id="repeat"
                label={repeat() === "off"
                  ? "Repeat"
                  : repeat() === "all"
                  ? "Repeat one"
                  : "Stop repeating"}
                icon={repeat() === "one" ? "repeatOne" : "repeat"}
                on={repeat() !== "off"}
                press={cycleRepeat}
              />
            </View>
            <View style={[row, { gap: 9, height: 32 }]}>
              <Text style={[type.time, { color: ink.muted }]}>0:00</Text>
              <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: ink.track }} />
              <Text style={[type.time, { color: ink.muted }]}>0:00</Text>
            </View>
          </View>
        )}
      {compact() ? null : (
        <View style={[row, barSide, { justifyContent: "flex-end", gap: 2 }]}>
          <Devices />
          <Volume />
        </View>
      )}
    </View>
  );
}

// Fetch analysis only while the matching song's details are visible.
function SongAnalysis(p: { id: string }) {
  const profile = signal<Analysis | undefined>();
  const related = signal<Playable[]>([]);
  effect(() => {
    const id = p.id;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      profile.set(undefined);
      related.set([]);
    });
    void analysis(id).then(
      (value) => {
        if (active) profile.set(value);
      },
      () => {},
    );
    void similar(id).then(
      (rows) => {
        if (!active) return;
        if (rows.length) {
          void hydrate(rows.slice(0, 8).map((r) => r.id)).then(
            (page) => {
              if (active) related.set(page.tracksOn("results"));
            },
            () => {},
          );
        }
      },
      () => {},
    );
    return () => {
      active = false;
    };
  });
  return (
    <>
      {profile()
        ? (
          <Facts
            rows={[
              ["Tempo", profile()?.bpm ? Math.round(profile()!.bpm!) + " BPM" : ""],
              ["Key", profile()?.key ?? ""],
              [
                "Styles",
                profile()
                  ?.inference?.styles?.slice(0, 3)
                  .map((s) => s.name)
                  .join("  ·  ") ?? "",
              ],
            ]}
          />
        )
        : null}
      {related().length
        ? (
          <Section flush title="Similar songs">
            <Each of={related()} key={(s) => s.id}>
              {(song, index) => (
                <TrackRow
                  bare
                  item={song()}
                  showArt
                  number={index() + 1}
                  press={() => start(related(), index(), true)}
                />
              )}
            </Each>
          </Section>
        )
        : null}
    </>
  );
}

function resolvedAudio(item: Playable) {
  const audio = activeAudio();
  return audio?.item.id === item.serverAudio?.id ? audio : null;
}

function playingQuality(item: Playable) {
  return item.serverAudio ? audioQuality(resolvedAudio(item)?.quality) : trackQuality(item);
}

function playbackSource(item: Playable) {
  const context = resolvedAudio(item)?.context;
  if (!context) return "";
  const album = item.album?.id ?? item.serverAudio?.parent_id;
  if (!album) return "";
  const name = item.album?.title ?? item.serverAudio?.parent_title ?? "";
  if (context.kind === "album" && context.id === album) return name;
  // The profile queue carries album playback intent without an album ID.
  if (
    context.purpose === "album_playback" &&
    queue().every((song) => (song.album?.id ?? song.serverAudio?.parent_id) === album)
  ) return name;
  return "";
}

function chipFormat(codec: string, khz: string, bits?: string | number | null) {
  const name = codec.startsWith("pcm_") ? "PCM" : codec.toUpperCase();
  if (bits && (name === "FLAC" || name === "ALAC" || name === "PCM")) {
    return `${name} ${bits}/${khz}`;
  }
  return `${name} ${khz} kHz`;
}

function barAudioFormat(item: Playable) {
  const stream = resolvedAudio(item)?.quality?.delivered;
  if (stream?.sample_rate) {
    return chipFormat(stream.codec, String(stream.sample_rate / 1000), stream.bit_depth);
  }
  // The native report starts with the decoded file's format, before the mixer and device.
  const decoded = nativeActive() ? engineFormat()?.split(" → ", 1)[0] : undefined;
  if (decoded) {
    const [codec, ...fields] = decoded.split(" · ");
    const rate = fields.find((field) => field.endsWith(" kHz"));
    const bits = fields.find((field) => field.endsWith("-bit"));
    if (rate) return chipFormat(codec, rate.slice(0, -4), bits?.slice(0, -4));
    if (codec) return codec.toUpperCase();
  }
  return stream?.label || trackQuality(item)?.toUpperCase() || "";
}

// The playing format as a chip. It opens track information above it, as Hibiki does.
function AudioInfo() {
  const format = computed(() => barAudioFormat(now()));
  const chip = computed(() => chipFits() && !!format());
  const open = signal(false);
  const label = () => {
    const quality = resolvedAudio(now())?.quality;
    const source = quality && !quality.original_audio ? "source " + quality.source.label : "";
    return ["Track info", format(), source].filter(Boolean).join(", ");
  };
  return (
    <Popover
      testID="track-info"
      accessibilityLabel={label()}
      hoverStyle={{ backgroundColor: ink.raised }}
      style={{ flexShrink: 0, borderRadius: radius.round }}
      open={open()}
      onOpenChange={(event) => open.set(event.open)}
      placement="top"
      align="center"
      offset={10}
      margin={12}
      popupStyle={{
        width: Math.min(400, windowSize().width - 24),
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
      }}
      trigger={chip()
        ? (
          <View
            style={[center, {
              minHeight: 34,
              maxWidth: 140,
              paddingHorizontal: 9,
              borderWidth: 1,
              borderColor: open() ? ink.accent : ink.rule,
              borderRadius: radius.round,
            }]}
          >
            <Text
              style={[type.mono, {
                fontSize: 10,
                color: open() ? ink.accent : ink.secondary,
                numberOfLines: 1,
              }]}
            >
              {format()}
            </Text>
          </View>
        )
        : (
          <View style={[center, { width: 44, height: 44, borderRadius: radius.round }]}>
            <Icon name="info" size={18} color={open() ? ink.accent : ink.text} />
          </View>
        )}
    >
      <TrackInfo close={() => open.set(false)} />
    </Popover>
  );
}

/** Track information: the track's tags, or how its file plays here. */
export function TrackInfo(p: { close: () => void }) {
  const tab = signal<"track" | "playback">("track");
  const onTrack = computed(() => tab() === "track");
  onEscape(p.close);
  const choice = (id: "track" | "playback", label: string) => (
    <Tap
      id={"track-info-" + id}
      label={label}
      selected={tab() === id}
      press={() => tab.set(id)}
      style={[center, {
        minHeight: 34,
        paddingHorizontal: 14,
        borderRadius: radius.round,
        backgroundColor: tab() === id ? ink.selected : ink.clear,
      }]}
    >
      <Text
        style={[type.label, { fontSize: 13, color: tab() === id ? ink.accent : ink.secondary }]}
      >
        {label}
      </Text>
    </Tap>
  );
  return (
    <View testID="track-info-panel">
      <View
        style={[row, {
          gap: 8,
          paddingLeft: 16,
          paddingRight: 7,
          paddingVertical: 4,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Text style={[type.title, { flex: 1, numberOfLines: 1 }]}>Track information</Text>
        <Circle
          id="track-info-close"
          label="Close track information"
          icon="close"
          size={17}
          press={p.close}
        />
      </View>
      <View style={[row, { gap: 4, paddingHorizontal: 12, paddingTop: 10 }]}>
        {choice("track", "Track")}
        {choice("playback", "Playback")}
      </View>
      <Scroll
        style={{ maxHeight: Math.max(160, windowSize().height - 280) }}
        contentStyle={{ padding: 16 }}
      >
        {onTrack() ? <TrackFacts item={now()} small /> : <PlaybackFacts />}
      </Scroll>
    </View>
  );
}

/** How the playing file reaches the speakers, and the server's plan for it. */
function PlaybackFacts() {
  const plan = () => planText(now());
  return (
    <View style={{ gap: 14 }}>
      <SignalPath item={now()} />
      {plan() ? <Facts rows={[["Playback", plan()]]} /> : null}
    </View>
  );
}

/** The loudness normalization applied, such as "Track gain · -6.2 dB". */
function loudnessText(item: Playable) {
  const level = resolvedAudio(item)?.loudness;
  if (!level || level.gain_db == null) return "";
  const mode = level.mode === "album" ? "Album gain" : "Track gain";
  return mode + " · " + level.gain_db.toFixed(1) + " dB";
}

/** How the server plays the item: "Direct play", or a conversion and its reasons. */
function planText(item: Playable) {
  const plan = resolvedAudio(item)?.playback.plan;
  if (!plan) return "";
  const actions = {
    direct: "Direct play",
    remux: "Remux",
    convert_audio: "Convert audio",
    transcode: "Transcode",
  };
  return [actions[plan.action], ...plan.reasons.map((reason) => reason.replaceAll("_", " "))]
    .join(" · ");
}

// The expanded view of the playing track: large cover, reactions, what
// plays next, and the file details, over a wash of the cover art.
export function NowPlayingView() {
  const p = () => now();
  const resolved = () => resolvedAudio(p());
  const trackRecord = () => latest(resolved()?.item ?? p().serverAudio);
  const lastPlayed = () => {
    const date = trackRecord()?.last_played_at;
    return date ? longDate(date.slice(0, 10)) : "";
  };
  const playbackPlan = () => planText(p());
  const loudness = () => loudnessText(p());
  const page = untracked(current);
  const view = page.views?.["now-playing"] ?? "next";
  const lyrics = () => (resolved()?.item ?? p().serverAudio)?.has_lyrics === true;
  const tab = () => view === "lyrics" && !lyrics() ? "next" : view;
  const choose = (value: string, id: string) => selectView("now-playing", value, "next", id);
  const lyricTab = () => (
    <Button
      small
      id="song-lyrics"
      selected={tab() === "lyrics"}
      label={tab() === "lyrics" ? "Hide lyrics" : "Lyrics"}
      press={() => choose(tab() === "lyrics" ? "next" : "lyrics", "song-lyrics")}
    />
  );
  onEscape(closeNowPlaying);
  const upcoming = () => queue().slice(queueIndex() + 1);
  return (
    <View style={[fill, { zIndex: 4 }]}>
      <View style={[row, { paddingHorizontal: inset(), paddingTop: 14, gap: 10 }]}>
        <Circle
          id="close-now-playing"
          label="Close now playing"
          icon="left"
          filled
          press={closeNowPlaying}
        />
        <Text style={[type.mono, { color: ink.accent }]}>NOW PLAYING</Text>
        <View style={{ flex: 1 }} />
        {compact() && lyrics() ? lyricTab() : null}
        {p().album || p().serverAudio?.kind === "track"
          ? <VisualizerButton open={() => choose("visualizer", "close-visualizer")} />
          : null}
      </View>
      <View
        style={{
          flex: 1,
          minHeight: 0,
          flexDirection: compact() ? "column" : "row",
          gap: compact() ? 20 : 56,
          paddingHorizontal: inset(),
          paddingVertical: 24,
          alignItems: compact() ? "center" : "stretch",
        }}
      >
        <View
          style={{
            flex: compact() && tab() !== "lyrics" ? undefined : 1,
            alignSelf: compact() && tab() === "lyrics" ? "stretch" : undefined,
            gap: 18,
            justifyContent: "center",
            alignItems: compact() ? "center" : "flex-start",
          }}
        >
          {compact() && tab() === "lyrics" && lyrics() ? <Lyrics id={p().serverAudio!.id} /> : (
            <View
              style={{ width: compact() ? 240 : Math.min(420, width() * 0.32), aspectRatio: 1 }}
            >
              {p().serverAudio && !p().image
                ? (
                  <View
                    style={[center, {
                      flex: 1,
                      borderRadius: radius.card,
                      backgroundColor: ink.selected,
                    }]}
                  >
                    <Icon name="music" size={76} color={ink.accent} />
                  </View>
                )
                : <ArtView src={p().image} radius={radius.card} />}
            </View>
          )}
          <View style={{ gap: 6, alignItems: compact() ? "center" : "flex-start" }}>
            <Text style={[type.display, { fontSize: compact() ? 28 : 40, numberOfLines: 2 }]}>
              {p().title}
            </Text>
            <Text style={[type.title, { color: ink.secondary }]}>
              {[p().artist?.title ?? p().subtitle, p().album?.title].filter(Boolean).join("  ·  ")}
            </Text>
            <PlayingFrom id="now-playing-source" />
            {playingQuality(p())
              ? <Text style={[type.mono, { color: ink.accent }]}>{playingQuality(p())}</Text>
              : null}
          </View>
          {p().album
            ? (
              <View style={row}>
                <Circle
                  id="now-love"
                  label={isLoved(trackId(p())) ? "Remove from loved songs" : "Love this song"}
                  icon={isLoved(trackId(p())) ? "heartFilled" : "heart"}
                  selected={isLoved(trackId(p()))}
                  color={isLoved(trackId(p())) ? ink.accent : ink.secondary}
                  press={() => love(p())}
                />
                <Reaction id={p().id} value={1} />
                <Reaction id={p().id} value={-1} />
                <AddToPlaylist ids={[trackId(p())]} />
              </View>
            )
            : null}
        </View>
        {!compact()
          ? (
            <View style={{ flex: 1, minWidth: 0, gap: 12 }}>
              <View style={[row, { gap: 6 }]}>
                <Button
                  small
                  id="now-up-next"
                  selected={tab() === "next"}
                  label={"Up next · " + upcoming().length}
                  press={() => choose("next", "now-up-next")}
                />
                <Button
                  id="song-details"
                  small
                  selected={tab() === "details"}
                  label="Details"
                  press={() => choose("details", "song-details")}
                />
                {lyrics() ? lyricTab() : null}
              </View>
              {tab() === "lyrics" && lyrics()
                ? <Lyrics id={p().serverAudio!.id} />
                : tab() === "next"
                ? (
                  <List
                    each={upcoming()}
                    style={{ flex: 1 }}
                    contentOffset={{ y: page.offsets["now-up-next"] ?? 0 }}
                    onScroll={(event) => {
                      page.offsets["now-up-next"] = event.offset.y;
                    }}
                    estimatedItemSize={62}
                    keyExtractor={(item, index) => item.id + "-" + index}
                  >
                    {(item, index) => (
                      <TrackRow
                        bare
                        number={index() + 1}
                        item={item()}
                        showArt
                        press={() => start(queue(), queueIndex() + 1 + index(), true)}
                      />
                    )}
                  </List>
                )
                : (
                  <Page id="now-details" flush>
                    <Facts
                      rows={[
                        [
                          "Track",
                          p().album
                            ? String(
                              p().album!.tracks.findIndex((t) => p().id.endsWith("/" + t.id)) + 1,
                            ) +
                              " of " +
                              p().album!.tracks.length
                            : "",
                        ],
                        [
                          "Album",
                          p().serverAudio?.parent_title ??
                            (p().album ? p().album!.title + "  ·  " + p().album!.year : ""),
                        ],
                        ["Artist", p().serverAudio?.creator ?? p().artist?.title ?? ""],
                        ["Length", time(length())],
                        ["Quality", playingQuality(p()) ?? ""],
                        ["Playback", playbackPlan()],
                        ["Loudness", loudness()],
                        ["Plays", String(trackRecord()?.play_count ?? "")],
                        ["Last played", lastPlayed()],
                        ["Released", p().album?.released ?? ""],
                      ]}
                    />
                    {p().serverAudio?.kind === "track"
                      ? <SongAnalysis id={p().serverAudio!.id} />
                      : null}
                  </Page>
                )}
            </View>
          )
          : null}
      </View>
    </View>
  );
}

export function AudioBar() {
  useNotices();
  clock();
  const live = () => !!now().live;
  const musicPlaying = computed(music);
  const dockFits = computed(musicDockFits);
  const routeKey = computed(() => current().key);
  const narrowTab = signal<MusicPanelTab | null>(null);
  effect(() => {
    routeKey();
    dockFits();
    musicPlaying();
    // Writing a signal in an effect reruns the graph; only clear an open tab.
    if (untracked(narrowTab) !== null) narrowTab.set(null);
  });

  const selectedTab = () => dockFits() ? panelOpen() ? musicPanel().tab : null : narrowTab();
  const selectPanel = (tab: MusicPanelTab) => {
    if (dockFits()) saveMusicPanel({ open: selectedTab() !== tab, tab });
    else narrowTab.set(selectedTab() === tab ? null : tab);
  };
  const queueSelected = () => musicPlaying() ? selectedTab() === "queue" : queueOpen();
  const dialogTab = () =>
    musicPlaying() ? dockFits() ? null : narrowTab() : compact() && queueOpen() ? "queue" : null;
  const closeDialog = () => {
    if (musicPlaying()) narrowTab.set(null);
    else queueOpen.set(false);
  };
  effect(() => {
    if (!queueRequested()) return;
    queueRequested.set(false);
    untracked(() => {
      if (!musicPlaying()) queueOpen.set(true);
      else if (dockFits()) saveMusicPanel({ open: true, tab: "queue" });
      else narrowTab.set("queue");
    });
  });

  const moreButton = computed(() =>
    !live() && (musicPlaying() || !showsSleep() || !showsEqualizer() || !showsExpand())
  );
  const sleepButton = computed(() => !live() && showsSleep());
  const visualizerButton = computed(() => musicPlaying() && showsVisualizer());
  const volumeButton = computed(() => live() || showsMute());
  const expandButton = computed(() => !live() && showsExpand());
  const lyricsButton = computed(() => musicPlaying() && showsLyrics());
  const more = () => (
    <More
      lyrics={selectedTab() === "lyrics"}
      toggleLyrics={() => selectPanel("lyrics")}
    />
  );
  const panelButtons = () => (
    <>
      <Toggle
        id="open-queue"
        label={queueSelected() ? "Hide queue" : "Show queue"}
        icon="queue"
        on={queueSelected()}
        press={() => musicPlaying() ? selectPanel("queue") : queueOpen.update((v) => !v)}
      />
      {lyricsButton()
        ? (
          <>
            <Toggle
              id="open-lyrics"
              label={selectedTab() === "lyrics" ? "Hide lyrics" : "Show lyrics"}
              icon="captions"
              on={selectedTab() === "lyrics"}
              press={() => selectPanel("lyrics")}
            />
            {compact() ? <AudioInfo /> : null}
          </>
        )
        : null}
    </>
  );
  // Shuffle and repeat are for music: audiobooks and podcasts play in
  // order, with their own speed and sleep controls below.
  const ordered = () => live() || spoken(now());
  // What stands beside the buttons has the same room on both sides, which
  // keeps Play in the middle.
  const transport = (
    <View style={[row, { gap: 6 }]}>
      <View style={barSide} />
      {!ordered() && !compact() && !tight()
        ? (
          <Toggle
            id="shuffle"
            label="Shuffle"
            icon="shuffle"
            on={shuffled()}
            press={toggleShuffle}
          />
        )
        : null}
      {!live() ? <Skip by={-1} /> : null}
      <Play />
      {!live() ? <Skip by={1} /> : null}
      {!ordered() && !compact() && !tight()
        ? (
          <Toggle
            id="repeat"
            label={repeat() === "off"
              ? "Repeat"
              : repeat() === "all"
              ? "Repeat one"
              : "Stop repeating"}
            icon={repeat() === "one" ? "repeatOne" : "repeat"}
            on={repeat() !== "off"}
            press={cycleRepeat}
          />
        )
        : null}
      <View style={[row, barSide]}>
        {musicPlaying() ? <AudioInfo /> : null}
        {!musicPlaying() && chipFits() && (live() || playingQuality(now()))
          ? (
            <Text
              style={[
                type.mono,
                {
                  marginLeft: 8,
                  fontSize: 10,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: radius.round,
                  borderWidth: 1,
                  borderColor: live() ? ink.poor : ink.rule,
                  color: live() ? ink.poor : ink.secondary,
                },
              ]}
            >
              {live() ? "● LIVE" : playingQuality(now())?.toUpperCase()}
            </Text>
          )
          : null}
      </View>
    </View>
  );
  return (
    <View
      style={{
        backgroundColor: ink.frame,
        paddingHorizontal: compact() ? 10 : 20,
        paddingVertical: 8,
      }}
    >
      <View style={[row, { gap: compact() ? 6 : 18 }]}>
        <NowPlaying />
        {compact()
          ? (
            <View style={[row, { gap: 2 }]}>
              <Play />
              {!live() ? <Skip by={1} /> : null}
            </View>
          )
          : (
            <View style={{ flexShrink: 0, width: barLayout().middle }}>
              {transport}
              {!live() ? <Scrubber /> : null}
              <ListeningControls />
            </View>
          )}
        {compact()
          ? (
            <Circle
              id="stop"
              label="Stop"
              icon="close"
              size={18}
              color={ink.secondary}
              press={stop}
            />
          )
          : null}
        {compact() ? null : (
          <View style={[row, barSide, { justifyContent: "flex-end", gap: 2 }]}>
            {moreButton() ? more() : null}
            {!live() ? <Equalizer /> : null}
            {sleepButton() ? <SleepTimer /> : null}
            {visualizerButton()
              ? (
                <Toggle
                  id="bar-visualizer"
                  label={showingVisualizer() ? "Close visualizer" : "Open visualizer"}
                  icon="activity"
                  on={showingVisualizer()}
                  press={toggleVisualizer}
                />
              )
              : null}
            {panelButtons()}
            <Devices />
            {volumeButton() ? <Volume /> : null}
            {expandButton()
              ? (
                <Toggle
                  id="open-now-playing"
                  label={nowOpen() ? "Close now playing" : "Open now playing"}
                  icon="expand"
                  on={nowOpen()}
                  press={toggleNowPlaying}
                />
              )
              : null}
            <Circle
              id="stop"
              label="Stop"
              icon="close"
              size={18}
              color={ink.secondary}
              press={stop}
            />
          </View>
        )}
      </View>
      {compact()
        ? (
          <View style={[row, { gap: 4, justifyContent: "space-between" }]}>
            <View style={{ flexShrink: 1 }}>
              <ListeningControls />
            </View>
            {!live()
              ? (
                <View style={row}>
                  {more()}
                  <Equalizer />
                  {panelButtons()}
                  <Devices />
                  <Toggle
                    id="open-now-playing"
                    label={nowOpen() ? "Close now playing" : "Open now playing"}
                    icon="expand"
                    on={nowOpen()}
                    press={toggleNowPlaying}
                  />
                </View>
              )
              : panelButtons()}
          </View>
        )
        : null}
      {compact() && !live()
        ? (
          <View style={[row, { gap: 12 }]}>
            <Scrubber />
          </View>
        )
        : null}
      {dialogTab()
        ? (
          <Modal
            label={dialogTab() === "queue" ? "Play queue" : "Lyrics"}
            title={dialogTab() === "queue" ? "Queue" : "Lyrics"}
            closeId={dialogTab() === "queue" ? "close-queue-dialog" : "close-lyrics-dialog"}
            actions={dialogTab() === "queue"
              ? (
                <PlayingFrom
                  id="queue-dialog-source"
                  close={closeDialog}
                  maxWidth={Math.min(280, width() - 172)}
                />
              )
              : undefined}
            tall
            close={closeDialog}
          >
            {dialogTab() === "queue" ? <QueuePanel dialog /> : <PanelLyrics />}
          </Modal>
        )
        : null}
    </View>
  );
}
const videoRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const speedLabel = (rate: number) => rate + "×";
const controlsFadeMs = 160;

type VideoChoice = { id: string; label: string; checked: boolean; detail?: string };

// A desktop Menu creates a second macOS window. Keep quality choices in the
// player window so moving between rows never changes the video window's focus.
function QualityChoices(p: {
  id: string;
  items: VideoChoice[];
  select: (id: string) => void;
  close: () => void;
}) {
  const nodes = new Map<string, ViewRef>();
  let focused = "";
  const step = (direction: number) => {
    const items = p.items;
    if (!items.length) return;
    const at = items.findIndex((item) => item.id === focused);
    nodes.get(items[(at + direction + items.length) % items.length].id)?.focus();
  };
  keymap.bind({ up: () => step(-1), down: () => step(1) }, { repeat: true });
  return (
    <Dialog
      open
      animation="none"
      accessibilityLabel="Video quality"
      closeOnBackdropPress
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropStyle={{ backgroundColor: ink.clear }}
      style={{
        flex: 1,
        alignItems: "flex-end",
        paddingTop: barHeight + 6,
        paddingHorizontal: compact() ? 6 : 22,
      }}
    >
      {/* The dialog fills the window, so its backdrop never hears a press. */}
      <View testID={p.id + "-away"} style={fill} onPress={p.close} />
      <View
        style={{
          width: 272,
          maxWidth: "100%",
          maxHeight: "92%",
          padding: 6,
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: ink.rule,
          backgroundColor: ink.raised,
        }}
      >
        <Scroll style={{ flexShrink: 1, minHeight: 0 }}>
          <Each of={p.items} key={(item) => item.id}>
            {(item, index) => (
              <View
                testID={p.id + "-" + item().id}
                role="menuitemradio"
                focusable
                accessibilityLabel={[item().label, item().detail].filter(Boolean).join(", ")}
                accessibilityState={{ checked: item().checked }}
                ref={(node) => {
                  const id = item().id;
                  nodes.set(id, node);
                  if (item().checked || (!index() && !p.items.some((choice) => choice.checked))) {
                    queueMicrotask(() => node.focus());
                  }
                }}
                onFocus={() => {
                  focused = item().id;
                }}
                onPress={() => {
                  const choice = item();
                  p.close();
                  if (!choice.checked) p.select(choice.id);
                }}
                style={[row, {
                  gap: 12,
                  paddingVertical: 9,
                  paddingHorizontal: 12,
                  borderRadius: radius.button,
                  cursor: "pointer",
                }]}
                hoverStyle={{ backgroundColor: ink.hover }}
                focusVisibleStyle={ring()}
              >
                <ChoiceLabel item={item()} />
              </View>
            )}
          </Each>
        </Scroll>
      </View>
    </Dialog>
  );
}

function ChoiceLabel(p: { item: VideoChoice }) {
  return (
    <>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[type.label, { color: p.item.checked ? ink.accent : ink.text }]}>
          {p.item.label}
        </Text>
        {p.item.detail ? <Text style={type.meta}>{p.item.detail}</Text> : null}
      </View>
      {p.item.checked ? <Icon name="check" size={14} color={ink.accent} /> : null}
    </>
  );
}

function VideoMenu(p: {
  id: string;
  label: string;
  value: string;
  open: boolean;
  toggle: (open: boolean) => void;
  items: VideoChoice[];
  select: (id: string) => void;
  badge?: boolean;
  placement: "top" | "bottom";
}) {
  const label = (
    <Text
      style={[type.mono, {
        color: p.badge ? ink.accent : ink.text,
        ...(p.badge
          ? {
            backgroundColor: ink.glass,
            borderRadius: radius.button,
            paddingVertical: 6,
            paddingHorizontal: 9,
          }
          : {}),
      }]}
    >
      {p.value}
    </Text>
  );
  const trigger = { minWidth: 44, height: 44, paddingHorizontal: 6, borderRadius: radius.round };
  if (platform.os === "macos" && p.id === "video-quality") {
    return (
      <>
        <Tap id={p.id} label={p.label} style={[center, trigger]} press={() => p.toggle(!p.open)}>
          {label}
        </Tap>
        {p.open
          ? (
            <QualityChoices
              id={p.id}
              items={p.items}
              select={p.select}
              close={() => p.toggle(false)}
            />
          )
          : null}
      </>
    );
  }
  return (
    <Menu
      accessibilityLabel={p.label}
      open={p.open}
      onOpenChange={(e) => p.toggle(e.open)}
      placement={p.placement}
      align="end"
      focusVisibleStyle={ring()}
      popupStyle={[menuSurface, { minWidth: p.badge ? 224 : 140 }]}
      trigger={<View testID={p.id} style={[center, trigger]}>{label}</View>}
    >
      <Each of={p.items} key={(item) => item.id}>
        {(item) => (
          <MenuRow
            id={p.id + "-" + item().id}
            single
            label={item().label}
            note={item().detail}
            checked={item().checked}
            run={() => p.select(item().id)}
          />
        )}
      </Each>
    </Menu>
  );
}

function ServerUpNext(
  p: {
    remote: ServerPlayback;
    item: Playable | null;
    waiting: boolean;
    focus: (inside: boolean) => void;
    restoreFocus: () => void;
  },
) {
  const offer = () => p.remote.source().up_next;
  const next = () => offer().item;
  const confirm = computed(() => {
    const u = offer();
    return p.remote.asked() === "confirm" || !!u.requires_confirmation ||
      (u.still_watching_after != null && (u.consecutive ?? 0) >= u.still_watching_after);
  });
  return (
    <UpNext
      title={p.item?.subtitle ?? [episodeCode(next()), next()?.title].filter(Boolean).join(" · ")}
      image={next()?.artwork?.still ?? p.item?.image ??
        next()?.artwork?.backdrop ?? undefined}
      confirm={confirm()}
      counting={autoplay() && offer().autoplay && p.remote.asked() !== "manual"}
      waiting={p.waiting || p.remote.busy()}
      focus={p.focus}
      restoreFocus={p.restoreFocus}
      play={(automatic) => void p.remote.next(automatic)}
      cancel={p.remote.cancelNext}
    />
  );
}

/** A menu above its button, so the picture stays in view while choosing. */
function TrackPanel(p: {
  title: string;
  anchor?: ViewRef;
  close: () => void;
  children?: JSX.Element;
}) {
  return (
    <Overlay
      anchor={p.anchor}
      placement="top"
      align="end"
      offset={10}
      margin={12}
      accessibilityLabel={p.title}
      onPressOutside={p.close}
      onCancel={p.close}
    >
      <View
        style={{
          minWidth: Math.min(380, windowSize().width - 24),
          maxWidth: windowSize().width - 24,
          maxHeight: windowSize().height * 0.7,
          backgroundColor: ink.surface,
          padding: 18,
          gap: 12,
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: ink.rule,
        }}
      >
        <View style={[row, { justifyContent: "space-between" }]}>
          <Text style={type.section}>{p.title}</Text>
          <Circle label={"Close " + p.title.toLowerCase()} icon="close" press={p.close} />
        </View>
        {p.children}
      </View>
    </Overlay>
  );
}

// The server lists a playback's tracks. A change asks it again, and the
// player either keeps its stream or opens the one it sends back.
const playingAudio = (remote: ServerPlayback) =>
  remote.source().audio_tracks.find((t) => t.selected)?.id ?? null;
const shownSubtitle = (remote: ServerPlayback) =>
  remote.source().subtitle_tracks.find((t) => t.selected)?.id ?? -1;
function chooseTracks(remote: ServerPlayback, audio: number | null, subtitle: number) {
  discardNext(remote.source().playback.id);
  void remote.setTracks(audio, subtitle);
}

function ServerAudioTracks(p: {
  remote: ServerPlayback;
  close: () => void;
}) {
  return (
    <Each of={p.remote.source().audio_tracks} key={(t) => String(t.id)}>
      {(t) => (
        <Option
          id={"audio-track-" + t().id}
          label={trackLabel(t(), "audio")}
          note={serverTrackNote(t())}
          selected={!!t().selected}
          focus={!!t().selected}
          press={() => {
            p.close();
            chooseTracks(p.remote, t().id, shownSubtitle(p.remote));
          }}
        />
      )}
    </Each>
  );
}

function ServerSubtitleTracks(p: { remote: ServerPlayback; close: () => void }) {
  const source = () => p.remote.source();
  const audioId = () => playingAudio(p.remote);
  const subtitleId = () => shownSubtitle(p.remote);
  const choose = (subtitle: number) => {
    p.close();
    chooseTracks(p.remote, audioId(), subtitle);
  };
  const file = () => source().versions.find((v) => v.selected)?.file_id;
  // The first press asks, the second deletes. A new download can use up the quota.
  const asking = signal("");
  const gone = signal<string[]>([]);
  const subtitleTracks = () =>
    source().subtitle_tracks.filter((t) => !t.downloaded || !gone().includes(t.downloaded.id));
  const discard = async (id: string, track: number) => {
    const from = untracked(file);
    if (!from) return;
    if (untracked(asking) !== id) return asking.set(id);
    asking.set("");
    try {
      if (untracked(subtitleId) === track) await p.remote.setTracks(untracked(audioId), -1);
      await deleteSubtitle(from, id);
      gone.update((all) => [...all, id]);
      notify("Deleted the subtitle");
    } catch (e) {
      notify("Could not delete the subtitle. " + describe(e), { tone: "poor" });
    }
  };
  return (
    <View style={{ gap: 4 }}>
      <FindSubtitles target={{ playback: source().playback.id }} select={choose} />
      <View style={{ height: 1, marginVertical: 6, backgroundColor: ink.rule }} />
      <Option
        id="subtitle-track-off"
        label="Off"
        selected={subtitleId() === -1}
        focus={subtitleId() === -1}
        press={() => choose(-1)}
      />
      <Each of={subtitleTracks()} key={(t) => String(t.id)}>
        {(t) => (
          <View>
            <Option
              id={"subtitle-track-" + t().id}
              label={trackLabel(t(), "subtitles")}
              note={serverTrackNote(t())}
              selected={!!t().selected}
              focus={!!t().selected}
              press={() => choose(t().id)}
            />
            {t().downloaded?.removable && file()
              ? (
                <Tap
                  id={"subtitle-delete-" + t().id}
                  label={(asking() === t().downloaded!.id ? "Confirm: delete " : "Delete ") +
                    trackLabel(t(), "subtitles")}
                  press={() => void discard(t().downloaded!.id, t().id)}
                  style={{ minHeight: 32, paddingHorizontal: 14, justifyContent: "center" }}
                  hover={{ opacity: 0.7 }}
                >
                  <Text
                    style={[type.meta, {
                      fontSize: 12,
                      color: asking() === t().downloaded!.id ? ink.accent : ink.muted,
                    }]}
                  >
                    {asking() === t().downloaded!.id ? "Delete for everyone?" : "Delete"}
                  </Text>
                </Tap>
              )
              : null}
          </View>
        )}
      </Each>
    </View>
  );
}

export function VideoPlayer() {
  const win = isAvailable ? currentWindow() : null;
  cleanup(() => {
    if (win?.state()?.mode === "fullScreen") win.setMode("normal");
  });
  return (
    <Each of={playing() ? [playing()] : []} key={(item) => item.id}>
      {(item) => <VideoTitle item={item()} />}
    </Each>
  );
}

const goesOn = "The video goes on from here by itself when it is back.";

function followVideo(
  remote: ServerPlayback,
  error: Signal<string>,
  buffering: () => boolean,
  height: () => number | undefined,
) {
  const recovering = signal(false);
  // The line delivers less than the video needs, although nothing is broken.
  // A reconnection is a new playback of the same stream.
  const streamOf = (source: ReturnType<ServerPlayback["source"]>) =>
    source.file_id + "/" + (source.playback.plan.quality ?? "auto");
  const streamId = computed(() => streamOf(remote.source()));
  const slow = linkedSignal(() => {
    streamId();
    return false;
  });
  let stream = {
    id: "",
    started: false,
    asked: false,
    waits: [] as { from: number; to: number }[],
  };
  effect(() => {
    const source = remote.source();
    if (stream.id !== streamOf(source)) {
      stream = { id: streamOf(source), started: false, asked: false, waits: [] };
    }
    const { waits } = stream;
    if (!buffering()) stream.started = true;
    // Waiting for the first picture says nothing about the line.
    if (!buffering() || !stream.started || stream.asked) return;
    if (paused() || error() || remote.busy()) return;
    const from = Date.now();
    let counts = true;
    const waited = waits.filter((wait) => wait.to > from - 120_000)
      .reduce((sum, wait) => sum + wait.to - wait.from, 0);
    const timer = setTimeout(async () => {
      const state = await sourceState(source.file_id);
      if (state !== "ready") {
        // The files or the server are away. That says nothing about the line.
        counts = false;
        waits.length = 0;
        return;
      }
      if (!active || stream.asked || untracked(streamId) !== stream.id) return;
      stream.asked = true;
      slow.set(true);
    }, Math.max(0, 8000 - waited));
    return () => {
      clearTimeout(timer);
      if (counts) waits.push({ from, to: Date.now() });
    };
  });
  // Why the player waits: the server is away, or its files are.
  const away = signal<Exclude<SourceState, "ready"> | null>(null);
  const sourceFile = computed(() => remote.source().file_id);
  const recovery = linkedSignal(() => {
    sourceFile();
    return "";
  });
  let failures = 0;
  let failedAt = 0;
  let file = "";
  let active = true;
  cleanup(() => {
    active = false;
  });
  effect(() => {
    const source = remote.source();
    const id = source.playback.id;
    if (source.file_id !== file) {
      file = source.file_id;
      failures = 0;
      failedAt = 0;
    }
    return () => discardNext(id);
  });
  effect(() => {
    const { playback, duration, up_next: next } = remote.source();
    const allowed = next.action === "next_part" ||
      (next.action === "next_episode" && next.autoplay && !next.requires_confirmation &&
        (next.consecutive ?? 0) < (next.still_watching_after ?? Infinity) && !remote.asked());
    if (
      !allowed || (paused() && !remote.episodeEnded?.()) || error() || remote.seekTarget() != null
    ) {
      discardNext(playback.id);
      return;
    }
    if (remote.busy() || buffering()) return;
    const at = Math.max(0, Math.round(position() * 1000));
    const left = Math.round(duration * 1000) - at;
    const episode = next.action === "next_episode" && next.show_at_ms != null &&
      at >= next.show_at_ms - 3000;
    if (left > 0 && (left <= 15_000 || episode) && at > 0) prepareNext(playback.id, at, height());
  });
  effect(() => {
    const source = remote.source();
    if (paused() || error() || remote.busy() || remote.seekTarget() != null) return;
    if (remote.episodeEnded?.()) return;
    // A picture that stands still without a word is no better than one that waits.
    const at = position();
    const patience = buffering() ? 30_000 : 15_000;
    const timer = setTimeout(() => {
      if (active && untracked(remote.source) === source && untracked(position) === at) {
        error.set("The stream stopped receiving data.");
      }
    }, patience);
    return () => clearTimeout(timer);
  });
  // Keep the existing renewal queue responsible for progress and ticket
  // changes. A second failure on the same original asks for compatible output.
  effect(() => {
    const source = remote.source();
    if (!error() || remote.busy() || remote.seekTarget() != null || recovering()) return;
    if (remote.episodeEnded?.()) return;
    const at = untracked(position);
    if (at >= failedAt + 30) failures = 0;
    if (failures >= 2) return;
    let stopped = false;
    let waited = false;
    const wanted = () =>
      active && !stopped && untracked(remote.source) === source && !!untracked(error) &&
      !untracked(remote.busy);
    const attempt = async () => {
      // A new stream cannot help while nobody can read the file. Ask until the
      // line is back, so that playing goes on without anybody at the controls.
      const state = await sourceState(source.file_id);
      if (!wanted()) return;
      if (state !== "ready") {
        waited = true;
        away.set(state);
        timer = setTimeout(attempt, 5000);
        return;
      }
      away.set(null);
      if (!waited) {
        failedAt = at;
        failures++;
      }
      recovering.set(true);
      // A copied stream fails like the original file when the codec does not play.
      const convert = failures === 2 && source.playback.plan.action !== "transcode" &&
        source.playback.plan.quality !== "original";
      if (convert) requestCompatibleStream(source.playback.id);
      recovery.set(convert ? "Requested server conversion" : "Requested renewal at " + time(at));
      try {
        await remote.restartAt(at);
        if (active && untracked(remote.source).playback.id !== source.playback.id) {
          recovery.set("Renewed at " + time(at));
        }
      } finally {
        if (active) recovering.set(false);
      }
    };
    let timer = setTimeout(attempt, failures ? 3000 : 800);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });
  return {
    recovering,
    recovery,
    away: () => error() ? away() : null,
    slow: () => slow() && !error(),
    keepQuality: () => slow.set(false),
  };
}

function VideoTitle(p: { item: Playable }) {
  const remote = p.item.serverVideo;
  const browser = platform.os === "web";
  const web = browser && remote ? webSession(remote) : null;
  const native = browser ? null : nativeSession(remote);
  const rate = signal(1);
  if (remote) {
    remote.monitor(endRevokedStream);
    cleanup(remote.close);
    effect(() => {
      if (!paused()) remote.resumeEpisode?.();
    });
  }
  if (native) {
    followStore(native);
    effect(() => Video.setSpeed(native.id, rate()));
  } else if (!remote) {
    effect(() => {
      if (paused()) return;
      const timer = setInterval(tick, 1000 / rate());
      return () => clearInterval(timer);
    });
  }
  const marker = computed(() => {
    const at = position() * 1000;
    return remote?.source().playback.markers.find((m) => at >= m.start_ms && at < m.end_ms);
  });
  const menu = signal<"audio" | "captions" | "speed" | "quality" | "version" | null>(null);
  const stats = signal(false);
  const muted = native?.muted ?? signal(false);
  const toggleMute = () => muted.update((m) => !m);
  const changeVolume = (by: number) => {
    muted.set(false);
    nudgeVolume(by);
  };
  const opening = () => !!native?.opening();
  const buffering = native ? () => native.opening() || native.buffering() : web?.buffering;
  const error = native?.error ?? web?.error;
  const reliability = remote && error && buffering
    ? followVideo(remote, error, buffering, () => native?.preferredHeight)
    : undefined;
  const win = isAvailable ? currentWindow() : null;
  const full = () => win?.state()?.mode === "fullScreen";
  const toggleFull = () => win?.setMode(full() ? "normal" : "fullScreen");
  const length = () => native?.duration() ?? web?.duration() ?? p.item.duration;
  const next = () => queue()[queueIndex() + 1];
  const upNext = computed(() => {
    if (!remote) return false;
    const offer = remote.source().up_next;
    if (offer.action !== "next_episode") return false;
    if (remote.episodeEnded?.()) return true;
    if (autoplay() && offer.autoplay) return false;
    return (offer.show_at_ms != null && position() * 1000 >= offer.show_at_ms) ||
      (length() > 0 && position() >= length() - 0.5);
  });
  const sampleUpNext = computed(() =>
    !remote && !!p.item.episode && !!next()?.episode &&
    paused() && length() > 0 && position() >= length()
  );
  const showMarker = computed(() =>
    !!(native || web) && !menu() && !remote?.busy() && !remote?.episodeEnded?.() && !!marker()
  );
  // Only the renderer's end event commits a multipart transition. A slider
  // seek or late clock tick from the old part cannot advance the new one.
  const seekRenderer: ((seconds: number, near?: boolean) => void) | undefined = native
    ? (seconds, near) => seekNative(native, seconds, near)
    : web?.seek;
  const go = seek;
  if (seekRenderer) {
    const transport = {
      duration: length,
      rate,
      seek(seconds: number, near?: boolean) {
        if (remote?.qualitySwitch?.()) return;
        remote?.resumeEpisode?.();
        seekRenderer(seconds, near);
      },
    };
    videoTransport.set(transport);
    cleanup(() => {
      if (untracked(videoTransport) === transport) videoTransport.set(null);
    });
  }
  const audioTracks = () => native?.tracks().filter((t) => t.kind === "audio") ?? [];
  const subtitleTracks = () => native?.tracks().filter((t) => t.kind === "sub") ?? [];
  const audioCount = () =>
    remote
      ? remote.source().audio_tracks.length
      : native
      ? audioTracks().length
      : web
      ? 0
      : audioOptions().length;
  // Bitmap and styled subtitles bring their own look.
  const plainSubtitles = () => {
    const codec = remote
      ? remote.source().subtitle_tracks.find((t) => t.selected)?.codec
      : subtitleTracks().find((t) => t.selected)?.codec;
    return !/pgs|dvd_sub|dvb|xsub|ass|ssa/.test(codec ?? "");
  };
  // Other versions of the playing part; a multipart work lists each part's own.
  const versions = () => {
    const source = remote?.source();
    return source ? source.versions.filter((v) => v.part_index === source.part_index) : [];
  };
  const captioned = () =>
    remote
      ? !!remote.source().playback.plan.burn_subtitle ||
        remote.source().subtitle_tracks.some((t) => t.selected)
      : native
      ? subtitleTracks().some((t) => t.selected)
      : sampleSubtitle() !== "Off";
  const plan = () => remote?.source().playback.plan;
  const output = () => plan()?.output;
  const activeHeight = computed(() => {
    const current = plan();
    const singleStreamHeight = (current?.renditions?.length ?? 0) <= 1
      ? current?.output?.height
      : undefined;
    return native?.liveStats()?.height || web?.dimensions()?.height || singleStreamHeight;
  });
  const currentMode = () => plan()?.quality ?? "auto";
  const qualityOptions = () => plan()?.quality_options ?? [];
  const switchingQuality = () => !!remote?.qualitySwitch?.();
  /** The best quality that needs clearly less than what plays now. */
  const lighter = () => {
    const now = plan()?.kbps ?? 0;
    const current = qualityOptions().find((option) => option.id === currentMode())?.max_kbps;
    const limit = Math.min(now || Infinity, current || Infinity) * 0.8;
    return qualityOptions().find((option) => !!option.max_kbps && option.max_kbps <= limit);
  };
  const tooSlow = computed(() => !!reliability?.slow() && !switchingQuality());
  const activePicture = () => {
    const height = activeHeight();
    return height ? height + "p" : "";
  };
  const qualityBadge = () => {
    const mode = currentMode();
    const label = mode === "auto" ? "Auto" : mode === "original" ? "Original" : mode;
    const picture = activePicture();
    return !compact() && picture && mode !== picture ? label + " · " + picture : label;
  };
  // Snapshot the bitrate on opening. Live measurements belong in Stats and
  // must not rebuild a menu while the pointer or keyboard is moving over it.
  const qualityItems = computed(() => {
    const bitrate = menu() === "quality" && native
      ? formatBitrate(untracked(native.liveStats)?.videoBitrate)
      : "";
    return qualityOptions().map((option) => {
      const checked = option.id === currentMode();
      const measured = checked ? bitrate : "";
      const planned = option.max_kbps ? formatBitrate(option.max_kbps * 1000) + " cap" : "";
      return {
        id: option.id,
        label: option.label,
        checked,
        detail: [
          checked && activePicture() ? "Playing " + activePicture() : "",
          measured || planned,
          !checked && option.output?.dynamic_range !== "unknown"
            ? dynamicRangeLabel(option.output?.dynamic_range)
            : "",
        ].filter(Boolean).join(" · "),
      };
    });
  });
  const details = computed(() => {
    if (remote) {
      const stats = native?.liveStats();
      const displayedRange = stats?.outputRange;
      return [
        stats?.videoFormat || output()?.video_codec,
        stats?.audioCodecName || output()?.audio_codec,
        displayedRange,
      ]
        .filter((value) => value && value !== "Unknown").join("  ·  ");
    }
    return native ? nativeQuality(native) : playing().file ? quality(playing().file!) : "";
  });
  // Skip each intro and recap once, so going back to watch one works.
  const skipped = signal<SkipMarker | null>(null);
  const passed = new Set<string>();
  let skippedTimer: ReturnType<typeof setTimeout> | undefined;
  const forgetSkip = () => {
    clearTimeout(skippedTimer);
    skipped.set(null);
  };
  cleanup(() => clearTimeout(skippedTimer));
  effect(() => {
    const m = marker();
    const skips = m?.kind === "preview" ? skipPreviews() : m?.kind !== "credits" && skipIntros();
    if (!m || !skips || !showMarker() || paused()) return;
    // The native renderer can lose a seek that arrives before the file opens.
    if (native?.buffering()) return;
    const file = untracked(() => remote?.source().versions.find((v) => v.selected)?.file_id);
    const key = [file, m.kind, m.start_ms].join(":");
    if (passed.has(key)) return;
    passed.add(key);
    queueMicrotask(() => {
      go(m.end_ms / 1000);
      skipped.set(m);
      clearTimeout(skippedTimer);
      skippedTimer = setTimeout(forgetSkip, 8000);
    });
  });
  const topFocus = signal(false);
  const bottomFocus = signal(false);
  const statsFocus = signal(false);
  const nextFocus = signal(false);
  const markerFocus = linkedSignal(() => {
    marker();
    menu();
    return false;
  });
  const height = signal(0);
  const width = signal(0);
  const footerHeight = signal(106);
  let stage: ViewRef | undefined;
  let audioButton: ViewRef | undefined;
  let captionButton: ViewRef | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backButton: ViewRef | undefined;
  let hiddenAtPress = false;
  const hasKeyboardFocus = () =>
    inputModality() === "keyboard" &&
    (topFocus() || bottomFocus() || statsFocus() || nextFocus() || markerFocus());
  const held = () => paused() || !!menu() || hasKeyboardFocus() || !!error?.();
  // Pause, menu and keyboard focus changes start a fresh idle interval.
  const idle = linkedSignal(() => {
    held();
    return false;
  });
  const controls = () => held() || !idle();
  const faded = linkedSignal(() => {
    controls();
    return false;
  });
  const scheduleHide = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (topFocus() || bottomFocus() || markerFocus()) stage?.focus();
      idle.set(true);
    }, 3000);
  };
  const activity = () => {
    // Menu, pause and keyboard focus already pin the controls on screen.
    if (untracked(held)) return;
    if (untracked(idle)) idle.set(false);
    scheduleHide();
  };
  effect(() => {
    if (!held()) scheduleHide();
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (controls() || reduceMotion()) return;
    const timer = setTimeout(() => faded.set(true), controlsFadeMs);
    return () => clearTimeout(timer);
  });
  const chromeVisible = () => controls() || (!reduceMotion() && !faded());
  // Keep the controls in the accessibility tree while their opacity fades.
  const chrome = (): ViewStyle => ({
    opacity: controls() ? 1 : 0,
    pointerEvents: controls() ? "auto" : "none",
    transitionProperty: "opacity",
    transitionDuration: reduceMotion() ? 0 : controlsFadeMs,
  });
  // Every file has its own timing, so the next one starts at zero.
  const timing = signal({ id: "", subtitle: 0, audio: 0 });
  const timed = () => timing().id === playing().id ? timing() : { subtitle: 0, audio: 0 };
  const subtitleDelay = () => timed().subtitle;
  const audioDelay = () => timed().audio;
  const setTiming = (change: { subtitle?: number; audio?: number }) =>
    timing.set({ ...timed(), ...change, id: playing().id });
  /** How far the captions move up to clear the controls, in points. */
  const subtitleLift = (stage: number) => {
    const codec = native?.tracks().find((t) => t.kind === "sub" && t.selected)?.codec ?? "";
    // Bitmap and styled subtitles stay inside the picture, so a black bar below
    // it and their own margin already clear some of the controls. Plain text is
    // drawn at the bottom of the window, where libmpv leaves a smaller margin.
    if (!/pgs|dvd_sub|dvb|xsub|ass|ssa/.test(codec)) {
      return Math.max(0, footerHeight() - stage * 0.03);
    }
    const stats = native?.liveStats();
    const picture = stats?.width && stats.height ? width() * stats.height / stats.width : stage;
    return Math.max(
      0,
      footerHeight() - Math.max(0, (stage - picture) / 2) - Math.min(stage, picture) * 0.05,
    );
  };
  if (native) {
    effect(() => {
      const stage = height() || 750;
      Video.setSubtitlePosition(
        native.id,
        chromeVisible() ? Math.max(0, 100 - 100 * subtitleLift(stage) / stage) : 100,
      );
    });
    // The same sizes as Heya's own captions (17, 22 and 30 points), with
    // Medium as libmpv's own.
    effect(() => {
      Video.setSubtitleScale(
        native.id,
        { Small: 17 / 22, Medium: 1, Large: 30 / 22 }[subtitleSize()],
      );
    });
    effect(() => Video.setSubtitleStyle(native.id, shownSubtitleStyle()));
    effect(() => Video.setSubtitleDelay(native.id, subtitleDelay()));
    effect(() => Video.setAudioDelay(native.id, audioDelay()));
  }
  // In the audio and subtitle menus the arrow keys walk the tracks and settings, as
  // the ten-foot layout does elsewhere, instead of seeking: a remote has no Tab.
  effect(() => {
    if (menu() !== "captions" && menu() !== "audio") return;
    const move = (direction: Direction) => () => {
      void moveFocus(direction, { x: 0, y: 0, w: windowSize().width, h: windowSize().height });
    };
    return keymap.bind(
      { up: move("up"), down: move("down"), left: move("left"), right: move("right") },
      { when: "notEditing" },
    );
  });
  const setMenu = (id: "speed" | "quality" | "version", open: boolean) => {
    if (!open && menu() === id) closedAt = Date.now();
    if (open || menu() === id) menu.set(open ? id : null);
  };
  let closedAt = 0;
  const closeMenu = () => {
    closedAt = Date.now();
    const open = menu();
    menu.set(null);
    const button = open === "captions" ? captionButton : open === "audio" ? audioButton : undefined;
    if (button) queueMicrotask(() => returnFocus(button));
  };
  // A click on the picture closes an open menu, and pauses or plays otherwise.
  // The second click of a double click takes the first one's pause back.
  const pressPicture = (event?: PressEvent) => {
    stage?.focus();
    if (untracked(menu)) return closeMenu();
    // The controls take clicks a moment after they appear. A quick click on one
    // lands here: it never pauses, and on Back it goes back.
    if (
      event?.clickCount && !hiddenAtPress &&
      (event.position.y < barHeight || event.position.y > height() - footerHeight())
    ) {
      const { x, y } = event.pagePosition;
      void backButton?.measure().then((m) => {
        if (!m) return;
        const { x: left, y: top } = m.pagePosition;
        const { width: w, height: h } = m.bounds.size;
        if (x >= left && x <= left + w && y >= top && y <= top + h) stop();
      });
      return;
    }
    // Space on the focused picture arrives here as a press without a click.
    if (!event?.clickCount && platform.os !== "ios" && platform.os !== "android") {
      activity();
      return togglePause();
    }
    // The same click may have closed the menu already.
    if (
      Date.now() - closedAt < 300 || !event?.clickCount || platform.os === "ios" ||
      platform.os === "android"
    ) return;
    togglePause();
    if (event.clickCount === 2 && win) toggleFull();
  };
  const shortcut = (action: () => void) => () => {
    activity();
    if (!menu()) action();
  };
  onEscape(() => (menu() ? closeMenu() : full() ? toggleFull() : stop()));
  // A button that was clicked leaves Space to this, as in the music player.
  keymap.bind("space", shortcut(togglePause), { when: "notEditing", overFocused: "pointer" });
  keymap.bind(
    {
      left: shortcut(() => go(position() - 10)),
      right: shortcut(() => go(position() + 10)),
      k: shortcut(togglePause),
      j: shortcut(() => go(position() - 10)),
      l: shortcut(() => go(position() + 10)),
      // The ten-foot layout moves the focus with these.
      ...(tv() ? {} : {
        up: shortcut(() => changeVolume(0.05)),
        down: shortcut(() => changeVolume(-0.05)),
      }),
    },
    { when: "notEditing", repeat: true },
  );
  keymap.bind(
    {
      home: shortcut(() => go(0)),
      end: shortcut(() => go(length())),
      i: shortcut(() => {
        statsFocus.set(false);
        stats.update((v) => !v);
      }),
      m: shortcut(toggleMute),
      ...(win ? { f: shortcut(toggleFull) } : {}),
    },
    { when: "notEditing" },
  );
  const heading = (
    <View style={[row, { flex: 1, gap: 12, paddingHorizontal: compact() ? 6 : 22 }]}>
      <Circle
        id="close-player"
        label="Close player"
        icon="back"
        node={(node) => {
          backButton = node;
        }}
        press={stop}
      />
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{playing().title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {native
            ? [playing().subtitle, chapterAt(native)?.title].filter(Boolean).join("  ·  ")
            : playing().subtitle}
        </Text>
      </View>
      {!compact() && details()
        ? <Text style={[type.mono, { color: ink.secondary }]}>{details().toUpperCase()}</Text>
        : null}
      {remote && (native || web) && qualityOptions().length > 0
        ? (
          <VideoMenu
            label={"Video quality, " + qualityBadge()}
            id="video-quality"
            value={qualityBadge()}
            badge
            placement="bottom"
            open={menu() === "quality"}
            toggle={(open) => setMenu("quality", open && !remote.busy())}
            items={qualityItems()}
            select={(id) => {
              const option = qualityOptions().find((item) => item.id === id);
              if (option) void remote.setQuality?.(option.id, position);
            }}
          />
        )
        : native && remote && remote.source().renditions.length > 1
        ? (
          <VideoMenu
            label="Video quality"
            id="video-quality"
            value={native.rendition() === null
              ? "Auto"
              : (remote.source().renditions[native.rendition()!]?.height ??
                native.preferredHeight) + "p"}
            placement="bottom"
            open={menu() === "quality"}
            toggle={(open) => setMenu("quality", open)}
            items={[
              { id: "auto", label: "Automatic", checked: native.rendition() === null },
              ...remote.source().renditions.map((r, i) => ({
                id: String(i),
                label: r.height + "p · " + (r.kbps / 1000).toFixed(1) + " Mbps",
                checked: native.rendition() === i,
              })),
            ]}
            select={(id) => setNativeRendition(native, id === "auto" ? null : Number(id))}
          />
        )
        : (
          <Text style={type.eyebrow}>
            {remote ? "HEYA SERVER" : native ? "SAMPLE VIDEO" : "PREVIEW"}
          </Text>
        )}
    </View>
  );
  return (
    <View
      testID="video-player"
      style={{ flex: 1, backgroundColor: ink.stage, cursor: controls() ? "default" : "none" }}
      focusable
      ref={(node) => {
        stage = node;
        queueMicrotask(() => node.focus());
      }}
      onPress={pressPicture}
      onPressDown={() => {
        hiddenAtPress = !untracked(controls);
        activity();
      }}
      onMouseMove={activity}
      onKeyDown={activity}
      onLayout={(e) => {
        height.set(e.bounds.size.height);
        width.set(e.bounds.size.width);
      }}
    >
      <View style={fill}>
        {!native && !web ? <ArtView src={p.item.image} fit="contain" transparent /> : null}
        {native ? <NativeVideo session={native} /> : null}
        {web ? web.render(rate, muted, p.item.title) : null}
        <View
          style={[
            fill,
            chrome(),
            native || web
              ? { top: "auto", height: footerHeight(), backgroundImage: ink.videoScrim }
              : { backgroundImage: ink.bottom },
            { pointerEvents: "none" },
          ]}
        />
      </View>
      {web?.renderCaptions(height, () => chromeVisible() ? footerHeight() : 0)}
      <View
        style={chrome()}
        onFocusIn={() => topFocus.set(true)}
        onFocusOut={() => topFocus.set(false)}
      >
        {win
          ? (
            <TitleBar style={{ height: barHeight, backgroundColor: ink.darkGlass }}>
              {heading}
            </TitleBar>
          )
          : (
            <View style={[row, { height: barHeight, backgroundColor: ink.darkGlass }]}>
              {heading}
            </View>
          )}
      </View>
      {/* A note about the server stays in the corner, clear of the picture. */}
      {remote?.warning()
        ? (
          <View
            testID="video-warning"
            accessibilityLiveRegion="polite"
            style={{
              position: "absolute",
              // The Up next card takes the right corner. A narrow window has room below it.
              top: barHeight + 12 + (upNext() && compact() ? 160 : 0),
              ...(upNext() ? { left: compact() ? 12 : 22 } : { right: compact() ? 12 : 22 }),
              maxWidth: Math.min(360, width() - 24),
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: radius.round,
              backgroundColor: ink.darkGlass,
              pointerEvents: "none",
            }}
          >
            <Text style={type.meta}>{remote.warning()}</Text>
          </View>
        )
        : null}
      <View style={[center, { flex: 1 }]}>
        {remote && !native && !web
          ? (
            <Text style={type.body}>
              The native player could not start. Close the player and try again.
            </Text>
          )
          : null}
        {(buffering?.() || native?.jumping() || remote?.busy()) && !error?.()
          ? (
            <View style={{ pointerEvents: "none" }} accessibilityLiveRegion="polite">
              <Text
                style={[type.mono, { color: ink.text, backgroundColor: ink.darkGlass, padding: 8 }]}
              >
                {switchingQuality()
                  ? "Changing video quality…"
                  : opening()
                  ? "OPENING…"
                  : native?.jumping()
                  ? "JUMPING…"
                  : "BUFFERING…"}
              </Text>
            </View>
          )
          : null}
        {reliability?.recovering() ? <Text style={type.meta}>Reconnecting…</Text> : error?.()
          ? (
            <View
              accessibilityLiveRegion="assertive"
              style={{
                maxWidth: 460,
                margin: 18,
                padding: 18,
                gap: 10,
                borderRadius: radius.card,
                backgroundColor: ink.glass,
                borderWidth: 1,
                borderColor: ink.rule,
              }}
            >
              <Text style={type.title}>
                {reliability?.away()
                  ? "Waiting for the connection"
                  : playing().title + " could not play"}
              </Text>
              <Text style={type.meta}>
                {reliability?.away() === "server"
                  ? "The server does not answer. " + goesOn
                  : reliability?.away() === "files"
                  ? "The server cannot reach its files. " + goesOn
                  : error()}
              </Text>
              <View style={[row, { gap: 8 }]}>
                <Button
                  small
                  primary
                  id="retry-playback"
                  icon="restart"
                  label="Try again"
                  press={() => native ? retry(native) : web?.retry()}
                />
                <Button small label="Close player" press={stop} />
              </View>
            </View>
          )
          : null}
      </View>
      {tooSlow()
        ? (
          <View
            testID="slow-line"
            accessibilityLiveRegion="polite"
            style={[row, {
              alignSelf: "center",
              maxWidth: "92%",
              flexWrap: "wrap",
              gap: 10,
              marginBottom: 12,
              paddingVertical: 8,
              paddingHorizontal: 14,
              borderRadius: radius.card,
              backgroundColor: ink.glass,
              borderWidth: 1,
              borderColor: ink.rule,
            }]}
          >
            <Text style={[type.label, { flexShrink: 1 }]}>
              The connection is too slow for this quality.
            </Text>
            {lighter()
              ? (
                <Button
                  small
                  primary
                  id="lower-quality"
                  label={"Use " + lighter()!.label}
                  press={() => {
                    const option = lighter();
                    stage?.focus();
                    if (option) void remote?.setQuality?.(option.id, position);
                  }}
                />
              )
              : null}
            <Button
              small
              id="keep-quality"
              label={lighter() ? "Keep quality" : "Close"}
              press={() => {
                stage?.focus();
                reliability?.keepQuality();
              }}
            />
          </View>
        )
        : null}
      {showMarker()
        ? (
          <View
            style={[row, { justifyContent: "flex-end", paddingRight: inset(), paddingBottom: 12 }]}
            accessibilityLiveRegion="polite"
            onFocusIn={() => markerFocus.set(true)}
            onFocusOut={() => markerFocus.set(false)}
          >
            <Button
              primary
              id="skip-marker"
              label={"Skip " + marker()!.kind}
              press={() => {
                const m = marker();
                if (!m) return;
                stage?.focus();
                // Credits before a preview lead to the preview, unless previews are skipped too.
                const preview = !skipPreviews() &&
                  remote?.source().playback.markers.some((other) =>
                    other.kind === "preview" && other.start_ms >= m.end_ms - 1000
                  );
                if (
                  (m.kind === "preview" || (m.kind === "credits" && !preview)) &&
                  remote?.source().up_next.action === "next_episode"
                ) {
                  paused.set(true);
                  remote.update(length(), true);
                  remote.ended();
                } else go(m.end_ms / 1000);
              }}
            />
          </View>
        )
        : null}
      {skipped() && !showMarker() && !menu()
        ? (
          <View
            style={[row, { justifyContent: "flex-end", paddingRight: inset(), paddingBottom: 12 }]}
            accessibilityLiveRegion="polite"
            onFocusIn={() => markerFocus.set(true)}
            onFocusOut={() => markerFocus.set(false)}
          >
            <Button
              id="watch-marker"
              icon="restart"
              label={"Watch " + skipped()!.kind}
              press={() => {
                const m = skipped();
                forgetSkip();
                stage?.focus();
                if (m) go(m.start_ms / 1000);
              }}
            />
          </View>
        )
        : null}
      {remote && upNext()
        ? (
          <ServerUpNext
            remote={remote}
            item={upNextItem()}
            waiting={!!error?.()}
            focus={nextFocus.set}
            restoreFocus={() => stage?.focus()}
          />
        )
        : sampleUpNext()
        ? (
          <UpNext
            title={next()?.subtitle ?? ""}
            image={next()?.image}
            counting={autoplay()}
            waiting={false}
            focus={nextFocus.set}
            restoreFocus={() => stage?.focus()}
            play={() => advance(1)}
            cancel={() => {}}
          />
        )
        : null}
      {!native && !remote && sampleSubtitle() !== "Off"
        ? (
          <View
            style={[center, {
              position: "absolute",
              bottom: 22 + (chromeVisible() ? footerHeight() : 0),
              left: 0,
              right: 0,
              pointerEvents: "none",
            }]}
          >
            <SubtitleText
              testID="subtitle-text"
              text={sampleSubtitle().startsWith("Danish")
                ? "Eksempel på undertekster"
                : "Subtitle preview"}
            />
          </View>
        )
        : null}
      <View
        style={[chrome(), { paddingHorizontal: inset(), paddingBottom: 18 }]}
        // Clicks on the timeline and between the buttons must not reach the
        // picture, where a click pauses.
        focusable={false}
        onPress={() => {}}
        onLayout={(e) => footerHeight.set(e.bounds.size.height)}
        onFocusIn={() => bottomFocus.set(true)}
        onFocusOut={() => bottomFocus.set(false)}
      >
        <View style={[row, { height: 44 }]}>
          <VideoTimeline
            session={native}
            fileId={remote?.source().file_id}
            duration={length()}
            move={(seconds) => go(seconds, true)}
            offset={remote?.source().offset}
            total={remote?.source().total}
          />
        </View>
        <View
          style={[row, {
            gap: compact() ? 2 : 10,
            justifyContent: "space-between",
            flexWrap: "wrap",
          }]}
        >
          <View style={[row, { gap: compact() ? 2 : 10 }]}>
            {remote?.source().previous
              ? (
                <Circle
                  id="previous-episode"
                  label="Previous episode"
                  icon="prev"
                  disabled={remote.busy()}
                  press={() => void remote.previous?.()}
                />
              )
              : null}
            <Play />
            {remote?.source().up_next.action === "next_episode"
              ? (
                <Circle
                  id="next-episode"
                  label={remote.source().up_next.item?.kind === "movie"
                    ? "Next title"
                    : "Next episode"}
                  icon="next"
                  disabled={remote.busy()}
                  press={() => void remote.next(false)}
                />
              )
              : null}
            <Button label="−10 s" small press={() => go(position() - 10)} />
            <Button label="+10 s" small press={() => go(position() + 10)} />
            {queue().length > 1 ? <Skip by={1} /> : null}
          </View>
          <View style={[row, { gap: compact() ? 2 : 10, marginLeft: "auto" }]}>
            <View
              style={[row, { gap: 2 }]}
              onWheel={(e) => changeVolume(-e.delta.y * (e.deltaMode === "lines" ? 0.05 : 0.004))}
            >
              <Circle
                id="video-mute"
                label={muted() ? "Unmute" : "Mute"}
                icon={muted() || !volume() ? "mute" : "volume"}
                selected={muted()}
                press={toggleMute}
              />
              {compact() || tv() ? null : (
                <VolumeSlider
                  value={muted() ? 0 : volume()}
                  width={84}
                  change={(value) => {
                    muted.set(false);
                    volume.set(value);
                  }}
                />
              )}
            </View>
            <Circle
              id="stats"
              label={stats() ? "Hide statistics" : "Show statistics"}
              icon="info"
              selected={stats()}
              press={() => {
                statsFocus.set(false);
                stats.update((v) => !v);
              }}
            />
            <VideoMenu
              id="video-speed"
              label={"Playback speed, " + speedLabel(rate())}
              value={speedLabel(rate())}
              placement="top"
              open={menu() === "speed"}
              toggle={(open) => setMenu("speed", open)}
              items={videoRates.map((value) => ({
                id: String(value),
                label: speedLabel(value),
                checked: rate() === value,
              }))}
              select={(id) => rate.set(Number(id))}
            />
            {remote && versions().length > 1
              ? (
                <VideoMenu
                  id="video-version"
                  label="Play version"
                  value="VERSION"
                  placement="top"
                  open={menu() === "version"}
                  toggle={(open) => setMenu("version", open)}
                  items={versions().map((v) => ({
                    id: v.file_id,
                    label: versionLabel(v),
                    checked: v.selected,
                  }))}
                  select={(id) => {
                    if (!versions().find((v) => v.file_id === id)?.selected) {
                      discardNext(remote.source().playback.id);
                      void remote.playVersion(id);
                    }
                  }}
                />
              )
              : null}
            {audioCount()
              ? (
                <Circle
                  id="audio"
                  label="Audio"
                  icon="audio"
                  node={(v) => {
                    audioButton = v;
                  }}
                  press={() => menu.set("audio")}
                />
              )
              : null}
            <Circle
              id="captions"
              label="Subtitles"
              icon="captions"
              selected={captioned()}
              node={(v) => {
                captionButton = v;
              }}
              press={() => menu.set("captions")}
            />
            {win
              ? (
                <Circle
                  id="fullscreen"
                  label={full() ? "Exit full screen" : "Full screen"}
                  icon="expand"
                  selected={full()}
                  press={toggleFull}
                />
              )
              : null}
          </View>
        </View>
      </View>
      {stats()
        ? (
          <Stats
            session={native?.id ?? null}
            nativeStats={native?.liveStats()}
            rate={rate()}
            web={!!web}
            webDimensions={web?.dimensions()}
            server={remote
              ? { plan: remote.source().playback.plan, summary: remote.source().summary }
              : undefined}
            recovery={reliability?.recovery()}
            duration={length()}
            focus={statsFocus.set}
            close={() => {
              statsFocus.set(false);
              stats.set(false);
            }}
          />
        )
        : null}
      {menu() === "audio"
        ? (
          <TrackPanel title="Audio" anchor={audioButton} close={closeMenu}>
            <Scroll
              style={{ flexShrink: 1 }}
              contentStyle={{ gap: 4 }}
              keyboardShouldPersistTaps="handled"
            >
              {remote
                ? <ServerAudioTracks remote={remote} close={closeMenu} />
                : native
                ? (
                  <Each of={audioTracks()} key={(t) => String(t.id)}>
                    {(t, i) => (
                      <Option
                        id={"audio-" + i()}
                        label={trackName(t())}
                        note={trackNote(t())}
                        selected={t().selected}
                        focus={t().selected}
                        press={() => {
                          Video.setAudioTrack(native.id, t().id);
                          closeMenu();
                        }}
                      />
                    )}
                  </Each>
                )
                : (
                  <Each of={audioOptions()} key={(a) => streamName(a) + a.codec}>
                    {(a, i) => (
                      <Option
                        id={"audio-" + i()}
                        label={streamName(a())}
                        note={[a().codec, a().channels].filter(Boolean).join(" ")}
                        selected={i() === audioTrack()}
                        focus={i() === audioTrack()}
                        press={() => {
                          audioTrack.set(i());
                          closeMenu();
                        }}
                      />
                    )}
                  </Each>
                )}
            </Scroll>
            {native
              ? (
                <Timing
                  name="audio"
                  label="Audio timing"
                  steps={[0.05]}
                  value={audioDelay()}
                  choose={(audio) => setTiming({ audio })}
                />
              )
              : null}
          </TrackPanel>
        )
        : null}
      {menu() === "captions"
        ? (
          <TrackPanel title="Subtitles" anchor={captionButton} close={closeMenu}>
            {remote
              ? (
                <Scroll style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                  <ServerSubtitleTracks remote={remote} close={closeMenu} />
                </Scroll>
              )
              : native
              ? (
                <Scroll style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                  <View style={{ gap: 4 }}>
                    <Option
                      id="subtitle-Off"
                      label="Off"
                      selected={!captioned()}
                      focus={!captioned()}
                      press={() => {
                        Video.setSubtitleTrack(native.id, null);
                        closeMenu();
                      }}
                    />
                    <Each
                      of={subtitleTracks()}
                      key={(t) => String(t.id)}
                    >
                      {(t) => (
                        <Option
                          id={"subtitle-" + trackName(t())}
                          label={trackName(t())}
                          note={trackNote(t())}
                          selected={t().selected}
                          focus={t().selected}
                          press={() => {
                            Video.setSubtitleTrack(native.id, t().id);
                            closeMenu();
                          }}
                        />
                      )}
                    </Each>
                  </View>
                </Scroll>
              )
              : web
              ? (
                <Text style={type.body}>
                  These subtitles are part of the current video stream.
                </Text>
              )
              : (
                <Scroll style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                  <View style={{ gap: 4 }}>
                    <Each of={subtitleOptions()}>
                      {(lang) => (
                        <Option
                          id={"subtitle-" + lang()}
                          label={lang()}
                          selected={lang() === sampleSubtitle()}
                          focus={lang() === sampleSubtitle()}
                          press={() => {
                            sampleSubtitle.set(lang());
                            closeMenu();
                          }}
                        />
                      )}
                    </Each>
                  </View>
                </Scroll>
              )}
            {/* Keep the menu open so the viewer can compare the choices. */}
            <SubtitleChoice
              name="size"
              choices={subtitleSizes}
              value={subtitleSize()}
              choose={subtitleSize.set}
            />
            {plainSubtitles()
              ? (
                <SubtitleChoice
                  name="style"
                  choices={subtitleStyles}
                  value={shownSubtitleStyle()}
                  choose={subtitleStyle.set}
                />
              )
              : null}
            {native
              ? (
                <Timing
                  name="subtitle"
                  label="Subtitle timing"
                  steps={[0.1, 1]}
                  value={subtitleDelay()}
                  choose={(subtitle) => setTiming({ subtitle })}
                />
              )
              : null}
          </TrackPanel>
        )
        : null}
    </View>
  );
}
