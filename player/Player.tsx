import {
  cleanup,
  computed,
  createAnimatedValue,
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
import { useScenes } from "../components/ArtistArt";
import { useBackdrop } from "../components/Backdrop";
import { coverSide, PlayingCover, PlayingTone } from "./PlayingTone";
import { toneScope } from "../components/ArtTone";
import { Slider } from "nsh/base";
import { capitals, t } from "../i18n";
import { FrameTint } from "../components/FrameTint";
import { WidthHandle } from "../components/WidthHandle";
import { AutopilotButton, AutopilotWindow, choosingMode, queueTakesSongs } from "./Autopilot";
import { longDate, songArtist, time } from "../library";
import {
  audioRate,
  back,
  closeNowPlaying,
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
  paused,
  playing,
  position,
  queue,
  queueIndex,
  queueOpen,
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
  trackId,
  volume,
} from "../store";
import { fixedFade, outputName, toneShaped } from "./sound";
import { openArtistOf } from "../components/KnownFor";
import { seedRadio } from "../components/PlayFrom";
import {
  center,
  compact,
  curve,
  fill,
  handheld,
  ink,
  inset,
  low,
  panelWidth,
  radius,
  rounding,
  row,
  shownPanel,
  sunken,
  thumbRing,
  type,
  usualPanel,
  width,
} from "../theme";
import { Button, Circle, Tap } from "../components/Controls";
import { Facts } from "../components/Details";
import { onEscape } from "../components/Escape";
import { Page } from "../components/Layout";
import { latest } from "../api/catalog";
import { hasQueue, resumeQueue } from "../api/userState";
import { Modal } from "../components/Modal";
import { BarPopover } from "./BarPopover";
import { PanelHead } from "../components/Panel";
import { Compare, SoundControls } from "../components/Sound";
import { MenuButton } from "../components/Menu";
import { Icon } from "../components/Icon";
import { TrackRow } from "../components/Tracks";
import { addSongs, love } from "../components/Cards";
import { notify } from "../components/Toast";
import { toggleMute as toggleAudioMute } from "../shell/menus";
import { episodeChapters } from "../api/podcastChapters";
import { ChapterMarks } from "../components/PodcastChapters";
import { ListeningControls, stationAbout, stationSong } from "../components/ListeningControls";
import { playsAlone, waitingAudio } from "./ServerAudio";
import { Lyrics } from "./Lyrics";
import { QueuePanel } from "./Queue";
import { partyMode } from "./PartyMode";
import { VisualizerButton, WaveformSeek } from "./Visualizer";
import {
  AudioInfo,
  loudnessText,
  planText,
  playingQuality,
  resolvedAudio,
  SongAnalysis,
} from "./SongInfo";
import {
  barLayout,
  barShows,
  chipFits,
  now,
  Play,
  PlayingFrom,
  Skip,
  speedLabel,
  tightMiddle,
  Toggle,
  Volume,
} from "./controls";
import { AddToPlaylist, Love, playlistChoices, Reaction } from "../components/SongTools";
import { share, shareChoices } from "../components/Share";
import { loadShareLinks } from "../api/share";

// Counts the position where no engine reports one, while the bar is mounted.
function clock() {
  effect(() => {
    if (paused() || playing()?.live) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });
}

export function Timeline() {
  const tone = toneScope();
  return (
    <View style={[row, { gap: 9, flexGrow: 1, flexShrink: 1, minWidth: 0, height: 42 }]}>
      <Text style={type.time}>{time(position())}</Text>
      <View style={{ flex: 1, height: 40 }}>
        <Slider
          accessibilityLabel={t("Playback position")}
          testID="timeline"
          style={{ height: 40 }}
          min={0}
          max={length()}
          value={position()}
          step={1}
          onChange={(e) => {
            if (typeof e.value === "number") seek(e.value);
          }}
          trackStyle={{ height: 40, justifyContent: "center" }}
          indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
          rangeStyle={{ backgroundColor: tone().accent, borderRadius: 2 }}
          thumbStyle={{
            boxShadow: ink.thumbShadow,
            width: 12,
            height: 12,
            backgroundColor: ink.text,
            borderRadius: 6,
            borderCurve: curve(),
          }}
          thumbClass={thumbRing()}
        />
        {episodeChapters().length > 0 ? <ChapterMarks /> : null}
      </View>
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
const tight = computed(() => barLayout().middle < tightMiddle * Math.max(1, fontScale()));

const barSide = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } as const;

// A line under the words, so that a link in the bar shows itself under the pointer. The place for
// it is there before, and nothing moves.
const barLink = {
  borderBottomWidth: 1,
  borderBottomColor: ink.clear,
  minWidth: 0,
} as const;
const barLinkOver = () => ({ borderBottomColor: ink.secondary });

/** What somebody thinks of the song, before the transport. */
function SongButtons() {
  const id = () => trackId(now());
  // Close together, so that all fit beside the transport.
  const close = { marginHorizontal: -4 };
  return (
    <>
      {now().album
        ? (
          <>
            {showsAdd()
              ? (
                <View style={close}>
                  <AddToPlaylist ids={[id()]} />
                </View>
              )
              : null}
            {showsLove()
              ? (
                <View style={close}>
                  <Love item={now()} />
                </View>
              )
              : null}
            {showsThumbs()
              ? (
                <View style={close}>
                  <Reaction id={id()} value={1} />
                </View>
              )
              : null}
            {showsThumbs()
              ? (
                <View style={close}>
                  <Reaction id={id()} value={-1} />
                </View>
              )
              : null}
          </>
        )
        : null}
    </>
  );
}

// Title, artist, and album of the playing track, each a link where the
// library has the page.
function NowPlaying() {
  const tone = toneScope();
  const p = () => now();
  // A station's song stands where a song's title does, with the station below it.
  const song = () => p().station ? stationSong(p().station!) : undefined;
  const known = () => p().serverAudio?.known_as;
  const stationLine = () => {
    const s = p().station!;
    const on = song();
    return on ? [on.artist, s.title].filter(Boolean).join("  ·  ") : stationAbout(s);
  };
  return (
    <View style={[row, barSide, { gap: 12 }]}>
      <Tap
        label={p().album ? t("Open {title}", { title: p().album!.title }) : p().title}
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
            borderCurve: curve(),
            backgroundColor: p().serverAudio ? tone().selected : ink.clear,
          },
        ]}
      >
        <PlayingCover
          src={p().image || undefined}
          radius={7}
          stands
          fallbackIcon={p().station ? "radio" : p().podcast ? "podcast" : "music"}
        />
      </Tap>
      {/* The two lines stand close together on the middle of the bar, as all its icons do. */}
      <View style={{ flexShrink: 1, minWidth: 0, gap: 3 }}>
        <View style={[row, { gap: 8, minWidth: 0 }]}>
          {p().album
            ? (
              <Tap
                id="bar-title"
                label={t("Open {title}", { title: p().album!.title })}
                about={p().title}
                press={() => openAlbum(p().artist!, p().album!)}
                hover={barLinkOver()}
                style={[barLink, { flexShrink: 1 }]}
              >
                <Text style={[type.title, { numberOfLines: 1 }]}>{p().title}</Text>
              </Tap>
            )
            : <Text style={[type.title, { numberOfLines: 1 }]}>{song()?.title ?? p().title}</Text>}
          {known()
            ? (
              <Text
                testID="bar-known-as"
                style={[type.meta, { flexShrink: 1000, minWidth: 0, numberOfLines: 1 }]}
              >
                {known()}
              </Text>
            )
            : null}
        </View>

        <View style={[row, { gap: 5, minWidth: 0 }]}>
          {waitingAudio()
            ? (
              <Text
                testID="audio-waiting"
                accessibilityLiveRegion="polite"
                style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}
              >
                {t("Waiting for the server")}
              </Text>
            )
            : p().station
            ? (
              <Tap
                id="open-station"
                label={t("Open {title}", { title: p().station!.title })}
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
                id="bar-artist"
                label={t("Open {title}", { title: songArtist(p()) })}
                press={() => openArtistOf(p())}
                hover={barLinkOver()}
                // The artist's name stays whole as long as there is room.
                style={[barLink, { flexShrink: 0, maxWidth: compact() ? "100%" : "65%" }]}
              >
                <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>
                  {songArtist(p())}
                </Text>
              </Tap>
            )
            : <Text style={[type.meta, { numberOfLines: 1 }]}>{p().subtitle}</Text>}
          {p().album && !compact() && !waitingAudio()
            ? (
              <>
                <Text style={type.meta}>·</Text>
                <Tap
                  id="bar-album"
                  label={t("Open {title}", { title: p().album!.title })}
                  press={() => openAlbum(p().artist!, p().album!)}
                  hover={barLinkOver()}
                  style={[barLink, { flexShrink: 1 }]}
                >
                  <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>
                    {p().album!.title}
                  </Text>
                </Tap>
              </>
            )
            : null}
          {playsAlone()
            ? (
              <Text
                testID="audio-offline"
                accessibilityLabel={t(
                  "The server does not answer. Music plays from this device.",
                )}
                style={[type.meta, { flexShrink: 0 }]}
              >
                {"· " + t("Offline")}
              </Text>
            )
            : null}
          {p().station ? null : (
            <View style={{ flexShrink: 2, minWidth: 0, marginVertical: -6 }}>
              <PlayingFrom id="playing-source" />
            </View>
          )}
        </View>
      </View>
    </View>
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
      <PanelHead title={t("Sound")} line={outputName() ?? t("No output detected")}>
        <Compare />
      </PanelHead>
      <Scroll style={{ maxHeight: Math.max(240, windowSize().height - 190) }}>
        <View style={{ paddingHorizontal: 18, paddingVertical: 4 }}>{soundControls()}</View>
      </Scroll>
    </View>
  );
}

