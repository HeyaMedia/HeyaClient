// The music player of the phone layout: a small bar above the tabs, and a full screen that is
// pulled up from it. The cover rules there. The wave seeks, and the queue, the lyrics, the sound
// and the song's facts are one tap away as sheets.
import {
  AnimatedValue,
  computed,
  effect,
  Image,
  PanResponder,
  safeArea,
  signal,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { useArt } from "../api/artwork";
import { capitals, t } from "../i18n";
import { type Playable, songArtist } from "../library";
import { useScenes } from "../components/ArtistArt";
import { SoftArt } from "../components/Backdrop";
import { toneScope } from "../components/ArtTone";
import { ArtView, Circle, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon, type SymbolName } from "../components/Icon";
import { FactOverlay } from "../components/FactLinks";
import { openArtistOf } from "../components/KnownFor";
import { ListeningControls, stationAbout, stationSong } from "../components/ListeningControls";
import { PhoneSheet } from "../components/PhoneSheet";
import { createSlide } from "../components/slide";
import { Love } from "../components/SongTools";
import {
  advance,
  canAdvance,
  closeNowPlaying,
  current,
  cycleRepeat,
  length,
  nowOpen,
  openAlbum,
  openAudiobook,
  openStation,
  paused,
  position,
  queue,
  queueIndex,
  repeat,
  shuffled,
  spoken,
  togglePause,
  toggleShuffle,
} from "../store";
import {
  center,
  fill,
  handheld,
  ink,
  radius,
  reduceMotion,
  rounding,
  row,
  sideInsets,
  type,
} from "../theme";
import { AutopilotWindow, choosingMode } from "./Autopilot";
import { now, Play, PlayingFrom } from "./controls";
import {
  Equalizer,
  MorePlayer,
  music,
  PanelLyrics,
  queueAsked,
  SleepTimer,
  Timeline,
  useMusicBar,
} from "./Player";
import { PlayingTone } from "./PlayingTone";
import { QueuePanel } from "./Queue";
import { Devices } from "./Remote";
import { waitingAudio } from "./ServerAudio";
import { AudioInfo } from "./SongInfo";
import { WaveformSeek } from "./Visualizer";

const tall = () => windowSize().height;
/** The full screen player. */
export const phonePlayer = createSlide("bottom", tall);
/** What lies over the full screen player as a sheet. */
const sheet = signal<"queue" | "lyrics" | null>(null);

/** The name of what plays: a station's song stands where a song's title does. */
const line = () => {
  const p = now();
  const song = p.station ? stationSong(p.station) : undefined;
  return {
    title: song?.title ?? p.title,
    below: waitingAudio()
      ? t("Waiting for the server")
      : p.station
      ? song
        ? [song.artist, p.station.title].filter(Boolean).join("  ·  ")
        : stationAbout(p.station)
      : songArtist(p) || p.subtitle,
  };
};
const fallback = (p: Playable): SymbolName =>
  p.station ? "radio" : p.podcast ? "podcast" : p.audiobook ? "headphones" : "music";

/** The full screen of the desktop layout became the one of a phone: a menu or a key opened it. */
export function usePhonePlayer() {
  effect(() => {
    if (!handheld() || !nowOpen()) return;
    const view = current().views?.["now-playing"];
    if (view === "visualizer") return;
    queueMicrotask(() => {
      closeNowPlaying();
      phonePlayer.show();
      if (view === "lyrics") sheet.set("lyrics");
    });
  });
  effect(() => {
    if (!handheld() || !queueAsked()) return;
    queueMicrotask(() => {
      queueAsked.set(false);
      sheet.set("queue");
    });
  });
}

/** The small player at the bottom edge. A tap or a swipe up opens the full screen. */
export function MiniPlayer() {
  return (
    <PlayingTone>
      <Mini />
    </PlayingTone>
  );
}

function Mini() {
  useMusicBar();
  const tone = toneScope();
  const share = () => length() > 0 ? Math.min(1, position() / length()) * 100 : 0;
  const live = () => !!now().live;
  return (
    <View
      testID="mini-player"
      {...phonePlayer.puller}
      style={{
        ...sideInsets(),
        paddingBottom: "env(safe-area-inset-bottom)",
        backgroundColor: ink.raised,
        boxShadow: ink.floatShadow,
      }}
    >
      <View style={[fill, { backgroundImage: tone().sheen, pointerEvents: "none" }]} />
      <View>
        <View style={[row, { height: 64, paddingRight: 8 }]}>
          <Tap
            id="open-now-playing"
            label={t("Open now playing")}
            about={line().title}
            press={phonePlayer.show}
            hover={{}}
            style={[row, { flex: 1, minWidth: 0, height: "100%", gap: 12, paddingLeft: 12 }]}
          >
            <View style={{ width: 44, height: 44 }}>
              <ArtView
                src={now().image || undefined}
                radius={9}
                stands
                fallbackIcon={fallback(now())}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={[type.title, { numberOfLines: 1 }]}>{line().title}</Text>
              <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>
                {line().below}
              </Text>
            </View>
          </Tap>
          <Play />
          {live() ? null : (
            <Circle
              id="next-item"
              label={t("Next")}
              icon="next"
              size={19}
              disabled={!canAdvance(1)}
              press={() => advance(1)}
            />
          )}
        </View>
        {live() ? null : (
          <View
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              height: 2.5,
              backgroundColor: ink.track,
              pointerEvents: "none",
            }}
          >
            <View
              style={{ width: `${share()}%`, height: "100%", backgroundColor: tone().accent }}
            />
          </View>
        )}
      </View>
    </View>
  );
}

