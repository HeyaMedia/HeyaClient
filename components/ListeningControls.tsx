import { AudioPlayer, computed, effect, signal, Text, untracked, View } from "nsh";
import { Menu, MenuItem } from "nsh/base";
import { minutes, type Playable, time } from "../library";
import { fixtures } from "../api/client";
import { songOnAir } from "../api/onAir";
import { isFavoriteStation, listenProblem, setFavoriteStation } from "../api/radio";
import { latest } from "../api/catalog";
import type { Chapter, Station } from "../model";
import {
  addAudioBookmark,
  chooseRate,
  length,
  openAudiobook,
  openStation,
  openTitle,
  paused,
  playing,
  position,
  radioStreams,
  rate,
  seek,
  skipBy,
  spoken,
  spokenRates,
  tick,
  volume,
} from "../store";
import { center, compact, ink, radius, ring, row, type } from "../theme";
import { Circle, Tap } from "./Controls";
import { Icon } from "./Icon";
import { notify } from "./Toast";

export const speedLabel = (r: number) => (Number.isInteger(r) ? r.toFixed(1) : String(r)) + "×";

/** The chapter that contains `seconds`, with its position in the list. */
export function chapterAt(chapters: Chapter[] | undefined, seconds: number) {
  if (!chapters?.length) return undefined;
  let index = 0;
  chapters.forEach((c, i) => {
    if (c.start <= seconds) index = i;
  });
  return { index, chapter: chapters[index] };
}

/** What a station's simulated transport reports after `seconds` on air. */
export function onAir(station: Station, seconds: number) {
  const list = station.playlist;
  if (!list?.length) return undefined;
  const total = list.reduce((sum, b) => sum + b.seconds, 0);
  let at = Math.floor(seconds) % total;
  for (let index = 0; index < list.length; index++) {
    if (at < list[index].seconds) {
      return { index, track: list[index], left: list[index].seconds - at };
    }
    at -= list[index].seconds;
  }
  return undefined;
}

/** The stream to open: the playing station's, while "Play radio streams" is on. A server's stations have no preview and always stream. */
const wanted = computed(() => {
  const p = playing();
  return (radioStreams() || !fixtures()) && p?.live ? (p.station?.stream ?? "") : "";
});
const report = signal({ src: "", state: "connecting" as "connecting" | "playing" | "failed" });
const retryTick = signal(0);
/** Retries the current radio stream after a failure. */
export function retryStream() {
  const url = untracked(wanted);
  if (!url) return;
  paused.set(false);
  report.set({ src: url, state: "connecting" });
  retryTick.update((n) => n + 1);
}
/** How a real stream is doing while "Play radio streams" is on. */
export const streamState = computed(() => {
  const url = wanted();
  if (!url) return "off";
  return report().src === url ? report().state : "connecting";
});

// Opens the station's public stream while the setting is on. A player
// belongs to the effect run that made it, so one run per stream frees it
// when the stream changes. The simulated transport keeps time either way,
// so a failed stream falls back to it without stopping playback.
function useStream() {
  let player: AudioPlayer | undefined;
  const play = (url: string, current: AudioPlayer) =>
    current.play().then(
      () => report.set({ src: url, state: "playing" }),
      () => report.set({ src: url, state: "failed" }),
    );
  effect(() => {
    retryTick();
    const url = wanted();
    if (!url) return;
    let made: AudioPlayer;
    try {
      made = new AudioPlayer(url, { volume: untracked(volume) });
    } catch {
      queueMicrotask(() => report.set({ src: url, state: "failed" }));
      return;
    }
    made.on(
      "buffer",
      (b) => report.set({ src: url, state: b.buffering ? "connecting" : "playing" }),
    );
    made.on("error", () => report.set({ src: url, state: "failed" }));
    player = made;
    if (!untracked(paused)) play(url, made);
    return () => {
      if (player === made) player = undefined;
      made.dispose();
    };
  });
  effect(() => {
    const stop = paused();
    const url = untracked(wanted);
    if (!player || !url) return;
    if (stop) player.pause();
    else play(url, player);
  });
  effect(() => {
    const level = volume();
    if (player) player.volume = level;
  });
}

