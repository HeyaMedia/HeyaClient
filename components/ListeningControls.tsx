import { AudioPlayer, computed, effect, signal, Text, untracked, View } from "nsh";
import { Menu } from "nsh/base";
import { capitals, plural, t } from "../i18n";
import { minutes, type Playable, time } from "../library";
import { shownCountry } from "../api/directory";
import { songOnAir } from "../api/onAir";
import { isFavoriteStation, listenProblem, setFavoriteStation } from "../api/radio";
import { latest } from "../api/catalog";
import type { Station } from "../model";
import {
  chooseRate,
  length,
  openAudiobook,
  openTitle,
  paused,
  playing,
  position,
  rate,
  skipBy,
  spoken,
  spokenRates,
  tick,
  volume,
} from "../store";
import { addAudioBookmark } from "../reading";
import { center, compact, ink, popupGlass, radius, rounding, row, type } from "../theme";
import { Circle, menuRing, Tap } from "./Controls";
import { Icon } from "./Icon";
import { ChaptersButton } from "./PodcastChapters";
import { MenuRow, menuSurface } from "./Menu";
import { notify } from "./Toast";
import { soundStarted, startFailed } from "../starting";

export const speedLabel = (r: number) => (Number.isInteger(r) ? r.toFixed(1) : String(r)) + "×";

/** The stream to open: the playing station's. */
const wanted = computed(() => {
  const p = playing();
  return p?.live ? p.station?.stream ?? "" : "";
});
const report = signal({ src: "", state: "connecting" as "connecting" | "playing" | "failed" });
function tell(src: string, state: "connecting" | "playing" | "failed") {
  report.set({ src, state });
  if (src !== untracked(wanted)) return;
  if (state === "playing") soundStarted();
  else if (state === "failed") startFailed(t("The stream is unavailable."));
}
const retryTick = signal(0);
/** Retries the current radio stream after a failure. */
export function retryStream() {
  const url = untracked(wanted);
  if (!url) return;
  paused.set(false);
  report.set({ src: url, state: "connecting" });
  retryTick.update((n) => n + 1);
}
/** How the playing station's stream is doing. */
export const streamState = computed(() => {
  const url = wanted();
  if (!url) return "off";
  return report().src === url ? report().state : "connecting";
});