/** `hidden` leaves out its button, where a menu opens it. */
export function Equalizer(p: { hidden?: boolean }) {
  const on = () => toneShaped() || fixedFade() > 0;
  const dialog = computed(() => eqOpen() && (handheld() || !showsEqualizer()));
  return (
    <>
      {showsEqualizer() && !p.hidden
        ? (
          <BarPopover
            id="equalizer"
            label={t("Equalizer and sound")}
            icon="equalizer"
            on={on()}
            open={eqOpen}
            width={480}
          >
            <SoundPopover />
          </BarPopover>
        )
        : null}
      {dialog()
        ? (
          <Modal
            label={t("Sound")}
            title={t("Sound")}
            eyebrow={outputName()}
            closeId="close-equalizer"
            close={() => eqOpen.set(false)}
            width={520}
            actions={<Compare />}
          >
            <Scroll style={{ maxHeight: Math.max(200, windowSize().height - 130) }}>
              {soundControls()}
            </Scroll>
          </Modal>
        )
        : null}
    </>
  );
}

// Pauses after a while, or when the current track ends.
const sleepItems = () => [
  { id: "off", label: t("Off"), checked: !sleep() },
  ...[15, 30, 45, 60].map((m) => ({
    id: String(m),
    label: t("{value} minutes", { value: m }),
    checked: false,
  })),
  {
    id: "track",
    label: now().audiobook
      ? t("End of chapter")
      : now().episode
      ? t("End of episode")
      : t("End of song"),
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

export function SleepTimer() {
  const tone = toneScope();
  const label = () => {
    const entry = sleep();
    if (!entry) return "";
    if (entry.kind === "track") {
      return now().audiobook
        ? capitals(t("End of chapter"))
        : now().episode
        ? capitals(t("End of episode"))
        : capitals(t("End of song"));
    }
    return Math.floor(entry.left / 60) + ":" + String(entry.left % 60).padStart(2, "0");
  };
  return (
    <MenuButton
      accessibilityLabel={sleep()
        ? t("Sleep timer, {label}", { label: label() })
        : t("Sleep timer")}
      testID="sleep-timer"
      tip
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
      <Icon name="moon" size={17} color={sleep() ? tone().accent : ink.secondary} />
      {sleep()
        ? <Text style={[type.mono, { color: tone().accent, fontSize: 10 }]}>{label()}</Text>
        : null}
    </MenuButton>
  );
}

export const music = () => !!now().album || now().serverAudio?.kind === "track";

const showingVisualizer = () => current().views?.["now-playing"] === "visualizer";

export function toggleVisualizer() {
  if (showingVisualizer()) back();
  else selectView("now-playing", "visualizer", "next", "close-visualizer");
}

// What the bar has no room for on narrower windows, in one native menu, and
// the music speed at every width. A speed other than 1× shows on the button.
function More(p: { lyrics: boolean; toggleLyrics: () => void }) {
  const tone = toneScope();
  const id = () => trackId(now());
  const reaction = () => reactions()[id()];
  const fast = () => music() && audioRate() !== 1;
  const repeats = [
    { id: "repeat-off", label: t("Off"), value: "off" as const },
    { id: "repeat-all", label: t("All"), value: "all" as const },
    { id: "repeat-one", label: t("One"), value: "one" as const },
  ];
  return (
    <MenuButton
      accessibilityLabel={fast()
        ? t("More, speed {audioRate}", { audioRate: speedLabel(audioRate()) })
        : t("More")}
      testID="more"
      tip
      opened={() => {
        if (now().serverAudio?.kind === "track") void loadShareLinks(trackId(now()));
      }}
      several
      placement="top"
      align="end"
      boxStyle={{ borderRadius: radius.round }}
      items={[
        ...(tight()
          ? [
            { id: "shuffle", label: t("Shuffle"), checked: shuffled() },
            {
              id: "repeat",
              label: t("Repeat"),
              items: repeats.map((r) => ({
                id: r.id,
                label: r.label,
                checked: repeat() === r.value,
              })),
            },
          ]
          : []),
        ...(now().album && !showsLove()
          ? [{ id: "love", label: t("Love this song"), checked: isLoved(trackId(now())) }]
          : []),
        ...(now().album && !showsAdd() && !compact()
          ? [{
            id: "playlists",
            label: t("Add to playlist"),
            items: playlistChoices([trackId(now())]).map((list) => ({
              ...list,
              id: "add-" + list.id,
            })),
          }]
          : []),
        ...(now().album && !showsThumbs()
          ? [
            { id: "up", label: t("More like this"), checked: reaction() === 1 },
            { id: "down", label: t("Less like this"), checked: reaction() === -1 },
          ]
          : []),
        ...(now().serverAudio?.kind === "track"
          ? [{ id: "radio", label: t("Song radio") }, ...shareChoices(trackId(now()))]
          : []),
        ...(music()
          ? [
            {
              id: "speed",
              label: t("Speed"),
              items: musicRates.map((r) => ({
                id: "speed-" + r,
                label: speedLabel(r),
                checked: audioRate() === r,
              })),
            },
          ]
          : []),
        ...(music() && !showsLyrics()
          ? [{ id: "lyrics", label: t("Lyrics"), checked: p.lyrics }]
          : []),
        ...(music() && !showsVisualizer()
          ? [{ id: "visualizer", label: t("Visualizer"), checked: showingVisualizer() }]
          : []),
        ...((compact() || tight()) && queueTakesSongs()
          ? [{ id: "autopilot", label: t("Autopilot…") }]
          : []),
        ...(!showsEqualizer() ? [{ id: "equalizer", label: t("Equalizer and sound…") }] : []),
        ...(!showsSleep()
          ? [
            {
              id: "sleep",
              label: t("Sleep timer"),
              items: sleepItems().map((i) => ({ ...i, id: "sleep-" + i.id })),
            },
          ]
          : []),
        ...(!showsExpand()
          ? [{ id: "now-playing", label: t("Now playing"), checked: nowOpen() }]
          : []),
        ...(!showsMute() && !compact()
          ? [{ id: "mute", label: t("Mute"), checked: !volume() }]
          : []),
      ]}
      onSelect={(e) => {
        if (e.id === "up") react(id(), 1);
        else if (e.id === "radio") seedRadio(trackId(now()));
        else if (e.id.startsWith("share-")) share(trackId(now()), e.id);
        else if (e.id === "down") react(id(), -1);
        else if (e.id === "love") love(now());
        else if (e.id === "lyrics") p.toggleLyrics();
        else if (e.id === "now-playing") toggleNowPlaying();
        else if (e.id === "mute") toggleAudioMute();
        else if (e.id.startsWith("add-")) {
          const list = e.id.slice(4);
          void addSongs(list === "new" ? undefined : list, [trackId(now())]);
        } else if (e.id === "equalizer") eqOpen.set(true);
        else if (e.id === "autopilot") choosingMode.set(true);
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
          ? tone().accent
          : ink.secondary}
      />
      {fast()
        ? (
          <Text testID="music-speed" style={[type.mono, { color: tone().accent, fontSize: 10 }]}>
            {speedLabel(audioRate())}
          </Text>
        )
        : null}
    </MenuButton>
  );
}

/** The same menu in the player of a phone. */
export const MorePlayer = (p: { lyrics: () => void }) => (
  <More lyrics={false} toggleLyrics={p.lyrics} />
);

const musicPanelKey = "heya.musicPanel";

type MusicPanelTab = "queue" | "lyrics";

type MusicPanelPreference = { open: boolean; pinned: boolean; tab: MusicPanelTab };

const musicPanel = signal<MusicPanelPreference>({ open: false, pinned: false, tab: "queue" });

const queueRequested = signal(false);
/** Someone asked for the queue. The player of a phone shows it as a sheet. */
export const queueAsked = queueRequested;

export function showQueue() {
  queueRequested.set(true);
  if (showingVisualizer()) back();
}

// Leave room for the regular page layout and keep the visualizer full width.
const musicDockFits = () =>
  width() >= usualPanel + 710 * Math.max(1, fontScale()) &&
  !showingVisualizer();

/** The page the panel was opened or pinned on. Leaving it closes an unpinned
 * panel without a write: `panelOpen` simply stops holding. */
const panelPage = signal<number | undefined>(undefined);

const panelOpen = () => {
  const { open, pinned } = musicPanel();
  return open && (pinned || panelPage() === current().key);
};

/** Whether the queue or the lyrics are open beside music. */
export const musicPanelShown = () => panelOpen();
/** Lets a panel that was left open show beside the current page. */
export const showMusicPanelHere = () => panelPage.set(untracked(current).key);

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

export function PanelLyrics() {
  const id = computed(() => now().serverAudio?.id);
  return (
    <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 16, paddingTop: 12 }}>
      {id()
        ? <Lyrics id={id()!} />
        : <Text style={type.meta}>{t("No lyrics are available for this song.")}</Text>}
    </View>
  );
}

/** How much of the window `PlayerSidePanel` takes from the page. */
export const sidePanelWidth = computed(() =>
  music()
    ? musicDockFits() && panelOpen() ? panelWidth() : 0
    : queueOpen() && !compact()
    ? panelWidth()
    : 0
);

export function PlayerSidePanel() {
  return (
    <PlayingTone>
      <SidePanel />
    </PlayingTone>
  );
}

function SidePanel() {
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
                width: shownPanel(),
                minHeight: 0,
              }}
            >
              <FrameTint side="right" />
              <View
                style={[row, { gap: 4, padding: 10, borderBottomWidth: 1, borderColor: ink.rule }]}
              >
                <View
                  style={[row, {
                    gap: 3,
                    padding: 3,
                    borderRadius: radius.button + 3,
                    borderCurve: curve(),
                    backgroundColor: ink.surface,
                    ...sunken(),
                  }]}
                >
                  <Button
                    small
                    quiet={tab() !== "queue"}
                    id="music-dock-queue"
                    label={t("Queue")}
                    selected={tab() === "queue"}
                    press={() => saveMusicPanel({ tab: "queue" })}
                  />
                  <View>
                    {largeLyrics() ? null : (
                      <Button
                        small
                        quiet={tab() !== "lyrics"}
                        id="music-dock-lyrics"
                        label={t("Lyrics")}
                        selected={tab() === "lyrics"}
                        press={() => saveMusicPanel({ tab: "lyrics" })}
                      />
                    )}
                  </View>
                </View>
                <View style={{ flex: 1 }} />
                <Circle
                  id="pin-music-dock"
                  icon="pin"
                  size={17}
                  label={musicPanel().pinned ? t("Unpin") : t("Pin")}
                  selected={musicPanel().pinned}
                  press={() => saveMusicPanel({ pinned: !musicPanel().pinned })}
                />
                <Circle
                  id="close-queue"
                  label={tab() === "queue" ? t("Close queue") : t("Close lyrics")}
                  icon="close"
                  size={17}
                  press={() => saveMusicPanel({ open: false })}
                />
              </View>
              {tab() === "queue" ? <QueuePanel docked /> : <PanelLyrics />}
              <WidthHandle of="panel" />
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
        action: n.again ? { label: t("Try again"), run: n.again } : undefined,
      })
    );
  });
}

