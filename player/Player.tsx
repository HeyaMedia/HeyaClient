import {
  cleanup,
  computed,
  effect,
  fontScale,
  List,
  Scroll,
  signal,
  Storage,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { Slider } from "nsh/base";
import { longDate, type Playable, time } from "../library";
import {
  audioOutput,
  audioRate,
  back,
  closeNowPlaying,
  crossfade,
  current,
  cycleRepeat,
  isLoved,
  length,
  musicRates,
  notice,
  nowOpen,
  openAlbum,
  openAudiobook,
  openStation,
  openTitle,
  paused,
  playing,
  position,
  queue,
  queueIndex,
  queueOpen,
  queueSource,
  react,
  reactions,
  repeat,
  seek,
  selectView,
  shuffled,
  sleep,
  spoken,
  start,
  stop,
  tick,
  toggleNowPlaying,
  toggleShuffle,
  toneShaped,
  trackId,
  volume,
} from "../store";
import { playlistNameProblem, songPlaylists } from "../api/playlists";
import { type EditFailure } from "../api/edits";
import { seedRadio } from "../components/PlayFrom";
import {
  center,
  compact,
  fill,
  ink,
  inset,
  low,
  radius,
  row,
  thumbRing,
  type,
  width,
} from "../theme";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import { Facts } from "../components/Details";
import { onEscape } from "../components/Escape";
import { Page } from "../components/Layout";
import { latest } from "../api/catalog";
import { hasQueue, resumeQueue } from "../api/userState";
import { Modal } from "../components/Modal";
import { BarPopover } from "./BarPopover";
import { Compare, SoundControls } from "../components/Sound";
import { MenuButton } from "../components/Menu";
import { Icon, type SymbolName } from "../components/Icon";
import { TrackRow } from "../components/Tracks";
import { addSongs, love, NameField } from "../components/Cards";
import { notify } from "../components/Toast";
import { toggleMute as toggleAudioMute } from "../shell/menus";
import { fixtures } from "../api/client";
import { ListeningControls, stationAbout, stationSong } from "../components/ListeningControls";
import { playsAlone, waitingAudio } from "./ServerAudio";
import { Lyrics } from "./Lyrics";
import { QueuePanel } from "./Queue";
import { Devices } from "./Remote";
import { VisualizerButton, WaveformSeek } from "./Visualizer";
import {
  AudioInfo,
  loudnessText,
  planText,
  playbackSource,
  playingQuality,
  resolvedAudio,
  SongAnalysis,
} from "./SongInfo";
import { barLayout, barShows, chipFits, now, Play, Skip, speedLabel, Volume } from "./controls";

// The fixture clock belongs to the mounted transport. A native video
// session reports positions instead (NativeVideo.tsx).
function clock() {
  effect(() => {
    if (paused() || playing()?.live) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });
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
        thumbClass={thumbRing()}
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

const showsLove = barShows("love");

const showsAdd = barShows("add");

const showsThumbs = barShows("thumbs");

const showsMute = barShows("mute");

const showsExpand = barShows("expand");

const showsLyrics = barShows("lyrics");

const showsEqualizer = barShows("equalizer");

const showsVisualizer = barShows("visualizer");

const showsSleep = barShows("sleep");

/** The middle has no room for shuffle and repeat beside the other buttons. */
const tight = computed(() => barLayout().middle < 350 * Math.max(1, fontScale()));

const barSide = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } as const;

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
    return on ? [on.artist, s.title].filter(Boolean).join("  ·  ") : stationAbout(s);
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

// The sound pane: a popover over the bar, or a dialog where the bar is narrow.
const eqOpen = signal(false);

const soundControls = () => (
  <SoundControls
    prefix=""
    choosing={() => eqOpen.set(false)}
    chosen={() => eqOpen.set(true)}
  />
);

function SoundPopover() {
  onEscape(() => eqOpen.set(false));
  return (
    <View testID="equalizer-panel">
      <View
        style={[row, {
          gap: 8,
          paddingLeft: 18,
          paddingRight: 12,
          paddingVertical: 9,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="header" style={type.label}>Sound</Text>
          <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
            {audioOutput()?.name ?? "No output detected"}
          </Text>
        </View>
        <Compare />
      </View>
      <Scroll style={{ maxHeight: Math.max(240, windowSize().height - 190) }}>
        <View style={{ padding: 12 }}>{soundControls()}</View>
      </Scroll>
    </View>
  );
}

function Equalizer() {
  const on = () => toneShaped() || crossfade() > 0;
  const dialog = computed(() => eqOpen() && !showsEqualizer());
  return (
    <>
      {showsEqualizer()
        ? (
          <BarPopover
            id="equalizer"
            label="Equalizer and sound"
            icon="equalizer"
            on={on()}
            open={eqOpen}
            width={720}
          >
            <SoundPopover />
          </BarPopover>
        )
        : null}
      {dialog()
        ? (
          <Modal
            label="Sound"
            title="Sound"
            eyebrow={audioOutput()?.name}
            closeId="close-equalizer"
            close={() => eqOpen.set(false)}
            width={720}
            actions={<Compare />}
          >
            <Scroll style={{ maxHeight: Math.max(200, windowSize().height - 130) }}>
              <View style={{ padding: 12 }}>{soundControls()}</View>
            </Scroll>
          </Modal>
        )
        : null}
    </>
  );
}

// Pauses after a while, or when the current track ends.
const sleepItems = () => [
  { id: "off", label: "Off", checked: !sleep() },
  ...[15, 30, 45, 60].map((m) => ({ id: String(m), label: m + " minutes", checked: false })),
  {
    id: "track",
    label: now().audiobook ? "End of chapter" : now().episode ? "End of episode" : "End of song",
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
      return now().audiobook ? "END OF CHAPTER" : now().episode ? "END OF EPISODE" : "END OF SONG";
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
          ? [{ id: "radio", label: "Song radio" }]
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
        ...(!showsEqualizer() ? [{ id: "equalizer", label: "Equalizer and sound…" }] : []),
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

/** The large player is open on the lyrics, so no other place shows them a second time. */
const largeLyrics = computed(() =>
  nowOpen() && current().views?.["now-playing"] === "lyrics" &&
  (resolvedAudio(now())?.item ?? now().serverAudio)?.has_lyrics === true
);

function PanelLyrics() {
  const id = computed(() => now().serverAudio?.id);
  return (
    <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 16, paddingTop: 12 }}>
      {id()
        ? <Lyrics id={id()!} />
        : <Text style={type.meta}>No lyrics are available for this song.</Text>}
    </View>
  );
}

export function PlayerSidePanel() {
  // The panel holds the queue meanwhile; the saved tab comes back afterwards.
  const tab = computed(() => largeLyrics() ? "queue" : musicPanel().tab);
  // The panel lives on while the pages beside it change, so it hangs on a yes or no
  // and never reads the page itself.
  const forMusic = computed(music);
  const docked = computed(() => musicDockFits() && panelOpen());
  return (
    <>
      {forMusic()
        ? docked()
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
                <View>
                  {largeLyrics() ? null : (
                    <Button
                      small
                      id="music-dock-lyrics"
                      label="Lyrics"
                      selected={tab() === "lyrics"}
                      press={() => saveMusicPanel({ tab: "lyrics" })}
                    />
                  )}
                </View>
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
          paddingVertical: low() ? 8 : 24,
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
          {compact() && tab() === "lyrics" && lyrics()
            ? <Lyrics id={p().serverAudio!.id} />
            // A low window has no room for the cover: the bar below shows it.
            : low()
            ? null
            : (
              <View
                style={{
                  width: compact()
                    ? 240
                    : Math.max(96, Math.min(420, width() * 0.32, windowSize().height - 500)),
                  aspectRatio: 1,
                }}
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
                ? <Lyrics id={p().serverAudio!.id} large={!low()} />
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

  const selectedTab = () =>
    dockFits() ? panelOpen() ? largeLyrics() ? "queue" : musicPanel().tab : null : narrowTab();
  // The lyrics button stands for the lyrics wherever they show.
  const lyricsShown = () => largeLyrics() || selectedTab() === "lyrics";
  const toggleLyrics = () => {
    if (largeLyrics()) selectView("now-playing", "next", "next", "open-lyrics");
    else selectPanel("lyrics");
  };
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
    untracked(() => {
      queueRequested.set(false);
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
      lyrics={lyricsShown()}
      toggleLyrics={toggleLyrics}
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
              label={lyricsShown() ? "Hide lyrics" : "Show lyrics"}
              icon="captions"
              on={lyricsShown()}
              press={toggleLyrics}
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
