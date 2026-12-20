import { FindSubtitles } from "./Tracks";
import { Image, List, Scroll, Text, View, cleanup, computed, effect, fontScale, inputModality, keymap, linkedSignal, platform, signal, untracked, type Signal, type ViewRef, type ViewStyle } from "nsh";
import { Dialog, Menu, MenuButton, MenuItem, Slider, TitleBar } from "nsh/base";
import { currentWindow, isAvailable } from "nsh/desktop";
import { Video } from "heya-native";
import { longDate, time, trackQuality, type Playable } from "../library";
import {
  audioRate,
  audioTrack,
  advance,
  canAdvance,
  clearUpcoming,
  createPlaylist,
  bands,
  cycleRepeat,
  equalizer,
  isLoved,
  moveInQueue,
  musicRates,
  newPlaylistName,
  openPlaylist,
  playlistNameProblem,
  presets,
  nowOpen,
  notice,
  type EditFailure,
  playNext,
  playlists,
  react,
  reactions,
  removeFromQueue,
  restoreToQueue,
  sleep,
  openAlbum,
  openAudiobook,
  openTitle,
  queueOpen,
  repeat,
  shuffled,
  trackId,
  toggleShuffle,
  volume,
  videoTransport,
  paused,
  playing,
  position,
  queue,
  queueIndex,
  seek,
  start,
  stop,
  endRevokedStream,
  subtitleSize,
  tick,
  togglePause,
  length,
  upNextItem,
} from "../store";
import type { Stream } from "../model";
import {
  barHeight,
  center,
  compact,
  fill,
  ink,
  inset,
  radius,
  reduceMotion,
  reduceTransparency,
  ring,
  row,
  type,
  width,
} from "../theme";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import { Facts, Section } from "../components/Details";
import { onEscape } from "../components/Escape";
import { Page } from "../components/Layout";
import { hydrate, latest } from "../api/catalog";
import { hasQueue, resumeQueue } from "../api/userState";
import { activeAudio, analysis, audioQuality, similar, type Analysis } from "../api/music";
import { Modal } from "../components/Modal";
import { Icon, type SymbolName } from "../components/Icon";
import { TrackRow } from "../components/Tracks";
import { Action, Actions, NameField, addSongs, love, tell } from "../components/Cards";
import { notify } from "../components/Toast";
import { fixtures } from "../api/client";
import {
  chapterAt,
  followStore,
  nativeQuality,
  setNativeRendition,
  nativeSession,
  retry,
  NativeVideo,
  VideoTimeline,
  seekNative,
  trackName,
  trackNote,
} from "./NativeVideo";
import { Stats } from "./Stats";
import { webSession } from "./WebVideo";
import { ListeningControls } from "../components/ListeningControls";
import { useArt } from "../api/artwork";
import { pendingAudio, retryAudio } from "./ServerAudio";
import { Lyrics } from "./Lyrics";
import { engineError } from "./audio";
import { episodeCode, playbackNotice, type ServerPlayback } from "../api/library";
import { discardNext, prepareNext, requestCompatibleStream, trackLabel, trackNote as serverTrackNote, versionLabel } from "../api/play";
import { VisualizerButton, VisualizerView, WaveformSeek, visualizerOpen } from "./Visualizer";