/** The full screen player and its sheets, over the whole app. */
export function PhonePlayer() {
  usePhonePlayer();
  return (
    <PlayingTone>
      {phonePlayer.mounted()
        ? (
          <View
            testID="phone-player"
            {...phonePlayer.pusher}
            style={[
              fill,
              { zIndex: 15, overflow: "hidden", backgroundColor: ink.stage },
              phonePlayer
                .place(),
            ]}
          >
            <Colors />
            <FactOverlay close={phonePlayer.hide}>
              <Full />
            </FactOverlay>
          </View>
        )
        : null}
      <Sheets />
    </PlayingTone>
  );
}

function Sheets() {
  const close = () => sheet.set(null);
  return (
    <>
      {sheet() === "queue"
        ? (
          <PhoneSheet
            label={t("Play queue")}
            title={t("Queue")}
            closeId="close-queue-dialog"
            close={close}
            tall
          >
            <FactOverlay
              close={() => {
                close();
                phonePlayer.hide();
              }}
            >
              <QueuePanel dialog />
            </FactOverlay>
          </PhoneSheet>
        )
        : sheet() === "lyrics"
        ? (
          <PhoneSheet
            label={t("Lyrics")}
            title={now().title}
            eyebrow={t("Lyrics")}
            closeId="close-lyrics-dialog"
            close={close}
            tall
          >
            <PanelLyrics />
          </PhoneSheet>
        )
        : null}
      {choosingMode() ? <AutopilotWindow close={() => choosingMode.set(false)} /> : null}
    </>
  );
}