// The live transport counts time on air. Episodes and chapters use the
// playbar's own clock.
function useLiveClock() {
  effect(() => {
    if (!playing()?.live || paused()) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });
}

function Skip(p: { by: number }) {
  const back = p.by < 0;
  return (
    <Tap
      id={back ? "skip-back" : "skip-forward"}
      label={(back ? "Back " : "Forward ") + Math.abs(p.by) + " seconds"}
      press={() => skipBy(p.by)}
      style={[center, { width: 40, height: 40, borderRadius: radius.round }]}
    >
      <Icon name={back ? "skipBack" : "skipForward"} size={26} color={ink.secondary} />
      <Text
        style={[
          type.mono,
          {
            position: "absolute",
            top: 15,
            fontSize: 8.5,
            letterSpacing: 0,
            fontWeight: 700,
            color: ink.secondary,
          },
        ]}
      >
        {String(Math.abs(p.by))}
      </Text>
    </Tap>
  );
}

const pill = {
  height: 30,
  paddingHorizontal: 10,
  get borderRadius() {
    return radius.round;
  },
  borderWidth: 1,
  get borderColor() {
    return ink.rule;
  },
} as const;

function SpeedMenu() {
  return (
    <Menu
      accessibilityLabel={"Playback speed, " + speedLabel(rate())}
      placement="top"
      popupStyle={{
        backgroundColor: ink.raised,
        borderRadius: radius.card,
        padding: 6,
        borderWidth: 1,
        borderColor: ink.rule,
        minWidth: 150,
      }}
      focusVisibleStyle={ring()}
      trigger={
        <View
          testID="speed"
          style={[row, center, pill, { backgroundColor: rate() === 1 ? ink.clear : ink.selected }]}
        >
          <Text
            style={[type.mono, {
              fontSize: 11,
              color: rate() === 1 ? ink.secondary : ink.accent,
              letterSpacing: 0.5,
            }]}
          >
            {speedLabel(rate())}
          </Text>
        </View>
      }
    >
      <Each of={spokenRates()}>
        {(r) => (
          <MenuItem
            testID={"speed-" + r()}
            role="menuitemradio"
            checked={rate() === r()}
            onSelect={() => chooseRate(r())}
            style={[row, {
              gap: 10,
              paddingVertical: 9,
              paddingHorizontal: 12,
              borderRadius: radius.button,
            }]}
            hoverStyle={{ backgroundColor: ink.hover }}
            focusStyle={{ backgroundColor: ink.hover }}
          >
            <Text style={[type.label, { flex: 1, color: rate() === r() ? ink.accent : ink.text }]}>
              {speedLabel(r())}
            </Text>
            {rate() === r() ? <Icon name="check" size={14} color={ink.accent} /> : null}
          </MenuItem>
        )}
      </Each>
    </Menu>
  );
}