/** What the bar does while music plays, whatever it looks like. */
export function useMusicBar() {
  useNotices();
  clock();
}

/** The player bar with nothing in it. Play continues the saved queue, or shuffles the library. */
export function IdleBar(p: { shuffle: () => void }) {
  useNotices();
  const play = () => hasQueue() ? void resumeQueue() : p.shuffle();
  const shuffle = () => (
    <Circle
      id="idle-shuffle"
      label={t("Shuffle library")}
      icon="shuffle"
      size={18}
      color={ink.secondary}
      press={p.shuffle}
    />
  );
  const playButton = () => (
    <Tap
      depth="primary"
      label={hasQueue() ? t("Resume queue") : t("Play your library")}
      tip
      id="play-pause"
      press={play}
      style={[center, {
        width: 42,
        height: 42,
        borderRadius: 22,
        borderCurve: curve(),
        backgroundColor: ink.accent,
      }]}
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
        paddingHorizontal: compact() ? 10 : 20,
        paddingVertical: 8,
      }]}
    >
      <FrameTint side="bottom" />
      <View style={[row, barSide, { gap: 12 }]}>
        <View
          style={[center, {
            width: compact() ? 40 : 56,
            aspectRatio: 1,
            borderRadius: 7,
            borderCurve: curve(),
            backgroundColor: ink.selected,
          }]}
        >
          <Icon name="music" size={22} color={ink.muted} />
        </View>
        <View style={{ flexShrink: 1, minWidth: 0, gap: 3 }}>
          <Text style={[type.title, { numberOfLines: 1, color: ink.secondary }]}>
            {t("Nothing playing")}
          </Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>
            {hasQueue() ? t("Your queue is ready.") : t("Choose something, or shuffle your music.")}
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
              <Circle
                id="previous-item"
                label={t("Previous")}
                icon="prev"
                disabled
                press={() => {}}
              />
              {playButton()}
              <Circle id="next-item" label={t("Next")} icon="next" disabled press={() => {}} />
              <Toggle
                id="repeat"
                label={repeat() === "off"
                  ? t("Repeat")
                  : repeat() === "all"
                  ? t("Repeat one")
                  : t("Stop repeating")}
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
          <Volume />
        </View>
      )}
    </View>
  );
}