/** The room takes its light from the cover: the picture itself, soft, and its three main colors. */
function Colors() {
  const tone = toneScope();
  const src = useArt(() => now().image);
  // The artist's backgrounds, where there are some, cover the soft picture of the cover.
  const scene = useScenes(
    () => now().artist?.id,
    () => now().artist?.backdrop,
    () => phonePlayer.open() && !paused(),
  );
  return (
    <View testID="phone-colors" style={[fill, { pointerEvents: "none" }]}>
      {src()
        ? (
          <Image
            src={src()}
            blurRadius={44}
            style={{
              position: "absolute",
              top: "-12%",
              bottom: "-12%",
              left: "-25%",
              right: "-25%",
              objectFit: "cover",
              filter: "brightness(0.62) saturate(1.5)",
            }}
          />
        )
        : null}
      <SoftArt art={scene()} dim={0.3} />
      <View
        style={[fill, {
          backgroundImage: `linear-gradient(160deg, ${tone().flow[0]}52 0%, ${
            tone().flow[1]
          }1f 46%, #07070a00 72%)`,
        }]}
      />
      <View
        style={[fill, {
          backgroundImage:
            "linear-gradient(to bottom, #07070a59 0%, #07070a1f 24%, #07070a73 58%, #07070ad9 100%)",
        }]}
      />
    </View>
  );
}