// Chapter markers inside an episode: the current one, and a menu to jump.
function Chapters(p: { item: Playable }) {
  const at = () => chapterAt(p.item.chapters, position());
  return (
    <Menu
      accessibilityLabel={"Chapter " + ((at()?.index ?? 0) + 1) + ", " +
        (at()?.chapter.title ?? "")}
      placement="top"
      popupStyle={{
        backgroundColor: ink.raised,
        borderRadius: radius.card,
        padding: 6,
        borderWidth: 1,
        borderColor: ink.rule,
        minWidth: 260,
      }}
      focusVisibleStyle={ring()}
      style={{ flexShrink: 1, minWidth: 0 }}
      trigger={
        <View
          testID="chapters"
          style={[row, {
            gap: 8,
            minWidth: 0,
            height: 30,
            paddingHorizontal: 6,
            borderRadius: radius.button,
          }]}
        >
          <Text style={[type.mono, { color: ink.accent }]}>
            CH {(at()?.index ?? 0) + 1}/{p.item.chapters!.length}
          </Text>
          <Text style={[type.meta, { flexShrink: 1, numberOfLines: 1, color: ink.secondary }]}>
            {at()?.chapter.title}
          </Text>
        </View>
      }
    >
      <Each of={p.item.chapters!}>
        {(c, i) => (
          <MenuItem
            testID={"chapter-menu-" + i()}
            role="menuitemradio"
            checked={at()?.index === i()}
            onSelect={() => seek(c().start)}
            style={[row, {
              gap: 12,
              paddingVertical: 9,
              paddingHorizontal: 12,
              borderRadius: radius.button,
            }]}
            hoverStyle={{ backgroundColor: ink.hover }}
            focusStyle={{ backgroundColor: ink.hover }}
          >
            <Text style={[type.time, { width: 42, color: ink.muted }]}>{time(c().start)}</Text>
            <Text
              style={[type.label, { flex: 1, color: at()?.index === i() ? ink.accent : ink.text }]}
            >
              {c().title}
            </Text>
          </MenuItem>
        )}
      </Each>
    </Menu>
  );
}

// Where the listener is: chapter markers, the audiobook chapter, or the
// time left at the chosen speed.
function Place(p: { item: Playable }) {
  const left = () => Math.max(0, (p.item.duration - position()) / rate());
  const book = p.item.audiobook;
  if (p.item.chapters?.length) return <Chapters item={p.item} />;
  if (book) {
    const chapter = p.item.serverChapter;
    const index = book.chapters.findIndex((c) => c.id === p.item.id);
    const count = () => chapter ? latest(book.server)?.total_count : book.chapters.length;
    const rest = () =>
      chapter
        ? Math.max(0, length() - position()) / rate()
        : (book.chapters.slice(index + 1).reduce((s, c) => s + c.seconds, 0) + p.item.duration -
          position()) / rate();
    return (
      <Tap
        id="open-audiobook"
        label={"Open " + book.title}
        press={() => openAudiobook(book)}
        style={[row, {
          gap: 8,
          flexShrink: 1,
          minWidth: 0,
          height: 30,
          paddingHorizontal: 6,
          borderRadius: radius.button,
        }]}
      >
        <Text style={[type.mono, { color: ink.accent }]}>
          {"CHAPTER " + (chapter?.number ?? index + 1) + (count() ? " OF " + count() : "")}
        </Text>
        <Text style={[type.mono, { flexShrink: 1, numberOfLines: 1 }]}>
          {minutes(Math.ceil(rest() / 60)).toUpperCase()} LEFT
        </Text>
      </Tap>
    );
  }
  return (
    <Tap
      id="open-show"
      label={"Open " + (p.item.podcast?.title ?? p.item.subtitle)}
      press={() => p.item.podcast && openTitle(p.item.podcast)}
      style={[row, { height: 30, paddingHorizontal: 6, borderRadius: radius.button }]}
    >
      <Text style={[type.mono, { numberOfLines: 1 }]}>{Math.ceil(left() / 60)} MIN LEFT</Text>
    </Tap>
  );
}

function SpokenControls(p: { item: Playable }) {
  effect(() => {
    if (!fixtures() && rate() > 2) {
      queueMicrotask(() => {
        if (rate() > 2) {
          rate.set(2);
          notify("Playback speed is capped at 2.0× on this player.");
        }
      });
    }
  });
  return (
    <View style={[row, { gap: compact() ? 0 : 6, justifyContent: "center", minWidth: 0 }]}>
      <Skip by={-15} />
      <SpeedMenu />
      <Skip by={30} />
      {!compact()
        ? (
          <>
            <View
              style={{ width: 1, height: 18, backgroundColor: ink.rule, marginHorizontal: 4 }}
            />
            <Place item={p.item} />
            <Circle
              id="add-bookmark"
              label={"Add bookmark at " + time(position())}
              icon="bookmark"
              size={16}
              color={ink.secondary}
              press={() => addAudioBookmark(p.item, position())}
            />
          </>
        )
        : null}
    </View>
  );
}