// Opens the station's public stream. A player
// belongs to the effect run that made it, so one run per stream frees it
// when the stream changes.
function useStream() {
  let player: AudioPlayer | undefined;
  const play = (url: string, current: AudioPlayer) =>
    current.play().then(
      () => tell(url, "playing"),
      () => tell(url, "failed"),
    );
  effect(() => {
    retryTick();
    const url = wanted();
    if (!url) return;
    let made: AudioPlayer;
    try {
      made = new AudioPlayer(url, { volume: untracked(volume) });
    } catch {
      queueMicrotask(() => tell(url, "failed"));
      return;
    }
    made.on(
      "buffer",
      (b) => tell(url, b.buffering ? "connecting" : "playing"),
    );
    made.on("error", () => tell(url, "failed"));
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

/** The sound of a radio station and its clock. It stands apart from the player
 * bar, which is drawn anew when the window becomes narrow or wide. */
export function StationSound() {
  useLiveClock();
  useStream();
  return <></>;
}

function Skip(p: { by: number }) {
  const back = p.by < 0;
  return (
    <Tap
      id={back ? "skip-back" : "skip-forward"}
      label={back
        ? plural(Math.abs(p.by), "Back {n} seconds", "Back {n} seconds")
        : plural(Math.abs(p.by), "Forward {n} seconds", "Forward {n} seconds")}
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
  const focus = menuRing();
  return (
    <Menu
      accessibilityLabel={t("Playback speed, {rate}", { rate: speedLabel(rate()) })}
      placement="top"
      popupMacos={popupGlass()}
      popupStyle={menuSurface()}
      onFocusIn={focus.focus}
      onFocusOut={focus.blur}
      trigger={
        <View
          testID="speed"
          style={[
            row,
            center,
            pill,
            { backgroundColor: rate() === 1 ? ink.clear : ink.selected },
            focus.style(),
          ]}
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
      <Each of={spokenRates}>
        {(r) => (
          <MenuRow
            id={"speed-" + r()}
            single
            label={speedLabel(r())}
            checked={rate() === r()}
            run={() => chooseRate(r())}
          />
        )}
      </Each>
    </Menu>
  );
}

// Where the listener is: the audiobook chapter, or the
// time left at the chosen speed.
function Place(p: { item: Playable }) {
  const left = () => Math.max(0, (p.item.duration - position()) / rate());
  const book = p.item.audiobook;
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
        label={t("Open {title}", { title: book.title })}
        press={() => openAudiobook(book)}
        style={[row, {
          gap: 8,
          flexShrink: 1,
          minWidth: 0,
          height: 30,
          paddingHorizontal: 6,
          ...rounding.button,
        }]}
      >
        <Text style={[type.mono, { color: ink.accent }]}>
          {count()
            ? capitals(t("Chapter {number} of {count}", {
              number: chapter?.number ?? index + 1,
              count: count()!,
            }))
            : capitals(t("Chapter {number}", { number: chapter?.number ?? index + 1 }))}
        </Text>
        <Text style={[type.mono, { flexShrink: 1, numberOfLines: 1 }]}>
          {capitals(t("{rest} left", { rest: minutes(Math.ceil(rest() / 60)) }))}
        </Text>
      </Tap>
    );
  }
  return (
    <Tap
      id="open-show"
      label={t("Open {title}", { title: p.item.podcast?.title ?? p.item.subtitle })}
      press={() => p.item.podcast && openTitle(p.item.podcast)}
      style={[row, { height: 30, paddingHorizontal: 6, ...rounding.button }]}
    >
      <Text style={[type.mono, { numberOfLines: 1 }]}>
        {capitals(t("{left} min left", { left: Math.ceil(left() / 60) }))}
      </Text>
    </Tap>
  );
}

function SpokenControls(p: { item: Playable }) {
  effect(() => {
    if (rate() > 2) {
      queueMicrotask(() => {
        if (rate() > 2) {
          rate.set(2);
          notify(t("Playback speed is capped at 2.0× on this player."));
        }
      });
    }
  });
  return (
    <View style={[row, { gap: compact() ? 0 : 6, justifyContent: "center", minWidth: 0 }]}>
      <Skip by={-15} />
      <SpeedMenu />
      <Skip by={30} />
      <ChaptersButton />
      {!compact()
        ? (
          <>
            <View
              style={{ width: 1, height: 18, backgroundColor: ink.rule, marginHorizontal: 4 }}
            />
            <Place item={p.item} />
            <Circle
              id="add-bookmark"
              label={t("Add bookmark at {position}", { position: time(position()) })}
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

/** What stands below a station that names no song. */
export const stationAbout = (s: Station) =>
  [s.genre === s.country ? "" : s.genre, s.country ? shownCountry(s.country) : t("Live radio")]
    .filter(Boolean)
    .join("  ·  ");

/** The song a playing station has on air now, when it says (reactive). */
export const stationSong = (station: Station) => songOnAir(station);

function LiveControls(p: { item: Playable }) {
  const station = p.item.station;
  const liked = () => !!station && isFavoriteStation(station);
  const failed = () => streamState() === "failed";
  const serverFailed = () => failed();
  const state = () =>
    streamState() === "connecting"
      ? capitals(t("Connecting"))
      : failed()
      ? t("Stream unavailable")
      : streamState() === "playing"
      ? capitals(t("Streaming"))
      : "";
  const retryButton = () => (
    <Tap
      id="stream-retry"
      label={t("Retry stream")}
      press={retryStream}
      style={[row, center, pill, { gap: 5, borderColor: ink.poor }]}
    >
      <Icon name="restart" size={12} color={ink.poor} />
      <Text style={[type.label, { fontSize: 12, color: ink.poor }]}>{t("Retry")}</Text>
    </Tap>
  );
  return (
    <View style={[row, { gap: 8, justifyContent: "center", minWidth: 0, height: 36 }]}>
      {compact()
        ? (
          serverFailed()
            ? (
              <>
                <Text style={[type.meta, { color: ink.poor }]}>{t("Stream unavailable")}</Text>
                {retryButton()}
              </>
            )
            : (
              <View
                accessible
                accessibilityLabel={t("Live")}
                style={[row, pill, { gap: 5, borderColor: ink.poor }]}
              >
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ink.poor }} />
                <Text style={[type.mono, { color: ink.poor, fontSize: 10 }]}>
                  {capitals(t("Live"))}
                </Text>
              </View>
            )
        )
        : <Text style={[type.time, { color: ink.muted }]}>{time(position())}</Text>}
      {state() && !compact()
        ? (
          serverFailed()
            ? (
              <>
                <Text style={[type.meta, { color: ink.poor }]}>{t("Stream unavailable")}</Text>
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
              ? t("Remove {title} from favorites", { title: station.title })
              : t("Add {title} to favorites", { title: station.title })}
            icon={liked() ? "heartFilled" : "heart"}
            size={16}
            selected={liked()}
            color={liked() ? ink.accent : ink.secondary}
            press={() =>
              void setFavoriteStation(station, !untracked(liked)).catch((e) =>
                notify(
                  t("Could not save the favorite. {listenProblem}", {
                    listenProblem: listenProblem(e),
                  }),
                  { tone: "poor" },
                )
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
 * music. The sound itself is `StationSound`.
 */
export function ListeningControls() {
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