function Full() {
  onEscape(() => sheet() ? sheet.set(null) : phonePlayer.hide());
  const tone = toneScope();
  const wide = () => windowSize().width > windowSize().height;
  const live = () => !!now().live;
  const songs = computed(music);
  const room = () => tall() - safeArea().top - safeArea().bottom;
  /** The bars of a browser take a good part of a small phone. */
  const tight = () => room() < 740;
  const side = () =>
    Math.floor(
      wide()
        ? Math.min(windowSize().width * 0.4, room() - 84)
        : Math.min(windowSize().width - 48, room() - (tight() ? 376 : 456) - (songs() ? 0 : 64)),
    );
  const next = () => queue()[queueIndex() + 1];
  const leave = (then: () => void) => () => {
    phonePlayer.hide();
    then();
  };
  const names = () => (
    <View style={[row, { gap: 8, alignSelf: "stretch" }]}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text
          testID="now-title"
          role="header"
          style={[type.page, {
            fontSize: 24,
            lineHeight: 30,
            letterSpacing: -0.6,
            numberOfLines: 2,
          }]}
        >
          {line().title}
        </Text>
        <Tap
          id="now-artist"
          label={t("Open {title}", { title: line().below })}
          disabled={!now().artist && !now().station && !now().audiobook}
          press={leave(() =>
            now().station
              ? openStation(now().station!)
              : now().audiobook
              ? openAudiobook(now().audiobook!)
              : openArtistOf(now())
          )}
          hover={{ opacity: 0.8 }}
          style={{ minHeight: 28, justifyContent: "center", opacity: 1, alignSelf: "flex-start" }}
        >
          <Text style={[type.title, { fontSize: 17, numberOfLines: 1, color: tone().accent }]}>
            {line().below}
          </Text>
        </Tap>
        {now().album
          ? (
            <Tap
              id="now-album"
              label={t("Open {title}", { title: now().album!.title })}
              press={leave(() => openAlbum(now().artist!, now().album!))}
              hover={{ opacity: 0.8 }}
              style={{ minHeight: 24, justifyContent: "center", alignSelf: "flex-start" }}
            >
              <Text style={[type.meta, { fontSize: 14, numberOfLines: 1, color: ink.secondary }]}>
                {now().album!.title}
              </Text>
            </Tap>
          )
          : null}
      </View>
      {now().album ? <Love item={now()} /> : null}
    </View>
  );
  const ordered = () => live() || spoken(now());
  const transport = () => (
    <View style={[row, { alignSelf: "stretch", justifyContent: "space-between" }]}>
      {ordered() ? <View style={{ width: 48 }} /> : (
        <Big
          id="shuffle"
          label={t("Shuffle")}
          icon="shuffle"
          size={21}
          on={shuffled()}
          press={toggleShuffle}
        />
      )}
      {live() ? null : (
        <Big
          id="previous-item"
          label={t("Previous")}
          icon="prev"
          size={30}
          disabled={!canAdvance(-1)}
          press={() => advance(-1)}
        />
      )}
      <Tap
        id="play-pause"
        depth="primary"
        label={paused() ? t("Play") : t("Pause")}
        press={togglePause}
        style={[center, {
          width: 76,
          height: 76,
          borderRadius: 38,
          backgroundColor: tone().accent,
          boxShadow: `0 10px 34px ${tone().flow[0]}66`,
        }]}
      >
        <Icon name={paused() ? "play" : "pause"} size={34} color={tone().onPrimary} />
      </Tap>
      {live() ? null : (
        <Big
          id="next-item-large"
          label={t("Next")}
          icon="next"
          size={30}
          disabled={!canAdvance(1)}
          press={() => advance(1)}
        />
      )}
      {ordered() ? <View style={{ width: 48 }} /> : (
        <Big
          id="repeat"
          label={repeat() === "off"
            ? t("Repeat")
            : repeat() === "all"
            ? t("Repeat one")
            : t("Stop repeating")}
          icon={repeat() === "one" ? "repeatOne" : "repeat"}
          size={21}
          on={repeat() !== "off"}
          press={cycleRepeat}
        />
      )}
    </View>
  );
  const tools = () => (
    <View style={[row, { alignSelf: "stretch", justifyContent: "space-between" }]}>
      {songs()
        ? (
          <Big
            id="open-lyrics"
            label={t("Show lyrics")}
            icon="captions"
            size={20}
            press={() => sheet.set("lyrics")}
          />
        )
        : null}
      {live() ? null : <SleepTimer />}
      <Devices />
      {songs() ? <AudioInfo /> : null}
      <Big
        id="open-queue"
        label={t("Show queue")}
        icon="queue"
        size={20}
        press={() =>
          sheet.set("queue")}
      />
    </View>
  );
  const seek = () => (
    <View style={{ alignSelf: "stretch" }}>
      {live() ? null : songs() ? <WaveformSeek height={52} below /> : <Timeline />}
    </View>
  );
  return (
    <View
      style={{
        flex: 1,
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        ...sideInsets(),
      }}
    >
      <View style={[center, { height: 14 }]}>
        <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: "#ffffff52" }} />
      </View>
      <View style={[row, { height: 48, paddingHorizontal: 10 }]}>
        <Big
          id="close-now-playing"
          label={t("Close now playing")}
          icon="down"
          size={22}
          press={phonePlayer.hide}
        />
        <View style={[center, { flex: 1, minWidth: 0 }]}>
          {now().station
            ? <Text style={[type.mono, { color: tone().accent }]}>{capitals(t("Live"))}</Text>
            : <PlayingFrom id="now-playing-source" close={phonePlayer.hide} />}
        </View>
        <MorePlayer lyrics={() => sheet.set("lyrics")} />
      </View>
      <Equalizer hidden />
      {wide()
        ? (
          <View style={[row, { flex: 1, minHeight: 0, gap: 28, paddingHorizontal: 28 }]}>
            <Covers side={side()} alone />
            <View style={{ flex: 1, minWidth: 0, gap: 6, justifyContent: "center" }}>
              {names()}
              {seek()}
              {transport()}
              {tools()}
            </View>
          </View>
        )
        : (
          <View
            style={{
              flex: 1,
              minHeight: 0,
              paddingHorizontal: 24,
              paddingBottom: 6,
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View style={[center, { flexGrow: 1 }]}>
              <Covers side={Math.max(120, side())} />
            </View>
            <View style={{ alignSelf: "stretch", gap: tight() ? 6 : 12 }}>
              {names()}
              {seek()}
              <ListeningControls />
              {transport()}
              {tools()}
              {tight() ? null : (
                <Tap
                  id="now-up-next"
                  label={t("Show queue")}
                  about={next()?.title}
                  press={() => sheet.set("queue")}
                  hover={{}}
                  style={[row, center, { gap: 7, minHeight: 30, opacity: next() ? 1 : 0 }]}
                >
                  <Text style={[type.mono, { fontSize: 10, color: tone().accent }]}>
                    {capitals(t("Up next"))}
                  </Text>
                  <Text
                    style={[type.meta, { flexShrink: 1, numberOfLines: 1, color: ink.secondary }]}
                  >
                    {next()?.title ?? ""}
                  </Text>
                </Tap>
              )}
            </View>
          </View>
        )}
    </View>
  );
}