// The expanded view of the playing track: large cover, reactions, what
// plays next, and the file details, over a wash of the cover art.
export function NowPlayingView() {
  return (
    <PlayingTone>
      <PlayingPage />
    </PlayingTone>
  );
}

function PlayingPage() {
  const tone = toneScope();
  const p = () => now();
  // The artist's backgrounds lie behind the page. Without any it keeps the wash of the cover.
  const scene = useScenes(() => p().artist?.id, () => p().artist?.backdrop, () => !paused());
  useBackdrop(() => p().image ?? scene(), {
    art: scene,
    y: createAnimatedValue(0),
    end: () => windowSize().height,
    position: "50% 30%",
    shaded: true,
    dimmed: true,
  });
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
      label={tab() === "lyrics" ? t("Hide lyrics") : t("Lyrics")}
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
          label={t("Close now playing")}
          icon="left"
          filled
          press={closeNowPlaying}
        />
        <Text style={[type.mono, { color: tone().accent }]}>{capitals(t("Now playing"))}</Text>
        <View style={{ flex: 1 }} />
        {compact() && lyrics() ? lyricTab() : null}
        {p().album || p().serverAudio?.kind === "track"
          ? (
            <>
              <Button
                small
                id="open-party"
                icon="party"
                label={t("Party mode")}
                press={() => {
                  partyMode.set(true);
                  choose("visualizer", "close-visualizer");
                }}
              />
              <VisualizerButton open={() => choose("visualizer", "close-visualizer")} />
            </>
          )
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
                  width: coverSide(),
                  aspectRatio: 1,
                }}
              >
                {p().serverAudio && !p().image
                  ? (
                    <View
                      style={[center, {
                        flex: 1,
                        ...rounding.card,
                        backgroundColor: tone().selected,
                      }]}
                    >
                      <Icon name="music" size={76} color={tone().accent} />
                    </View>
                  )
                  : <PlayingCover src={p().image} radius={radius.card} stands />}
              </View>
            )}
          <View style={{ gap: 6, alignItems: compact() ? "center" : "flex-start" }}>
            <Text style={[type.display, { fontSize: compact() ? 28 : 40, numberOfLines: 2 }]}>
              {p().title}
            </Text>
            {p().serverAudio?.known_as
              ? (
                <Text testID="now-known-as" style={[type.title, { color: ink.muted }]}>
                  {p().serverAudio!.known_as}
                </Text>
              )
              : null}
            <Text style={[type.title, { color: ink.secondary }]}>
              {[songArtist(p()) || p().subtitle, p().album?.title].filter(Boolean).join("  ·  ")}
            </Text>
            <PlayingFrom id="now-playing-source" />
            {playingQuality(p())
              ? <Text style={[type.mono, { color: tone().accent }]}>{playingQuality(p())}</Text>
              : null}
          </View>
          {p().album
            ? (
              <View style={row}>
                <Circle
                  id="now-love"
                  label={isLoved(trackId(p())) ? t("Remove from loved songs") : t("Love this song")}
                  icon={isLoved(trackId(p())) ? "heartFilled" : "heart"}
                  selected={isLoved(trackId(p()))}
                  color={isLoved(trackId(p())) ? tone().accent : ink.secondary}
                  press={() => love(p())}
                />
                <Reaction id={trackId(p())} value={1} />
                <Reaction id={trackId(p())} value={-1} />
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
                  label={t("Up next · {upcoming}", { upcoming: upcoming().length })}
                  press={() => choose("next", "now-up-next")}
                />
                <Button
                  id="song-details"
                  small
                  selected={tab() === "details"}
                  label={t("Details")}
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
                          t("Track"),
                          p().album
                            ? t("{findIndex} of {tracks}", {
                              findIndex: String(
                                p().album!.tracks.findIndex((entry) =>
                                  p().id.endsWith("/" + entry.id)
                                ) + 1,
                              ),
                              tracks: p().album!.tracks.length,
                            })
                            : "",
                        ],
                        [
                          t("Album"),
                          p().serverAudio?.parent_title ??
                            (p().album ? p().album!.title + "  ·  " + p().album!.year : ""),
                        ],
                        [t("Artist"), p().serverAudio?.creator ?? songArtist(p())],
                        [t("Length"), time(length())],
                        [t("Quality"), playingQuality(p()) ?? ""],
                        [t("Playback"), playbackPlan()],
                        [t("Loudness"), loudness()],
                        [t("Plays"), String(trackRecord()?.play_count ?? "")],
                        [t("Last played"), lastPlayed()],
                        [t("Released"), p().album?.released ?? ""],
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
  return (
    <PlayingTone>
      <Bar />
    </PlayingTone>
  );
}