// The fixture clock belongs to the mounted transport. A native video
// session reports positions instead (NativeVideo.tsx).
function clock() {
  effect(() => {
    if (paused() || playing()?.live) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });
}
function Play() {
  return (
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
  return <>{now().album || now().serverAudio?.kind === "track" ? <WaveformSeek height={32} /> : <Timeline />}</>;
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

// Near the end of an episode, show what plays next and offer it now.
function UpNext(p: { item: Playable; left: number; focus: (inside: boolean) => void }) {
  cleanup(() => p.focus(false));
  return (
    <View
      style={[
        row,
        {
          position: "absolute",
          right: inset(),
          // Keep the offer above subtitles.
          top: barHeight + 18,
          gap: 14,
          padding: 12,
          width: compact() ? 300 : 380,
          borderRadius: radius.card,
          backgroundColor: ink.glass,
          borderWidth: 1,
          borderColor: ink.rule,
        },
      ]}
      onFocusIn={() => p.focus(true)}
      onFocusOut={() => p.focus(false)}
    >
      <View style={{ width: compact() ? 96 : 128, aspectRatio: 16 / 9 }}>
        <ArtView src={p.item.image} radius={radius.art} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={[type.mono, { color: ink.accent }]}>UP NEXT · {p.left} S</Text>
        <Text style={[type.title, { numberOfLines: 2 }]}>{p.item.subtitle}</Text>
        <Button small primary id="play-next" icon="play" label="Play now" press={() => advance(1)} />
      </View>
    </View>
  );
}

// The bar stays mounted for a moment after playback stops; read a blank
// item then rather than the missing one.
const blank: Playable = { id: "", title: "", subtitle: "", duration: 0 };
const now = () => playing() ?? blank;

function Toggle(p: { id: string; label: string; icon: SymbolName; on: boolean; press: () => void }) {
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
// Scrolling over the volume changes it, as in the old client.
// The bar between compact and wide: below `roomy` the reactions, equalizer,
// and sleep timer fold into the More menu; below `tight` shuffle and repeat
// join them and the volume keeps only its icon (the wheel still turns it).
const roomy = () => width() >= 1340 * Math.max(1, fontScale());
const tight = () => width() < 1000 * Math.max(1, fontScale());

function Volume() {
  let before = 0.8;
  const nudge = (by: number) => volume.set(Math.round(Math.max(0, Math.min(1, volume() + by)) * 100) / 100);
  return (
    <View style={[row, { gap: 2 }]} onWheel={(e) => nudge(-e.delta.y * (e.deltaMode === "lines" ? 0.05 : 0.004))}>
      <Circle
        id="mute"
        label={volume() ? "Mute" : "Unmute"}
        icon={volume() ? "volume" : "mute"}
        size={18}
        color={ink.secondary}
        press={() => {
          if (volume()) {
            before = volume();
            volume.set(0);
          } else volume.set(before || 0.8);
        }}
      />
      {!tight() ? (
        <Slider
          accessibilityLabel="Volume"
          style={{ width: roomy() ? 92 : 64, height: 32 }}
          min={0}
          max={1}
          step={0.05}
          value={volume()}
          onChange={(e) => {
            if (typeof e.value === "number") volume.set(e.value);
          }}
          trackStyle={{ height: 32, justifyContent: "center" }}
          indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
          rangeStyle={{ backgroundColor: ink.secondary, borderRadius: 2 }}
          thumbStyle={{ width: 10, height: 10, backgroundColor: ink.text, borderRadius: 5 }}
        />
      ) : null}
      {roomy() ? (
        <Text style={[type.mono, { width: 34, textAlign: "right", fontSize: 10 }]}>
          {Math.round(volume() * 100)}%
        </Text>
      ) : null}
    </View>
  );
}
// Title, artist, and album of the playing track, each a link where the
// library has the page.
function NowPlaying() {
  const p = () => now();
  return (
    <View style={[row, { flex: 1, minWidth: 0, gap: 12 }]}>
      <Tap
        label={p().album ? "Open " + p().album!.title : p().title}
        disabled={!p().album && !p().audiobook}
        press={() => (p().audiobook ? openAudiobook(p().audiobook!) : openAlbum(p().artist!, p().album!))}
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
        {p().serverAudio && !p().image ? (
          <Icon name="music" size={28} color={ink.accent} />
        ) : (
          <ArtView src={p().image} radius={7} />
        )}
      </Tap>
      <View style={{ flexShrink: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{p().title}</Text>
        <View style={[row, { gap: 5 }]}>
          {p().artist ? (
            <Tap label={"Open " + p().artist!.title} press={() => openTitle(p().artist!)} hover={{ opacity: 0.75 }}>
              <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>{p().artist!.title}</Text>
            </Tap>
          ) : (
            <Text style={[type.meta, { numberOfLines: 1 }]}>{p().subtitle}</Text>
          )}
          {p().album && !compact() ? (
            <>
              <Text style={type.meta}>·</Text>
              <Tap
                label={"Open " + p().album!.title}
                press={() => openAlbum(p().artist!, p().album!)}
                hover={{ opacity: 0.75 }}
              >
                <Text style={[type.meta, { numberOfLines: 1 }]}>{p().album!.title}</Text>
              </Tap>
            </>
          ) : null}
        </View>
      </View>
      {p().album && compact() ? <Love item={p()} /> : null}
      {p().album && !compact() ? (
        <View style={row}>
          <AddToPlaylist ids={[trackId(p())]} />
          <Love item={p()} />
          {roomy() ? <Reaction id={p().id} value={1} /> : null}
          {roomy() ? <Reaction id={p().id} value={-1} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Love(p: { item: Playable }) {
  const on = () => isLoved(trackId(p.item));
  return (
    <Circle
      id="love"
      label={on() ? "Remove from loved songs" : "Love this song"}
      icon={on() ? "heartFilled" : "heart"}
      size={18}
      selected={on()}
      color={on() ? ink.accent : ink.secondary}
      press={() => love(p.item)}
    />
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

// Adds songs to a playlist, or to a new one, from a native menu.
export function AddToPlaylist(p: { ids: string[] }) {
  return (
    <MenuButton
      accessibilityLabel="Add to playlist"
      testID="add-to-playlist"
      items={[
        ...playlists().map((list) => ({
          id: list.id,
          label: list.name,
          checked: p.ids.every((id) => list.tracks.includes(id)),
        })),
        { id: "new", label: "New playlist" },
      ]}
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
    <Modal form label={p.title} title={p.title} eyebrow="Playlist" closeId="close-playlist-name" close={p.close} width={460}>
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
          hint={fixtures() ? "Up to 120 characters." : "Leave it empty for the next New playlist number."}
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

/** What follows the pointer while a song is dragged to a new place. */
export function DragLabel(p: { text: string }) {
  return (
    <View
      style={{
        maxWidth: 280,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: radius.button,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
      }}
    >
      <Text style={[type.label, { numberOfLines: 1 }]}>{p.text}</Text>
    </View>
  );
}
/** Where a dragged song lands: a line above or below the row under the pointer. */
export function DropLine(p: { below: boolean }) {
  return (
    <View
      style={[
        { position: "absolute", left: 8, right: 8, height: 2, borderRadius: 1, backgroundColor: ink.accent, pointerEvents: "none" },
        p.below ? { bottom: 0 } : { top: 0 },
      ]}
    />
  );
}

// Ten bands with presets; turning a band switches the preset to Custom.
const eqOpen = signal(false);
function Equalizer() {
  const set = (band: number, gain: number) =>
    equalizer.update((e) => ({
      ...e,
      on: true,
      preset: "Custom",
      gains: e.gains.map((g, i) => (i === band ? gain : g)),
    }));
  return (
    <>
      {roomy() ? (
        <Toggle
          id="equalizer"
          label="Equalizer"
          icon="equalizer"
          on={equalizer().on}
          press={() => eqOpen.set(true)}
        />
      ) : null}
      {eqOpen() ? (
        <Modal
          label="Equalizer"
          title="Equalizer"
          eyebrow={equalizer().on ? equalizer().preset : "Off"}
          closeId="close-equalizer"
          close={() => eqOpen.set(false)}
          actions={
            <Button
              small
              id="equalizer-power"
              selected={equalizer().on}
              label={equalizer().on ? "On" : "Off"}
              press={() => equalizer.update((e) => ({ ...e, on: !e.on }))}
            />
          }
        >
          <View style={{ gap: 14 }}>
            <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
              <Each of={Object.keys(presets)}>
                {(name) => (
                  <Button
                    small
                    id={"preset-" + name()}
                    selected={equalizer().preset === name()}
                    label={name()}
                    press={() => equalizer.set({ on: true, preset: name(), gains: presets[name()] })}
                  />
                )}
              </Each>
            </View>
            <View style={{ gap: 4, opacity: equalizer().on ? 1 : 0.5 }}>
              <Each of={bands}>
                {(band, i) => (
                  <View style={[row, { gap: 12 }]}>
                    <Text style={[type.mono, { width: 34, textAlign: "right" }]}>{band()}</Text>
                    <Slider
                      accessibilityLabel={band() + " hertz"}
                      style={{ flex: 1, height: 28 }}
                      min={-12}
                      max={12}
                      step={1}
                      value={equalizer().gains[i()]}
                      onChange={(e) => {
                        if (typeof e.value === "number") set(i(), e.value);
                      }}
                      trackStyle={{ height: 28, justifyContent: "center" }}
                      indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
                      rangeStyle={{ backgroundColor: ink.accent, borderRadius: 2 }}
                      thumbStyle={{ width: 12, height: 12, backgroundColor: ink.text, borderRadius: 6 }}
                    />
                    <Text style={[type.time, { width: 44, textAlign: "right", color: ink.secondary }]}>
                      {(equalizer().gains[i()] > 0 ? "+" : "") + equalizer().gains[i()] + " dB"}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </View>
        </Modal>
      ) : null}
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
  sleep.set(id === "off" ? null : id === "track" ? { kind: "track" } : { kind: "minutes", left: Number(id) * 60 });

function SleepTimer() {
  const label = () => {
    const t = sleep();
    if (!t) return "";
    if (t.kind === "track")
      return now().audiobook ? "END OF CHAPTER" : now().episode ? "END OF EPISODE" : "END OF TRACK";
    return Math.floor(t.left / 60) + ":" + String(t.left % 60).padStart(2, "0");
  };
  return (
    <MenuButton
      accessibilityLabel={sleep() ? "Sleep timer, " + label() : "Sleep timer"}
      testID="sleep-timer"
      items={sleepItems()}
      onSelect={(e) => chooseSleep(e.id)}
      style={[row, center, { gap: 5, minWidth: 40, height: 40, paddingHorizontal: 8, borderRadius: radius.round }]}
    >
      <Icon name="moon" size={17} color={sleep() ? ink.accent : ink.secondary} />
      {sleep() ? <Text style={[type.mono, { color: ink.accent, fontSize: 10 }]}>{label()}</Text> : null}
    </MenuButton>
  );
}

const music = () => !!now().album || now().serverAudio?.kind === "track";
// What the bar has no room for on narrower windows, in one native menu, and
// the music speed at every width. A speed other than 1× shows on the button.
function More() {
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
      items={[
        ...(tight()
          ? [
              { id: "shuffle", label: "Shuffle", checked: shuffled() },
              {
                id: "repeat",
                label: "Repeat",
                singleSelection: true,
                items: repeats.map((r) => ({ id: r.id, label: r.label, checked: repeat() === r.value })),
              },
            ]
          : []),
        ...(now().album && !roomy()
          ? [
              { id: "up", label: "More like this", checked: reaction() === 1 },
              { id: "down", label: "Less like this", checked: reaction() === -1 },
            ]
          : []),
        ...(music()
          ? [
              {
                id: "speed",
                label: "Speed",
                singleSelection: true,
                items: musicRates.map((r) => ({ id: "speed-" + r, label: speedLabel(r), checked: audioRate() === r })),
              },
            ]
          : []),
        ...(!roomy()
          ? [
              { id: "equalizer", label: "Equalizer…" },
              {
                id: "sleep",
                label: "Sleep timer",
                singleSelection: true,
                items: sleepItems().map((i) => ({ ...i, id: "sleep-" + i.id })),
              },
            ]
          : []),
      ]}
      onSelect={(e) => {
        if (e.id === "up") react(id(), 1);
        else if (e.id === "down") react(id(), -1);
        else if (e.id === "equalizer") eqOpen.set(true);
        else if (e.id === "shuffle") toggleShuffle();
        else if (e.id.startsWith("repeat-")) repeat.set(repeats.find((r) => r.id === e.id)!.value);
        else if (e.id.startsWith("sleep-")) chooseSleep(e.id.slice(6));
        else if (e.id.startsWith("speed-")) audioRate.set(Number(e.id.slice(6)));
      }}
      style={[row, center, { gap: 5, minWidth: 40, height: 40, paddingHorizontal: 8, borderRadius: radius.round }]}
    >
      <Icon
        name="more"
        size={18}
        color={fast() || (!roomy() && (sleep() || reaction())) ? ink.accent : ink.secondary}
      />
      {fast() ? (
        <Text testID="music-speed" style={[type.mono, { color: ink.accent, fontSize: 10 }]}>
          {speedLabel(audioRate())}
        </Text>
      ) : null}
    </MenuButton>
  );
}

const isSong = (p: Playable) => !!p.album || p.serverAudio?.kind === "track";
const queued = (value: unknown) => typeof value === "object" && value !== null && "queued" in value;
const queueCount = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
// The queue beside the page on wide windows, or in a dialog with its own
// title and close button on narrow ones: now playing, then what follows. An upcoming item moves by drag, or with
// Move up and Move down in its menu (a secondary click, a long press, or
// Shift+F10 on the focused row).
export function QueuePanel(p: { dialog?: boolean }) {
  const upcoming = () => queue().slice(queueIndex() + 1);
  const at = (index: number) => queueIndex() + 1 + index;
  const songs = () => queue().slice(queueIndex()).filter(isSong);
  const naming = signal(false);
  const over = signal<{ at: number; below: boolean } | null>(null);
  const dragged = (value: unknown) =>
    queued(value) ? upcoming().findIndex((q) => q.id === (value as { queued: string }).queued) : -1;
  // Each edit shows at once and is announced once the server applied it.
  // Undo puts removed items back before the item that followed them.
  const undo = (items: Playable[], before: Playable | null) => () => void restoreToQueue(items, before).then((f) => tell(f));
  const remove = (index: number) => {
    const item = upcoming()[index];
    const before = upcoming()[index + 1] ?? null;
    if (!item) return;
    void removeFromQueue(at(index)).then((failed) =>
      tell(failed, "", () =>
        notify("Removed " + item.title + " from the queue", { action: { label: "Undo", run: undo([item], before) } }),
      ),
    );
  };
  const next = (index: number) => {
    void playNext(at(index)).then((failed) => tell(failed, "", () => notify("Queued to play next")));
  };
  const move = (index: number, by: number) => {
    const item = upcoming()[index];
    void moveInQueue(at(index), at(index + by)).then((failed) =>
      tell(failed, "", () => notify("Moved " + item.title + (by < 0 ? " up" : " down"))),
    );
  };
  const clear = () => {
    const removed = upcoming();
    if (!removed.length) return;
    void clearUpcoming().then((failed) =>
      tell(failed, "", () =>
        notify("Removed " + queueCount(removed.length, "item") + " from Up next", {
          action: { label: "Undo", run: undo(removed, null) },
        }),
      ),
    );
  };
  const saveButton = () =>
    songs().length ? (
      <Circle id="save-queue" label="Save queue as playlist" icon="plus" press={() => naming.set(true)} />
    ) : null;
  const save = async (name: string) => {
    const list = songs();
    const made = await createPlaylist(name, list.map(trackId));
    if (made.failure) return made.failure;
    notify("Saved " + queueCount(list.length, "song") + " to " + made.name, {
      tone: "good",
      action: {
        label: "Open",
        run: () => {
          if (compact()) queueOpen.set(false);
          openPlaylist(made.id!);
        },
      },
    });
    return null;
  };
  return (
    <View
      style={
        p.dialog
          ? { flex: 1, minHeight: 0 }
          : { width: 360, backgroundColor: ink.sidebar, borderLeftWidth: 1, borderColor: ink.rule, paddingTop: 14 }
      }
    >
      {p.dialog ? null : (
        <View style={[row, { gap: 2, paddingHorizontal: 16 }]}>
          <Text style={[type.section, { flex: 1 }]}>Queue</Text>
          {saveButton()}
          <Circle id="close-queue" label="Close queue" icon="close" press={() => queueOpen.set(false)} />
        </View>
      )}
      <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}>
        <View style={[row, { justifyContent: "space-between", minHeight: p.dialog ? 44 : undefined }]}>
          <Text style={[type.mono, { color: ink.accent }]}>NOW PLAYING</Text>
          {p.dialog ? saveButton() : null}
        </View>
        <View style={[row, { gap: 12 }]}>
          <View style={{ width: 52, height: 52 }}>
            <ArtView src={now().image} radius={6} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[type.title, { numberOfLines: 1, color: ink.accent }]}>{now().title}</Text>
            <Text style={[type.meta, { numberOfLines: 1 }]}>{now().subtitle}</Text>
          </View>
        </View>
        <View style={[row, { justifyContent: "space-between", marginTop: 6 }]}>
          <Text style={type.mono}>UP NEXT · {upcoming().length}</Text>
          <Button small quiet id="clear-upcoming" label="Clear upcoming" disabled={!upcoming().length} press={clear} />
        </View>
      </View>
      <List
        each={upcoming()}
        style={{ flex: 1 }}
        estimatedItemSize={62}
        keyExtractor={(item, index) => item.id + "-" + index}
        contentStyle={{ paddingHorizontal: 6, paddingBottom: 20 }}
      >
        {(item, index) => (
          <Actions
            trigger={
              <View
                testID={"queue-row-" + index()}
                dragValue={{ queued: item().id }}
                dragPreview={<DragLabel text={item().title} />}
                canDrop={queued}
                onDragOver={(e) => over.set({ at: index(), below: dragged(e.value) < index() })}
                onDragLeave={() => {
                  if (over()?.at === index()) over.set(null);
                }}
                onDrop={(e) => {
                  over.set(null);
                  const from = dragged(e.value);
                  if (from >= 0) void moveInQueue(at(from), at(index())).then((f) => tell(f));
                }}
                style={row}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <TrackRow bare number={index() + 1} item={item()} showArt press={() => start(queue(), at(index()), true)} />
                </View>
                {index() > 0 ? (
                  <Circle
                    id={"queue-next-" + index()}
                    label={"Play " + item().title + " next"}
                    icon="playNext"
                    size={15}
                    color={ink.muted}
                    press={() => next(index())}
                  />
                ) : null}
                <Circle
                  id={"queue-remove-" + index()}
                  label={"Remove " + item().title + " from the queue"}
                  icon="close"
                  size={14}
                  color={ink.muted}
                  press={() => remove(index())}
                />
                {over()?.at === index() ? <DropLine below={over()!.below} /> : null}
              </View>
            }
          >
            {index() > 0 ? <Action icon="playNext" label="Play next" run={() => next(index())} /> : null}
            {index() > 0 ? <Action icon="sort" label="Move up" run={() => move(index(), -1)} /> : null}
            {index() < upcoming().length - 1 ? (
              <Action icon="sort" label="Move down" run={() => move(index(), 1)} />
            ) : null}
            <Action icon="close" label="Remove from queue" run={() => remove(index())} />
          </Actions>
        )}
      </List>
      {naming() ? (
        <PlaylistName
          title="Save queue as playlist"
          action="Save playlist"
          initial={untracked(newPlaylistName)}
          close={() => naming.set(false)}
          save={save}
        />
      ) : null}
    </View>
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
    untracked(() => notify(n.text, { tone: n.tone, action: n.again ? { label: "Try again", run: n.again } : undefined }));
  });
}

export function IdleBar(p: { shuffle: () => void }) {
  useNotices();
  return (
    <View
      style={[
        row,
        {
          gap: 14,
          backgroundColor: ink.nav,
          borderTopWidth: 1,
          borderTopColor: ink.rule,
          paddingHorizontal: compact() ? 10 : 20,
          paddingVertical: 10,
        },
      ]}
    >
      <View
        style={[
          center,
          {
            width: compact() ? 40 : 52,
            height: compact() ? 40 : 52,
            borderRadius: 7,
            backgroundColor: ink.surface,
          },
        ]}
      >
        <Icon name="music" size={20} color={ink.muted} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[type.title, { color: ink.secondary }]}>Nothing playing</Text>
        <Text style={type.meta}>Choose a song, or shuffle your library.</Text>
      </View>
      {hasQueue() ? <Button small icon="play" label="Resume queue" press={() => void resumeQueue()} /> : null}
      <Button small icon="shuffle" id="idle-shuffle" label="Shuffle library" press={p.shuffle} />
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
        if (rows.length)
          void hydrate(rows.slice(0, 8).map((r) => r.id)).then(
            (page) => {
              if (active) related.set(page.tracksOn("results"));
            },
            () => {},
          );
      },
      () => {},
    );
    return () => {
      active = false;
    };
  });
  return (
    <>
      {profile() ? (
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
      ) : null}
      {related().length ? (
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
      ) : null}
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
  const playbackPlan = () => {
    const plan = resolved()?.playback.plan;
    if (!plan) return "";
    const actions = { direct: "Direct play", remux: "Remux", convert_audio: "Convert audio", transcode: "Transcode" };
    return [actions[plan.action], ...plan.reasons.map((reason) => reason.replaceAll("_", " "))].join(" · ");
  };
  const loudness = () => {
    const level = resolved()?.loudness;
    if (!level || level.gain_db == null) return "";
    const mode = level.mode === "album" ? "Album gain" : "Track gain";
    return mode + " · " + level.gain_db.toFixed(1) + " dB";
  };
  const art = useArt(() => p().image);
  const tab = signal<"next" | "details" | "lyrics">("next");
  const lyrics = () => (resolved()?.item ?? p().serverAudio)?.has_lyrics === true;
  effect(() => {
    if (!lyrics() && tab() === "lyrics")
      queueMicrotask(() => {
        if (!lyrics() && tab() === "lyrics") tab.set("next");
      });
  });
  const lyricTab = () => (
    <Button
      small
      id="song-lyrics"
      selected={tab() === "lyrics"}
      label="Lyrics"
      press={() => tab.set(tab() === "lyrics" ? "next" : "lyrics")}
    />
  );
  onEscape(() => nowOpen.set(false));
  const upcoming = () => queue().slice(queueIndex() + 1);
  return (
    <View style={[fill, { zIndex: 4, backgroundColor: ink.page }]}>
      {art() && !reduceTransparency() ? (
        <Image src={art()} blurRadius={60} style={[fill, { objectFit: "cover", opacity: 0.85 }]} />
      ) : null}
      <View style={[fill, { backgroundImage: ink.wash }]} />
      <View style={[row, { paddingHorizontal: inset(), paddingTop: 14, gap: 10 }]}>
        <Circle
          id="close-now-playing"
          label="Close now playing"
          icon="left"
          filled
          press={() => nowOpen.set(false)}
        />
        <Text style={[type.mono, { color: ink.accent }]}>NOW PLAYING</Text>
        <View style={{ flex: 1 }} />
        {compact() && lyrics() ? lyricTab() : null}
        {p().album || p().serverAudio?.kind === "track" ? <VisualizerButton /> : null}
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
          {compact() && tab() === "lyrics" && lyrics() ? (
            <Lyrics id={p().serverAudio!.id} />
          ) : (
            <View style={{ width: compact() ? 240 : Math.min(420, width() * 0.32), aspectRatio: 1 }}>
              {p().serverAudio && !p().image ? (
                <View style={[center, { flex: 1, borderRadius: radius.card, backgroundColor: ink.selected }]}>
                  <Icon name="music" size={76} color={ink.accent} />
                </View>
              ) : (
                <ArtView src={p().image} radius={radius.card} />
              )}
            </View>
          )}
          <View style={{ gap: 6, alignItems: compact() ? "center" : "flex-start" }}>
            <Text style={[type.display, { fontSize: compact() ? 28 : 40, numberOfLines: 2 }]}>{p().title}</Text>
            <Text style={[type.title, { color: ink.secondary }]}>
              {[p().artist?.title ?? p().subtitle, p().album?.title].filter(Boolean).join("  ·  ")}
            </Text>
            {playingQuality(p()) ? (
              <Text style={[type.mono, { color: ink.accent }]}>{playingQuality(p())}</Text>
            ) : null}
          </View>
          {p().album ? (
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
          ) : null}
        </View>
        {!compact() ? (
          <View style={{ flex: 1, minWidth: 0, gap: 12 }}>
            <View style={[row, { gap: 6 }]}>
              <Button
                small
                selected={tab() === "next"}
                label={"Up next · " + upcoming().length}
                press={() => tab.set("next")}
              />
              <Button
                id="song-details"
                small
                selected={tab() === "details"}
                label="Details"
                press={() => tab.set("details")}
              />
              {lyrics() ? lyricTab() : null}
            </View>
            {tab() === "lyrics" && lyrics() ? (
              <Lyrics id={p().serverAudio!.id} />
            ) : tab() === "next" ? (
              <List
                each={upcoming()}
                style={{ flex: 1 }}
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
            ) : (
              <Page id="now-details" flush>
                <Facts
                  rows={[
                    [
                      "Track",
                      p().album
                        ? String(p().album!.tracks.findIndex((t) => p().id.endsWith("/" + t.id)) + 1) +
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
                {p().serverAudio?.kind === "track" ? <SongAnalysis id={p().serverAudio!.id} /> : null}
              </Page>
            )}
          </View>
        ) : null}
      </View>
      {visualizerOpen() ? <VisualizerView /> : null}
    </View>
  );
}

export function AudioBar() {
  useNotices();
  clock();
  const live = () => !!now().live;
  const transport = (
    <View style={[row, center, { gap: compact() ? 2 : 6 }]}>
      {!live() && !compact() && !tight() ? (
        <Toggle id="shuffle" label="Shuffle" icon="shuffle" on={shuffled()} press={toggleShuffle} />
      ) : null}
      {!live() ? <Skip by={-1} /> : null}
      <Play />
      {!live() ? <Skip by={1} /> : null}
      {!live() && !compact() && !tight() ? (
        <Toggle
          id="repeat"
          label={repeat() === "off" ? "Repeat" : repeat() === "all" ? "Repeat one" : "Stop repeating"}
          icon={repeat() === "one" ? "repeatOne" : "repeat"}
          on={repeat() !== "off"}
          press={cycleRepeat}
        />
      ) : null}
      {!compact() && !tight() && (live() || playingQuality(now())) ? (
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
      ) : null}
    </View>
  );
  return (
    <View
      style={{
        backgroundColor: ink.nav,
        borderTopWidth: 1,
        borderTopColor: ink.rule,
        paddingHorizontal: compact() ? 10 : 20,
        paddingVertical: 8,
      }}
    >
      {now().serverAudio &&
      (engineError() || pendingAudio() || playbackNotice(now().serverAudio?.id ?? now().id)) ? (
        <View style={[row, { gap: 12, paddingBottom: 6 }]}>
          <Text style={[type.meta, { color: engineError() ? ink.poor : ink.secondary }]}>
            {engineError() ||
              (pendingAudio() ? "Opening audio…" : playbackNotice(now().serverAudio?.id ?? now().id))}
          </Text>
          {retryAudio() ? <Button small id="retry-audio" label="Retry" press={() => retryAudio()?.()} /> : null}
        </View>
      ) : null}
      <View style={[row, { gap: compact() ? 6 : 18 }]}>
        <NowPlaying />
        {compact() ? (
          <View style={[row, { gap: 2 }]}>
            <Play />
            {!live() ? <Skip by={1} /> : null}
          </View>
        ) : (
          <View style={{ flex: 1.3, maxWidth: 600, gap: 0 }}>
            {transport}
            {!live() ? <Scrubber /> : null}
            <ListeningControls />
          </View>
        )}
        {compact() ? (
          <Circle id="stop" label="Stop" icon="close" size={18} color={ink.secondary} press={stop} />
        ) : null}
        {compact() ? null : (
          <View style={[row, { flex: 1, justifyContent: "flex-end", gap: 2 }]}>
            {!live() && (!roomy() || music()) ? <More /> : null}
            {!live() ? <Equalizer /> : null}
            {!live() && roomy() ? <SleepTimer /> : null}
            {!live() ? (
              <Toggle
                id="open-queue"
                label={queueOpen() ? "Hide queue" : "Show queue"}
                icon="queue"
                on={queueOpen()}
                press={() => queueOpen.update((v) => !v)}
              />
            ) : null}
            {!compact() ? <Volume /> : null}
            {!live() ? (
              <Toggle
                id="open-now-playing"
                label={nowOpen() ? "Close now playing" : "Open now playing"}
                icon="expand"
                on={nowOpen()}
                press={() => nowOpen.update((v) => !v)}
              />
            ) : null}
            <Circle id="stop" label="Stop" icon="close" size={18} color={ink.secondary} press={stop} />
          </View>
        )}
      </View>
      {compact() ? (
        <View style={[row, { gap: 4, justifyContent: "space-between" }]}>
          <View style={{ flexShrink: 1 }}>
            <ListeningControls />
          </View>
          {!live() ? (
            <View style={row}>
              <More />
              <Equalizer />
              <Toggle
                id="open-queue"
                label={queueOpen() ? "Hide queue" : "Show queue"}
                icon="queue"
                on={queueOpen()}
                press={() => queueOpen.update((v) => !v)}
              />
              <Toggle
                id="open-now-playing"
                label={nowOpen() ? "Close now playing" : "Open now playing"}
                icon="expand"
                on={nowOpen()}
                press={() => nowOpen.update((v) => !v)}
              />
            </View>
          ) : null}
        </View>
      ) : null}
      {compact() && !live() ? (
        <View style={[row, { gap: 12 }]}>
          <Scrubber />
        </View>
      ) : null}
      {compact() && queueOpen() ? (
        <Modal
          label="Play queue"
          title="Queue"
          closeId="close-queue-dialog"
          tall
          close={() => queueOpen.set(false)}
        >
          <QueuePanel dialog />
        </Modal>
      ) : null}
    </View>
  );
}
const videoRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const speedLabel = (rate: number) => rate + "×";
const controlsFadeMs = 160;

function VideoMenu(p: {
  id: string;
  label: string;
  value: string;
  open: boolean;
  toggle: (open: boolean) => void;
  items: { id: string; label: string; checked: boolean }[];
  select: (id: string) => void;
  placement: "top" | "bottom";
}) {
  return (
    <Menu
      accessibilityLabel={p.label}
      open={p.open}
      onOpenChange={(e) => p.toggle(e.open)}
      placement={p.placement}
      align="end"
      focusVisibleStyle={ring()}
      popupStyle={{
        minWidth: 140,
        padding: 6,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
      }}
      trigger={
        <View testID={p.id} style={[center, { minWidth: 44, height: 44, paddingHorizontal: 6, borderRadius: radius.round }]}>
          <Text style={[type.mono, { color: ink.text }]}>{p.value}</Text>
        </View>
      }
    >
      <Each of={p.items} key={(item) => item.id}>
        {(item) => (
          <MenuItem
            testID={p.id + "-" + item().id}
            role="menuitemradio"
            checked={item().checked}
            onSelect={() => p.select(item().id)}
            style={[row, { gap: 12, paddingVertical: 9, paddingHorizontal: 12, borderRadius: radius.button }]}
            hoverStyle={{ backgroundColor: ink.hover }}
            focusStyle={{ backgroundColor: ink.hover }}
          >
            <Text style={[type.label, { flex: 1, color: item().checked ? ink.accent : ink.text }]}>{item().label}</Text>
            {item().checked ? <Icon name="check" size={14} color={ink.accent} /> : null}
          </MenuItem>
        )}
      </Each>
    </Menu>
  );
}

// At the server's moment, usually the closing credits, the card names what
// plays next. It counts down when the server lets it start by itself, and
// asks first after the server's limit of episodes in a row.
function ServerUpNext(p: { remote: ServerPlayback; item: Playable | null; waiting: boolean; focus: (inside: boolean) => void; restoreFocus: () => void }) {
  const u = () => p.remote.source().up_next;
  const confirm = computed(() =>
    p.remote.asked() === "confirm" ||
    !!u().requires_confirmation ||
    (u().still_watching_after != null && (u().consecutive ?? 0) >= u().still_watching_after!),
  );
  const counting = computed(() =>
    u().autoplay && !confirm() && p.remote.asked() !== "manual" && (u().countdown_seconds ?? 0) > 0,
  );
  const left = signal(Math.round(untracked(u).countdown_seconds ?? 0));
  const canCancel = computed(() => counting() && left() > 0);
  let prompt: ViewRef | undefined;
  let tookFocus = false;
  cleanup(() => {
    p.focus(false);
    if (tookFocus) p.restoreFocus();
  });
  effect(() => {
    if (confirm()) {
      tookFocus = true;
      queueMicrotask(() => { if (confirm()) prompt?.focus(); });
    } else if (tookFocus) {
      tookFocus = false;
      p.restoreFocus();
    }
  });
  effect(() => {
    if (!counting() || paused() || p.waiting || p.remote.busy() || untracked(left) <= 0) return;
    const timer = setInterval(() => {
      if (untracked(left) > 1) return left.update((n) => n - 1);
      clearInterval(timer);
      left.set(0);
      void p.remote.next(true);
    }, 1000);
    return () => clearInterval(timer);
  });
  const title = () => p.item?.subtitle ?? [episodeCode(u().item), u().item?.title].filter(Boolean).join("  ·  ");
  return (
    <View
      testID="up-next"
      accessibilityLiveRegion="polite"
      accessible={confirm()}
      accessibilityLabel={confirm() ? "Still watching? " + title() : undefined}
      focusable={confirm()}
      ref={(node) => { prompt = node; }}
      style={[
        row,
        {
          position: "absolute",
          right: inset(),
          // Keep the offer above subtitles.
          top: barHeight + 18,
          gap: 14,
          padding: 12,
          width: compact() ? 300 : 400,
          borderRadius: radius.card,
          backgroundColor: ink.glass,
          borderWidth: 1,
          borderColor: ink.rule,
        },
      ]}
      onFocusIn={() => p.focus(true)}
      onFocusOut={() => p.focus(false)}
    >
      <View style={{ width: compact() ? 96 : 128, aspectRatio: 16 / 9 }}>
        <ArtView src={p.item?.image} radius={radius.art} fallback={title()} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={[type.mono, { color: ink.accent }]}>
          {confirm() ? "STILL WATCHING?" : counting() && left() > 0 ? "UP NEXT · " + left() + " S" : "UP NEXT"}
        </Text>
        <Text style={[type.title, { numberOfLines: 2 }]}>{title()}</Text>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Button
            small
            primary
            id="play-next"
            icon="play"
            label={confirm() ? "Keep watching" : p.remote.asked() === "manual" ? "Play next" : "Play now"}
            press={() => void p.remote.next(false)}
          />
          {confirm() ? (
            <Button small id="stop-watching" label="Stop watching" press={stop} />
          ) : canCancel() ? (
            <Button small id="cancel-next" label="Cancel" press={p.remote.cancelNext} />
          ) : null}
        </View>
      </View>
    </View>
  );
}

// The server lists a playback's tracks. A change asks it again, and the
// player either keeps its stream or opens the one it sends back.
function ServerTracks(p: { remote: ServerPlayback; close: () => void }) {
  const source = () => p.remote.source();
  const audio = () => source().audio_tracks;
  const audioId = () => audio().find((t) => t.selected)?.id ?? null;
  const subtitleId = () => source().subtitle_tracks.find((t) => t.selected)?.id ?? -1;
  const choose = (audioTrack: number | null, subtitle: number) => {
    discardNext(source().playback.id);
    p.close();
    void p.remote.setTracks(audioTrack, subtitle);
  };
  return (
    <View style={{ flexDirection: compact() ? "column" : "row", gap: 18 }}>
      {audio().length > 1 ? (
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[type.mono, { paddingHorizontal: 14 }]}>AUDIO</Text>
          <Each of={audio()} key={(t) => String(t.id)}>
            {(t) => (
              <Option
                id={"audio-track-" + t().id}
                label={trackLabel(t(), "audio")}
                note={serverTrackNote(t())}
                selected={!!t().selected}
                press={() => choose(t().id, subtitleId())}
              />
            )}
          </Each>
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 4 }}>
        {audio().length > 1 ? <Text style={[type.mono, { paddingHorizontal: 14 }]}>SUBTITLES</Text> : null}
        <Option
          id="subtitle-track-off"
          label="Off"
          selected={subtitleId() === -1}
          focus={subtitleId() === -1}
          press={() => choose(audioId(), -1)}
        />
        <FindSubtitles playback={source().playback.id} select={(track) => choose(audioId(), track)} />
        <Each of={source().subtitle_tracks} key={(t) => String(t.id)}>
          {(t) => (
            <Option
              id={"subtitle-track-" + t().id}
              label={trackLabel(t(), "subtitles")}
              note={serverTrackNote(t())}
              selected={!!t().selected}
              focus={!!t().selected}
              press={() => choose(audioId(), t().id)}
            />
          )}
        </Each>
      </View>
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

function followVideo(remote: ServerPlayback, error: Signal<string>, buffering: () => boolean, height: () => number | undefined) {
  const recovering = signal(false);
  const recovery = signal("");
  let failures = 0;
  let failedAt = 0;
  let file = "";
  let active = true;
  cleanup(() => { active = false; });
  effect(() => {
    const source = remote.source();
    const id = source.playback.id;
    if (source.file_id !== file) {
      file = source.file_id;
      failures = 0;
      recovery.set("");
    }
    return () => discardNext(id);
  });
  effect(() => {
    const { playback, duration, up_next: next } = remote.source();
    const allowed = next.action === "next_part" ||
      (next.action === "next_episode" && next.autoplay && !next.requires_confirmation &&
        (next.consecutive ?? 0) < (next.still_watching_after ?? Infinity) && !remote.asked());
    if (!allowed || paused() || error() || remote.seekTarget() != null) {
      discardNext(playback.id);
      return;
    }
    if (remote.busy() || buffering()) return;
    const at = Math.max(0, Math.round(position() * 1000));
    const left = Math.round(duration * 1000) - at;
    const episode = next.action === "next_episode" && next.show_at_ms != null && at >= next.show_at_ms - 3000;
    if (left > 0 && (left <= 15_000 || episode) && at > 0) prepareNext(playback.id, at, height());
  });
  effect(() => {
    const source = remote.source();
    if (paused() || !buffering() || error() || remote.busy() || remote.seekTarget() != null) return;
    const at = position();
    const timer = setTimeout(() => {
      if (active && untracked(remote.source) === source && untracked(position) === at) {
        error.set("The stream stopped receiving data.");
      }
    }, 30_000);
    return () => clearTimeout(timer);
  });
  // Keep the existing renewal queue responsible for progress and ticket
  // changes. A second failure on the same original asks for compatible output.
  effect(() => {
    const source = remote.source();
    if (!error() || remote.busy() || remote.seekTarget() != null || recovering()) return;
    const at = untracked(position);
    if (at >= failedAt + 30) failures = 0;
    if (failures >= 2) return;
    const timer = setTimeout(async () => {
      if (!active || untracked(remote.source) !== source || !untracked(error) || untracked(remote.busy)) return;
      failedAt = at;
      failures++;
      recovering.set(true);
      const convert = failures === 2 && source.playback.plan.action === "direct";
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
    }, failures ? 3000 : 800);
    return () => clearTimeout(timer);
  });
  return { recovering, recovery };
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
  // Skip intro and Skip recap. The closing credits bring the Up Next card instead.
  const marker = computed(() =>
    remote?.source().playback.markers.find(
      (m) => m.kind !== "credits" && position() * 1000 >= m.start_ms && position() * 1000 < m.end_ms,
    ),
  );
  const menu = signal<"captions" | "speed" | "quality" | "version" | null>(null);
  const stats = signal(false);
  const muted = native?.muted ?? signal(false);
  const toggleMute = () => muted.update((m) => !m);
  const buffering = native?.buffering ?? web?.buffering;
  const error = native?.error ?? web?.error;
  const reliability = remote && error && buffering
    ? followVideo(remote, error, buffering, () => native?.preferredHeight)
    : undefined;
  const win = isAvailable ? currentWindow() : null;
  const full = () => win?.state()?.mode === "fullScreen";
  const toggleFull = () => win?.setMode(full() ? "normal" : "fullScreen");
  const length = () => native?.duration() ?? web?.duration() ?? p.item.duration;
  const next = () => queue()[queueIndex() + 1];
  const left = () => Math.max(0, Math.ceil((length() || p.item.duration) - position()));
  // The server's Up Next: at its moment, or once the file has ended.
  const upNext = computed(() => {
    const u = remote?.source().up_next;
    if (!u || u.action !== "next_episode") return false;
    const at = position() * 1000;
    return (u.show_at_ms != null && at >= u.show_at_ms) || (length() > 0 && position() >= length() - 0.5);
  });
  // Only the renderer's end event commits a multipart transition. A slider
  // seek or late clock tick from the old part cannot advance the new one.
  const seekRenderer = native ? (seconds: number) => seekNative(native, seconds) : web?.seek;
  const go = seek;
  if (seekRenderer) {
    const transport = { duration: length, rate, seek: seekRenderer };
    videoTransport.set(transport);
    cleanup(() => {
      if (untracked(videoTransport) === transport) videoTransport.set(null);
    });
  }
  const audioTracks = () => native?.tracks().filter((t) => t.kind === "audio") ?? [];
  const subtitleTracks = () => native?.tracks().filter((t) => t.kind === "sub") ?? [];
  const audioCount = () =>
    remote ? remote.source().audio_tracks.length : native ? audioTracks().length : web ? 0 : audioOptions().length;
  // Other versions of the playing part; a multipart work lists each part's own.
  const versions = () => {
    const source = remote?.source();
    return source ? source.versions.filter((v) => v.part_index === source.part_index) : [];
  };
  const captioned = () =>
    remote ? !!remote.source().playback.plan.burn_subtitle || remote.source().subtitle_tracks.some((t) => t.selected) :
    native ? subtitleTracks().some((t) => t.selected) : sampleSubtitle() !== "Off";
  const details = () => {
    const summary = remote?.source().summary;
    if (summary) return [summary.video, summary.audio, summary.hdr].filter(Boolean).join("  ·  ");
    return native ? nativeQuality(native) : playing().file ? quality(playing().file!) : "";
  };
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
  const footerHeight = signal(106);
  let stage: ViewRef | undefined;
  let captionButton: ViewRef | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hasKeyboardFocus = () => inputModality() === "keyboard" &&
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
    idle.set(false);
    if (!untracked(held)) scheduleHide();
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
  if (native) effect(() => {
    const raised = Math.max(0, 100 - 100 * footerHeight() / (height() || 750));
    Video.setSubtitlePosition(native.id, chromeVisible() ? raised : 100);
  });
  const setMenu = (id: "speed" | "quality" | "version", open: boolean) => {
    if (open || menu() === id) menu.set(open ? id : null);
  };
  const closeMenu = () => {
    const focused = menu() === "captions";
    menu.set(null);
    if (focused) queueMicrotask(() => captionButton?.focus());
  };
  const shortcut = (action: () => void) => () => {
    activity();
    if (!menu()) action();
  };
  onEscape(() => (menu() ? closeMenu() : full() ? toggleFull() : stop()));
  keymap.bind("space", shortcut(togglePause), { when: "notEditing" });
  keymap.bind(
    {
      left: shortcut(() => go(position() - 10)),
      right: shortcut(() => go(position() + 10)),
      j: shortcut(() => go(position() - 10)),
      l: shortcut(() => go(position() + 10)),
    },
    { when: "notEditing", repeat: true },
  );
  keymap.bind(
    {
      home: shortcut(() => go(0)),
      end: shortcut(() => go(length())),
      i: shortcut(() => { statsFocus.set(false); stats.update((v) => !v); }),
      m: shortcut(toggleMute),
      ...(win ? { f: shortcut(toggleFull) } : {}),
    },
    { when: "notEditing" },
  );
  const heading = (
    <View style={[row, { flex: 1, gap: 12, paddingHorizontal: compact() ? 6 : 22 }]}>
      <Circle id="close-player" label="Close player" icon="back" press={stop} />
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{playing().title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {native
            ? [playing().subtitle, chapterAt(native)?.title].filter(Boolean).join("  ·  ")
            : playing().subtitle}
        </Text>
      </View>
      {!compact() && details() ? (
        <Text style={[type.mono, { color: ink.secondary }]}>{details().toUpperCase()}</Text>
      ) : null}
      {native && remote && remote.source().renditions.length > 1 ? (
        <VideoMenu
          label="Video quality"
          id="video-quality"
          value={native.rendition() === null ? "Auto" : (remote.source().renditions[native.rendition()!]?.height ?? native.preferredHeight) + "p"}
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
      ) : (
        <Text style={type.eyebrow}>{remote ? "HEYA SERVER" : native ? "SAMPLE VIDEO" : "PREVIEW"}</Text>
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
      onPress={() => stage?.focus()}
      onPressDown={activity}
      onMouseMove={activity}
      onKeyDown={activity}
      onLayout={(e) => height.set(e.bounds.size.height)}
    >
      <View style={fill}>
        <ArtView src={p.item.image} fit="contain" transparent />
        {native ? <NativeVideo session={native} /> : null}
        {web ? (
          <Each of={[web.attempt()]}>
            {() => web.render(rate, muted, p.item.title)}
          </Each>
        ) : null}
        <View style={[fill, chrome(), { pointerEvents: "none", backgroundImage: native || web ? ink.videoScrim : ink.bottom }]} />
      </View>
      {web?.renderCaptions(height, () => chromeVisible() ? footerHeight() : 0)}
      <View
        style={chrome()}
        onFocusIn={() => topFocus.set(true)}
        onFocusOut={() => topFocus.set(false)}
      >
        {win ? (
          <TitleBar style={{ height: barHeight, backgroundColor: ink.darkGlass }}>{heading}</TitleBar>
        ) : (
          <View style={[row, { height: barHeight, backgroundColor: ink.darkGlass }]}>{heading}</View>
        )}
      </View>
      <View style={[center, { flex: 1 }]}>
        {remote?.warning() ? (
          <View accessibilityLiveRegion="polite">
            <Text style={[type.body, { backgroundColor: ink.darkGlass, padding: 8 }]}>{remote.warning()}</Text>
          </View>
        ) : null}
        {remote && !native && !web ? (
          <Text style={type.body}>The native player could not start. Close the player and try again.</Text>
        ) : null}
        {(buffering?.() || remote?.busy()) && !error?.() ? (
          <Text style={[type.mono, { color: ink.text, backgroundColor: ink.darkGlass, padding: 8 }]}>
            BUFFERING…
          </Text>
        ) : null}
        {reliability?.recovering() ? (
          <Text style={type.meta}>Reconnecting…</Text>
        ) : error?.() ? (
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
            <Text style={type.title}>{playing().title} could not play</Text>
            <Text style={type.meta}>{error()}</Text>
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
        ) : null}
      </View>
      {(native || web) && !menu() && marker() ? (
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
              if (m) go(m.end_ms / 1000);
            }}
          />
        </View>
      ) : null}
      {remote && upNext() ? (
        <ServerUpNext remote={remote} item={upNextItem()} waiting={!!error?.() || !!buffering?.()} focus={nextFocus.set} restoreFocus={() => stage?.focus()} />
      ) : !remote && next()?.episode && !p.item.live && left() <= 30 ? (
        <UpNext item={next()!} left={left()} focus={nextFocus.set} />
      ) : null}
      {!native && !remote && sampleSubtitle() !== "Off" ? (
        <View style={[center, { position: "absolute", bottom: 22 + (chromeVisible() ? footerHeight() : 0), left: 0, right: 0, pointerEvents: "none" }]}>
          <Text
            testID="subtitle-text"
            style={[
              type.section,
              { backgroundColor: ink.darkGlass, padding: 8 },
              { fontSize: { Small: 17, Medium: 22, Large: 30 }[subtitleSize()] },
            ]}
          >
            {sampleSubtitle().startsWith("Danish") ? "Eksempel på undertekster" : "Subtitle preview"}
          </Text>
        </View>
      ) : null}
      <View
        style={[chrome(), { paddingHorizontal: inset(), paddingBottom: 18 }]}
        onLayout={(e) => footerHeight.set(e.bounds.size.height)}
        onFocusIn={() => bottomFocus.set(true)}
        onFocusOut={() => bottomFocus.set(false)}
      >
        <View style={[row, { height: 44 }]}>
          <VideoTimeline
            session={native}
            duration={length()}
            move={go}
            offset={remote?.source().offset}
            total={remote?.source().total}
          />
        </View>
        <View style={[row, { gap: compact() ? 2 : 10, justifyContent: "space-between", flexWrap: "wrap" }]}>
          <View style={[row, { gap: compact() ? 2 : 10 }]}>
            <Play />
            <Button label="−10 s" small press={() => go(position() - 10)} />
            <Button label="+10 s" small press={() => go(position() + 10)} />
            {queue().length > 1 ? <Skip by={1} /> : null}
          </View>
          <View style={[row, { gap: compact() ? 2 : 10, marginLeft: "auto" }]}>
            <Circle
              id="video-mute"
              label={muted() ? "Unmute" : "Mute"}
              icon={muted() ? "mute" : "volume"}
              selected={muted()}
              press={toggleMute}
            />
            <Circle
              id="stats"
              label={stats() ? "Hide statistics" : "Show statistics"}
              icon="info"
              selected={stats()}
              press={() => { statsFocus.set(false); stats.update((v) => !v); }}
            />
            <VideoMenu
              id="video-speed"
              label={"Playback speed, " + speedLabel(rate())}
              value={speedLabel(rate())}
              placement="top"
              open={menu() === "speed"}
              toggle={(open) => setMenu("speed", open)}
              items={videoRates.map((value) => ({ id: String(value), label: speedLabel(value), checked: rate() === value }))}
              select={(id) => rate.set(Number(id))}
            />
            {remote && versions().length > 1 ? (
              <VideoMenu
                id="video-version"
                label="Play version"
                value="VERSION"
                placement="top"
                open={menu() === "version"}
                toggle={(open) => setMenu("version", open)}
                items={versions().map((v) => ({ id: v.file_id, label: versionLabel(v), checked: v.selected }))}
                select={(id) => {
                  if (!versions().find((v) => v.file_id === id)?.selected) {
                    discardNext(remote.source().playback.id);
                    void remote.playVersion(id);
                  }
                }}
              />
            ) : null}
            <Circle
              id="captions"
              label="Subtitles"
              icon="captions"
              selected={captioned()}
              node={(v) => { captionButton = v; }}
              press={() => menu.set("captions")}
            />
            {win ? (
              <Circle
                id="fullscreen"
                label={full() ? "Exit full screen" : "Full screen"}
                icon="expand"
                selected={full()}
                press={toggleFull}
              />
            ) : null}
          </View>
        </View>
      </View>
      {stats() ? (
        <Stats
          session={native?.id ?? null}
          rate={rate()}
          web={!!web}
          server={remote ? { plan: remote.source().playback.plan, summary: remote.source().summary } : undefined}
          recovery={reliability?.recovery()}
          duration={length()}
          focus={statsFocus.set}
          close={() => { statsFocus.set(false); stats.set(false); }}
        />
      ) : null}
      {menu() === "captions" ? (
        <Dialog
          open
          accessibilityLabel="Subtitles"
          onOpenChange={(e) => {
            if (!e.open) closeMenu();
          }}
          closeOnBackdropPress
          backdropStyle={{ backgroundColor: ink.darkGlass }}
          style={[center, { flex: 1 }]}
        >
          <View
            style={{
              width: "100%",
              maxWidth: audioCount() > 1 ? 620 : 360,
              maxHeight: "90%",
              backgroundColor: ink.surface,
              padding: 18,
              gap: 12,
              borderRadius: radius.card,
            }}
          >
            <View style={[row, { justifyContent: "space-between" }]}>
              <Text style={type.section}>{audioCount() > 1 ? "Audio and subtitles" : "Subtitles"}</Text>
              <Circle label="Close subtitles" icon="close" press={closeMenu} />
            </View>
            {remote ? (
              <Scroll style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                <ServerTracks remote={remote} close={closeMenu} />
              </Scroll>
            ) : native ? (
              <View style={{ flexDirection: compact() ? "column" : "row", gap: 18 }}>
                {audioCount() > 1 ? (
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[type.mono, { paddingHorizontal: 14 }]}>AUDIO</Text>
                    <Each of={audioTracks()} key={(t) => String(t.id)}>
                      {(t, i) => (
                        <Option
                          id={"audio-" + i()}
                          label={trackName(t())}
                          note={trackNote(t())}
                          selected={t().selected}
                          press={() => {
                            Video.setAudioTrack(native.id, t().id);
                            closeMenu();
                          }}
                        />
                      )}
                    </Each>
                  </View>
                ) : null}
                <View style={{ flex: 1, gap: 4 }}>
                  {audioCount() > 1 ? <Text style={[type.mono, { paddingHorizontal: 14 }]}>SUBTITLES</Text> : null}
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
                  <Each of={subtitleTracks()} key={(t) => String(t.id)}>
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
              </View>
            ) : web ? (
              <Text style={type.body}>These subtitles are part of the current video stream.</Text>
            ) : (
              <View style={{ flexDirection: compact() ? "column" : "row", gap: 18 }}>
                {audioOptions().length > 1 ? (
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[type.mono, { paddingHorizontal: 14 }]}>AUDIO</Text>
                    <Each of={audioOptions()} key={(a) => streamName(a) + a.codec}>
                      {(a, i) => (
                        <Option
                          id={"audio-" + i()}
                          label={streamName(a())}
                          note={[a().codec, a().channels].filter(Boolean).join(" ")}
                          selected={i() === audioTrack()}
                          press={() => {
                            audioTrack.set(i());
                            closeMenu();
                          }}
                        />
                      )}
                    </Each>
                  </View>
                ) : null}
                <View style={{ flex: 1, gap: 4 }}>
                  {audioOptions().length > 1 ? (
                    <Text style={[type.mono, { paddingHorizontal: 14 }]}>SUBTITLES</Text>
                  ) : null}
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
              </View>
            )}
          </View>
        </Dialog>
      ) : null}
    </View>
  );
}