function LiveControls(p: { item: Playable }) {
  const station = p.item.station;
  const now = () => station ? onAir(station, position())?.track ?? songOnAir(station) : undefined;
  const liked = () => !!station && isFavoriteStation(station);
  const failed = () => streamState() === "failed";
  const serverFailed = () => failed() && !fixtures();
  const state = () =>
    streamState() === "connecting"
      ? "CONNECTING"
      : failed()
      ? fixtures() ? "STREAM UNAVAILABLE · PREVIEW" : "Stream unavailable"
      : streamState() === "playing"
      ? "STREAMING"
      : "";
  const retryButton = () => (
    <Tap
      id="stream-retry"
      label="Retry stream"
      press={retryStream}
      style={[row, center, pill, { gap: 5, borderColor: ink.poor }]}
    >
      <Icon name="restart" size={12} color={ink.poor} />
      <Text style={[type.label, { fontSize: 12, color: ink.poor }]}>Retry</Text>
    </Tap>
  );
  return (
    <View style={[row, { gap: 8, justifyContent: "center", minWidth: 0, height: 36 }]}>
      {compact()
        ? (
          serverFailed()
            ? (
              <>
                <Text style={[type.meta, { color: ink.poor }]}>Stream unavailable</Text>
                {retryButton()}
              </>
            )
            : (
              <View
                accessible
                accessibilityLabel="Live"
                style={[row, pill, { gap: 5, borderColor: ink.poor }]}
              >
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ink.poor }} />
                <Text style={[type.mono, { color: ink.poor, fontSize: 10 }]}>LIVE</Text>
              </View>
            )
        )
        : <Text style={[type.time, { color: ink.muted }]}>{time(position())}</Text>}
      {!compact() && station
        ? (
          <Tap
            id="open-station"
            label={"Open " + station.title}
            press={() => openStation(station)}
            style={[row, {
              gap: 8,
              flexShrink: 1,
              minWidth: 0,
              height: 30,
              paddingHorizontal: 6,
              borderRadius: radius.button,
            }]}
          >
            <Text style={[type.mono, { color: ink.accent }]}>NOW</Text>
            <Text style={[type.meta, { flexShrink: 1, numberOfLines: 1, color: ink.secondary }]}>
              {now() ? [now()!.title, now()!.artist].filter(Boolean).join("  ·  ") : station.now}
            </Text>
          </Tap>
        )
        : null}
      {state() && !compact()
        ? (
          serverFailed()
            ? (
              <>
                <Text style={[type.meta, { color: ink.poor }]}>Stream unavailable</Text>
                {retryButton()}
              </>
            )
            : (
              <Text style={[type.mono, { fontSize: 10, color: failed() ? ink.poor : ink.muted }]}>
                {state()}
              </Text>
            )
        )
        : null}
      {station && !compact()
        ? (
          <Circle
            id="favorite-playing"
            label={liked()
              ? "Remove " + station.title + " from favorites"
              : "Add " + station.title + " to favorites"}
            icon={liked() ? "heartFilled" : "heart"}
            size={16}
            selected={liked()}
            color={liked() ? ink.accent : ink.secondary}
            press={() =>
              void setFavoriteStation(station, !untracked(liked)).catch((e) =>
                notify("Could not save the favorite. " + listenProblem(e), { tone: "poor" })
              )}
          />
        )
        : null}
    </View>
  );
}

/**
 * Playbar controls for spoken audio and live radio: speed, skip back 15 s
 * and forward 30 s, chapter and bookmark for episodes and audiobooks, and
 * the live state and now-playing track for stations. Renders nothing for
 * music.
 */
export function ListeningControls() {
  useLiveClock();
  useStream();
  return (
    <>
      {playing() && spoken(playing())
        ? <SpokenControls item={playing()} />
        : playing()?.live
        ? <LiveControls item={playing()} />
        : null}
    </>
  );
}