function Bar() {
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
        label={queueSelected() ? t("Hide queue") : t("Show queue")}
        icon="queue"
        on={queueSelected()}
        press={() => musicPlaying() ? selectPanel("queue") : queueOpen.update((v) => !v)}
      />
      {lyricsButton()
        ? (
          <>
            <Toggle
              id="open-lyrics"
              label={lyricsShown() ? t("Hide lyrics") : t("Show lyrics")}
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
  const pilotButton = computed(() => !ordered() && !compact() && !tight() && queueTakesSongs());
  // What stands beside the buttons has the same room on both sides, which
  // keeps Play in the middle.
  const transport = (
    <View style={[row, { gap: 6 }]}>
      <View style={[row, barSide, { justifyContent: "flex-end" }]}>
        {compact() ? null : <SongButtons />}
        {pilotButton() ? <AutopilotButton /> : null}
      </View>
      {!ordered() && !compact() && !tight()
        ? (
          <Toggle
            id="shuffle"
            label={t("Shuffle")}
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
              ? t("Repeat")
              : repeat() === "all"
              ? t("Repeat one")
              : t("Stop repeating")}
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
              {live() ? "● " + capitals(t("Live")) : playingQuality(now())?.toUpperCase()}
            </Text>
          )
          : null}
      </View>
    </View>
  );
  return (
    <View
      style={{
        paddingHorizontal: compact() ? 10 : 20,
        paddingVertical: 8,
      }}
    >
      <FrameTint side="bottom" />
      {choosingMode() ? <AutopilotWindow close={() => choosingMode.set(false)} /> : null}
      <View style={[row, { gap: compact() ? 6 : 18 }]}>
        <NowPlaying />
        {/* Both sides have the same room, so Play is in the middle of the bar at every width. */}
        {compact() ? <Play /> : (
          <View style={{ flexShrink: 0, width: barLayout().middle }}>
            {transport}
            {!live() ? <Scrubber /> : null}
            <ListeningControls />
          </View>
        )}
        {compact()
          ? (
            <View style={[row, barSide]}>
              {!live() ? <Skip by={1} /> : null}
              <View style={{ flexGrow: 1 }} />
              {now().album ? <Love item={now()} /> : null}
              <Circle
                id="stop"
                label={t("Stop")}
                icon="close"
                size={18}
                color={ink.secondary}
                press={stop}
              />
            </View>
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
                  label={showingVisualizer() ? t("Close visualizer") : t("Open visualizer")}
                  icon="activity"
                  on={showingVisualizer()}
                  press={toggleVisualizer}
                />
              )
              : null}
            {panelButtons()}
            {volumeButton() ? <Volume /> : null}
            {expandButton()
              ? (
                <Toggle
                  id="open-now-playing"
                  label={nowOpen() ? t("Close now playing") : t("Open now playing")}
                  icon="expand"
                  on={nowOpen()}
                  press={toggleNowPlaying}
                />
              )
              : null}
            <Circle
              id="stop"
              label={t("Stop")}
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
                  <Toggle
                    id="open-now-playing"
                    label={nowOpen() ? t("Close now playing") : t("Open now playing")}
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
            label={dialogTab() === "queue" ? t("Play queue") : t("Lyrics")}
            title={dialogTab() === "queue" ? t("Queue") : t("Lyrics")}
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