/** A button for a thumb, without a surface. */
function Big(p: {
  id: string;
  label: string;
  icon: SymbolName;
  size: number;
  on?: boolean;
  disabled?: boolean;
  press: () => void;
}) {
  const tone = toneScope();
  return (
    <Tap
      id={p.id}
      label={p.label}
      selected={p.on}
      disabled={p.disabled}
      press={p.press}
      style={[center, { width: 48, height: 48, borderRadius: radius.round }]}
    >
      <Icon name={p.icon} size={p.size} color={p.on ? tone().accent : ink.text} />
      {p.on
        ? (
          <View
            style={{
              position: "absolute",
              bottom: 5,
              width: 4,
              height: 4,
              borderRadius: 2,
              backgroundColor: tone().accent,
            }}
          />
        )
        : null}
    </Tap>
  );
}

/** The cover, with its neighbors of the queue beside it. A swipe to the side changes the song. */
function Covers(p: {
  side: number;
  /** On its side, the phone has the words where the next cover would show. */
  alone?: boolean;
}) {
  const tone = toneScope();
  const x = new AnimatedValue(0);
  const step = () => p.side + 28;
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      Math.abs(g.dx) > 9 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
    onPanResponderMove: (_, g) => {
      const free = canAdvance(g.dx < 0 ? 1 : -1);
      x.set(free ? g.dx : g.dx * 0.25);
    },
    onPanResponderRelease: (_, g) => {
      const by = g.dx < 0 ? 1 : -1;
      const far = Math.abs(g.dx) > p.side * 0.28 || Math.abs(g.vx) > 500;
      if (!far || !untracked(() => canAdvance(by))) {
        void x.spring(0, { stiffness: 300, damping: 30 });
        return;
      }
      void x.timing(-by * step(), { duration: reduceMotion() ? 0 : 170 }).then(() => {
        advance(by);
        x.set(0);
      });
    },
    onPanResponderTerminate: () => void x.spring(0, { stiffness: 300, damping: 30 }),
    onPanResponderTerminationRequest: () => false,
  }).panHandlers;
  const cover = (item: () => Playable | undefined, at: number) => (
    <View
      style={{
        position: "absolute",
        top: 0,
        left: at * step(),
        width: p.side,
        height: p.side,
        opacity: item() ? 1 : 0,
      }}
    >
      {at === 0
        ? (
          <View
            style={[fill, {
              ...rounding.card,
              boxShadow: `0 4px 12px #00000066, 0 26px 70px ${tone().flow[0]}59`,
              transform: `scale(${paused() ? 0.93 : 1})`,
              transitionProperty: "transform",
              transitionDuration: reduceMotion() ? 0 : 320,
            }]}
          >
            <ArtView
              src={item()?.image || undefined}
              radius={radius.card}
              fallbackIcon={fallback(now())}
            />
            <View
              style={[fill, {
                ...rounding.card,
                boxShadow: ink.coverEdge,
                pointerEvents: "none",
              }]}
            />
          </View>
        )
        : <ArtView src={item()?.image || undefined} radius={radius.card} fallbackIcon="music" />}
    </View>
  );
  return (
    <View {...pan} testID="now-cover" style={{ width: p.side, height: p.side }}>
      <View style={[fill, { transform: [{ translateX: x }] }]}>
        {cover(() => p.alone ? undefined : queue()[queueIndex() - 1], -1)}
        {cover(now, 0)}
        {cover(() => p.alone ? undefined : queue()[queueIndex() + 1], 1)}
      </View>
    </View>
  );
}
