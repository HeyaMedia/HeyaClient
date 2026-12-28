// Playback across the account's devices. This client reports what it plays,
// follows the commands of other devices, and controls them in turn.
import {
  cleanup,
  computed,
  effect,
  Scroll,
  signal,
  Text,
  untracked,
  View,
  type ViewStyle,
} from "nsh";
import { Slider } from "nsh/base";
import { t } from "../i18n";
import { clockTime, dayAndTime } from "../i18n/dates";
import { FrameTint } from "../components/FrameTint";
import { BarPopover } from "./BarPopover";
import { PanelHead } from "../components/Panel";
import { toneScope } from "../components/ArtTone";
import { onEscape } from "../components/Escape";
import * as catalog from "../api/catalog";
import { describe, sessionVersion } from "../api/client";
import { carriesReports, eventStreamLive, onTelling } from "../api/events";
import {
  castPlayer,
  commandPlayer,
  listening,
  onPlayerCommand,
  type PlayerCommand,
  playerName,
  players,
  readCastHistory,
  readPlayerTitles,
  type Received,
  type RemotePlayer,
  remotePlayer,
  remotePosition,
  reportPlayer,
  type SeenCastDevice,
  TELL_EVERY,
} from "../api/players";
import { canLook, keepLooking, localNetworkDenied, looking, watchForDevices } from "../api/nearby";
import { resumeQueue } from "../api/userState";
import { djMixing } from "../preferences";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import { Icon, type SymbolName } from "../components/Icon";
import { notify } from "../components/Toast";
import { type Playable, time } from "../library";
import {
  advance,
  canAdvance,
  length,
  parked,
  paused,
  playing,
  playVideo,
  position,
  queue,
  queueSection,
  repeat,
  resumeServerQueue,
  seek,
  serverQueue,
  start,
  stop,
  togglePause,
  trackId,
  volume,
} from "../store";
import { trackLabel, trackNote } from "../api/play";
import { useTracks } from "../api/tracks";
import { showServerMessage } from "./ServerMessage";
import { compact, ink, rounding, row, thumbRing, type } from "../theme";

const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
/** The server's ID of what plays here. Radio and podcasts have none. */
function playingId() {
  const item = playing();
  if (!item || item.live || item.podcast) return;
  const id = trackId(item).split("/").at(-1)!;
  return uuid.test(id) ? id : undefined;
}

/** The film or episode that plays here, by the server's ID. */
const filmSource = () => playing()?.serverVideo?.source();

/** Goes on here with the film that a device plays. */
async function filmHere(remote: RemotePlayer) {
  try {
    await commandPlayer(remote.id, { command: "stop" });
    // The server saves the place first, and then the device has no title any more.
    for (
      let left = 25;
      left && untracked(players).some((p) => p.id === remote.id && p.item);
      left--
    ) {
      await new Promise((done) => setTimeout(done, 200));
    }
    const [film] = await catalog.resolveQueueEntries([remote.item!]);
    if (film?.video) playVideo(film.video, film);
  } catch (e) {
    notify(describe(e));
  }
}

async function playHere(from?: number) {
  await queueSection.load();
  if (!untracked(serverQueue)) return notify(t("The queue is empty."));
  const cast = untracked(castPlayer);
  await resumeServerQueue(from);
  // A television would stand there with a paused song.
  if (cast) send(cast, { command: "stop" });
}

function follow(command: Received) {
  switch (command.command) {
    case "play":
      if (!playing()) void resumeQueue();
      else if (paused()) togglePause();
      break;
    case "message":
      showServerMessage(command.text, command.from);
      break;
    case "pause":
      if (playing() && !paused()) togglePause();
      break;
    case "next":
      if (canAdvance(1)) advance(1);
      break;
    case "previous":
      if (canAdvance(-1)) advance(-1);
      break;
    case "stop":
      if (playing()) stop();
      break;
    case "seek":
      if (playing()) seek(command.position_ms / 1000);
      break;
    case "volume":
      volume.set(command.level);
      break;
    case "select": {
      const at = queue().findIndex((item) => trackId(item) === command.item);
      if (at >= 0) start(queue(), at, true);
      break;
    }
    case "start":
      void playHere(command.position_ms == null ? undefined : command.position_ms / 1000);
  }
}

/** Reports this player and follows commands while the event stream is open. */
export function RemoteControl() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent = { seconds: 0, at: 0 };
  const live = () => untracked(eventStreamLive);
  function report() {
    clearTimeout(timer);
    timer = undefined;
    if (!live()) return;
    untracked(() => {
      sent = { seconds: position(), at: Date.now() };
      // A queue that only waits here is not something to control.
      const item = parked() ? undefined : playingId();
      const seconds = length();
      // The server drops a player that stops reporting, so a lost report needs no retry.
      void reportPlayer({
        item,
        position_ms: item ? Math.round(position() * 1000) : 0,
        duration_ms: item && seconds > 0 ? Math.round(seconds * 1000) : undefined,
        paused: paused(),
        volume: volume(),
      }).catch(() => undefined);
    });
  }
  const soon = () => {
    timer ??= setTimeout(report, 250);
  };
  effect(() => {
    if (eventStreamLive()) return untracked(keepLooking);
  });
  effect(() => {
    const active = !!playing() && !paused();
    // Outside the effect: a signal written inside one runs the graph again.
    queueMicrotask(() => listening.set(active));
  });
  effect(() => {
    playingId();
    parked();
    paused();
    volume();
    length();
    if (eventStreamLive()) soon();
  });
  // The other devices advance the position themselves. Only a seek needs a report.
  effect(() => {
    const seconds = position();
    const expected = sent.seconds + (untracked(paused) ? 0 : (Date.now() - sent.at) / 1000);
    if (Math.abs(seconds - expected) > 2.5) soon();
  });
  // The server mixes for a Chromecast, so it learns when the switch changes.
  let mixes = untracked(djMixing);
  effect(() => {
    const on = djMixing();
    if (on === mixes) return;
    mixes = on;
    const remote = untracked(remotePlayer);
    if (remote?.kind === "cast") send(remote, { command: "mixing", dj_mixing: on });
  });
  // The other device has taken over once it plays: this one lets go of the
  // song, and its bar then controls the other.
  effect(() => {
    const hand = handedTo();
    if (!hand) return;
    const target = players().find((p) => p.id === hand.id);
    if (!target) return;
    // What the list said before the press is no answer to it.
    if (target.state === "connecting" || target.state !== hand.state) hand.answered = true;
    if (target.state === "connecting") return;
    const plays = !!target.item && (target.kind === "cast" || !target.paused);
    if (target.kind === "cast" && !hand.answered && hand.had) return;
    if (plays) queueMicrotask(() => tookOver(hand));
    else if (target.kind === "cast" && hand.answered) queueMicrotask(() => didNotStart(hand));
  });
  // A device can take over without a press here: from another app, or later than this one
  // waited. The server then pauses this one, which lets go too.
  const elsewhere = computed(() => {
    const cast = castPlayer();
    if (!cast || cast.paused || cast.state !== "ready" || handedTo()) return false;
    if (!playing() || !paused() || parked() || !playingId()) return false;
    const film = filmSource();
    return !film || film.item.id === cast.item;
  });
  effect(() => {
    if (elsewhere()) queueMicrotask(() => untracked(elsewhere) && stop());
  });
  // What is open here is told all the time, also while it is paused: the server takes a silent
  // player for gone. One with nothing open says so less often, and not at all where the open
  // connection says it.
  const holds = () => untracked(() => !!playing() && !parked());
  const sounds = () => untracked(() => !!playing() && !parked() && !paused());
  const beat = setInterval(() => {
    const quiet = Date.now() - sent.at;
    if (holds() ? quiet >= TELL_EVERY - 1000 : !untracked(carriesReports) && quiet >= 29_000) {
      report();
    }
  }, TELL_EVERY);
  // The place in the song goes out as often. This report travels with it.
  cleanup(onTelling(() => {
    if (sounds() && Date.now() - sent.at > 5000) report();
  }));
  cleanup(onPlayerCommand((command) => untracked(() => follow(command))));
  cleanup(() => {
    clearTimeout(timer);
    clearInterval(beat);
    listening.set(false);
  });
  return null;
}

const send = (player: RemotePlayer, command: PlayerCommand) =>
  void commandPlayer(player.id, command).catch((e) =>
    notify(
      t("Could not control {player}. {describe}", {
        player: playerName(player),
        describe: describe(e),
      }),
    )
  );

/** The device that is about to take over from this one. */
interface Hand {
  id: string;
  name: string;
  /** What the list said about it at the press. */
  state: RemotePlayer["state"];
  had: boolean;
  /** Whether the server has said something about it since. */
  answered: boolean;
  /** The Chromecast that played before. */
  before?: RemotePlayer;
  again: () => void;
  fallback?: string;
  quiet: () => void;
}
const handedTo = signal<Hand | null>(null);

function tookOver(hand: Hand) {
  if (untracked(handedTo) !== hand) return;
  handedTo.set(null);
  hand.quiet();
  if (untracked(playing)) stop();
  if (hand.before) send(hand.before, { command: "stop" });
}

function didNotStart(hand: Hand) {
  if (untracked(handedTo) !== hand) return;
  handedTo.set(null);
  hand.quiet();
  if (hand.fallback && untracked(players).some((player) => player.id === hand.fallback)) {
    return moveTo(hand.fallback, false);
  }
  notify(t("{target} did not start to play.", { target: hand.name }), {
    tone: "poor",
    action: { label: t("Try again"), run: hand.again },
  });
}

/** The device should play soon. Its name is said when it does not. */
function alternate(player: RemotePlayer, all = players()) {
  return player.cast_alternate
    ? all.find((other) => other.id === player.cast_alternate && other.cast_alternate === player.id)
    : undefined;
}

function waitFor(target: RemotePlayer, fallback?: string) {
  const { id } = target;
  const name = playerName(target);
  const cast = untracked(castPlayer);
  untracked(handedTo)?.quiet();
  const hand: Hand = {
    id,
    name,
    state: target.state,
    had: !!target.item,
    answered: false,
    before: cast && cast.id !== id ? cast : undefined,
    again: () => moveTo(id),
    fallback,
    quiet: target.kind === "cast"
      ? notify(t("Connecting to {player}…", { player: name }), { stays: true })
      : () => {},
  };
  handedTo.set(hand);
  const look = () => {
    if (untracked(handedTo) !== hand) return;
    const now = untracked(players).find((p) => p.id === id);
    // A television that sleeps wakes up first. The server says when it gives up.
    if (now?.state === "connecting") setTimeout(look, 5_000);
    else if (now?.item && (now.kind === "cast" || !now.paused)) tookOver(hand);
    else didNotStart(hand);
  };
  setTimeout(look, 12_000);
}

/** Moves the queue's current song, at its position, to another device. */
function moveTo(id: string, mayFallback = true) {
  const target = players().find((player) => player.id === id);
  // A start that is under way is not asked for again.
  if (!target || untracked(handedTo)?.id === id || target.state === "connecting") return;
  const remote = remotePlayer();
  const film = filmSource();
  const other = mayFallback && target.cast_protocol === "chromecast"
    ? alternate(target)
    : undefined;
  const fallback = other && other.state !== "unreachable" && (!film || other.video)
    ? other.id
    : undefined;
  if (film && !target.this) {
    if (!target.video) {
      return notify(t("{player} plays sound only.", { player: playerName(target) }));
    }
    waitFor(target, fallback);
    return send(target, {
      command: "open",
      item: film.item.id,
      position_ms: Math.round(position() * 1000),
      // The version, sound and subtitles that play here go along.
      file_id: film.file_id,
      audio_track: film.playback.plan.audio ?? undefined,
      subtitle_track: film.playback.plan.subtitle ?? -1,
    });
  }
  if (target.this && remote?.video && !playing() && !serverQueue()?.items.includes(remote.item!)) {
    return void filmHere(remote);
  }
  const local = playing();
  const item = local ? playingId() : remote?.item;
  const inQueue = !!item && !!serverQueue()?.items.includes(item);
  if ((local || remote) && !inQueue) {
    return notify(t("Only the music queue can move between devices."));
  }
  const seconds = local ? position() : remote ? remotePosition(remote) : undefined;
  if (target.this) return void playHere(seconds);
  waitFor(target, fallback);
  send(target, {
    command: "start",
    position_ms: seconds === undefined ? undefined : Math.round(seconds * 1000),
    repeat: target.kind === "cast" ? repeat() : undefined,
    dj_mixing: target.kind === "cast" ? djMixing() : undefined,
  });
}

const devicesOpen = signal(false);

/** Chooses the device that plays the queue. */
export function Devices() {
  return (
    <>
      <BarPopover
        id="devices"
        label={t("Play on another device")}
        icon="devices"
        on={!!handedTo() || (!playing() && !!remotePlayer())}
        open={devicesOpen}
        width={300}
      >
        <PanelHead title={filmSource() ? t("Play the film on") : t("Play the queue on")} />
        <DeviceList close={() => devicesOpen.set(false)} film={!!filmSource()} headed />
      </BarPopover>
    </>
  );
}

/** The account's devices. A press moves the queue to one of them. */
export function DeviceList(p: {
  close: () => void;
  /** Its name stands above it already. */
  headed?: boolean;
  /** Shows only what has a picture. */
  film?: boolean;
}) {
  const tone = toneScope();
  const history = signal<SeenCastDevice[]>();
  const titles = signal<Record<string, string>>({});
  const asked = new Set<string>();
  const request = new AbortController();
  const version = untracked(sessionVersion);
  const hereNow = () => !request.signal.aborted && version === untracked(sessionVersion);
  cleanup(() => request.abort());
  cleanup(untracked(() =>
    watchForDevices(() => {
      void readCastHistory(request.signal).catch(() => undefined).then((result) => {
        if (hereNow()) history.set(result?.cast_history ?? []);
      });
    })
  ));
  effect(() => {
    const ids = [
      ...new Set(
        players().flatMap((player) =>
          player.kind === "cast" && player.item && !asked.has(player.item) ? [player.item] : []
        ),
      ),
    ];
    if (!ids.length) return;
    for (const id of ids) asked.add(id);
    void readPlayerTitles(ids, request.signal).then((fresh) => {
      if (hereNow()) titles.update((old) => ({ ...old, ...fresh }));
    }).catch(() => undefined);
  });
  onEscape(p.close);
  const here = () => !!playing();
  const film = () => !!p.film || !!filmSource();
  const rows = () => {
    const known = players().filter((player) => !player.this && (!film() || player.video));
    return [
      {
        key: "",
        id: "",
        icon: "devices" as SymbolName,
        name: t("This device"),
        state: here() ? (paused() ? t("Paused") : t("Playing")) : t("Ready"),
      },
      ...known.flatMap((primary) => {
        const secondary = alternate(primary, known);
        if (secondary && primary.cast_protocol === "airplay") return [];
        const player = secondary &&
            (secondary.item || handedTo()?.id === secondary.id ||
              primary.state === "unreachable" && secondary.state !== "unreachable")
          ? secondary
          : primary;
        const protocol = primary.kind !== "cast"
          ? ""
          : secondary
          ? t("Chromecast and AirPlay")
          : primary.cast_protocol === "airplay"
          ? "AirPlay"
          : primary.cast_protocol === "chromecast"
          ? "Chromecast"
          : "";
        const title = player.item && titles()[player.item];
        const state = player.state === "unreachable" && handedTo()?.id !== player.id
          ? t("Not reachable")
          : handedTo()?.id === player.id || player.state === "connecting"
          ? t("Starting…")
          : !player.item
          ? t("Ready")
          : player.paused
          ? t("Paused")
          : title
          ? t("Playing {title}", { title })
          : t("Playing");
        const group = primary.model === "Google Cast Group" ? t("Speaker group") : "";
        return [{
          key: primary.id,
          id: player.id,
          icon: (player.kind !== "cast" ? "devices" : player.video ? "tv" : "volume") as SymbolName,
          name: playerName(primary),
          state: [protocol, group, state].filter(Boolean).join(" · "),
        }];
      }),
    ];
  };
  const chosen = (id: string) => (here() ? !id : id === remotePlayer()?.id);
  return (
    <View testID="device-list" style={{ padding: 8, gap: 2 }}>
      {p.headed
        ? null
        : (
          <Text role="header" style={[type.label, { paddingHorizontal: 10, paddingVertical: 8 }]}>
            {film() ? t("Play the film on") : t("Play the queue on")}
          </Text>
        )}
      {castPlayer() ? <CastTools close={p.close} /> : null}
      <Each of={rows()} key={(device) => device.key}>
        {(device) => (
          <Tap
            id={"device-" + (device().id || "this")}
            label={t("Play on {name}", { name: device().name })}
            selected={chosen(device().id)}
            press={() => {
              p.close();
              if (chosen(device().id)) return;
              if (device().id) moveTo(device().id);
              else moveTo(players().find((player) => player.this)?.id ?? "");
            }}
            hover={{ backgroundColor: ink.hover }}
            style={[row, {
              gap: 12,
              minHeight: 48,
              paddingHorizontal: 10,
              ...rounding.button,
              backgroundColor: chosen(device().id) ? tone().selected : ink.clear,
            }]}
          >
            <Icon
              name={device().icon}
              size={18}
              color={chosen(device().id) ? tone().accent : ink.secondary}
            />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text
                style={[type.label, {
                  numberOfLines: 1,
                  color: chosen(device().id) ? tone().accent : ink.text,
                }]}
              >
                {device().name}
              </Text>
              <Text style={[type.meta, { fontSize: 11.5 }]}>
                {device().state}
              </Text>
            </View>
            {chosen(device().id) ? <Icon name="check" size={16} color={tone().accent} /> : null}
          </Tap>
        )}
      </Each>
      {looking()
        ? (
          <Text style={[type.meta, { paddingHorizontal: 10, paddingVertical: 8 }]}>
            {t("Looking for devices…")}
          </Text>
        )
        : rows().length < 2 && history() !== undefined
        ? <MissingDevices seen={history()!} />
        : null}
    </View>
  );
}

function MissingDevices(p: { seen: SeenCastDevice[] }) {
  const text = () =>
    localNetworkDenied()
      ? t(
        "macOS blocked Heya’s local network access. Allow Heya in System Settings → Privacy & Security → Local Network.",
      )
      : p.seen.length
      ? t("Last seen on another network. Is this device on the same Wi-Fi?")
      : canLook()
      ? t("No devices on this network.")
      : t("Open Heya on another device with this account, and it appears here.");
  return (
    <View testID="device-search-result" style={{ padding: 10, gap: 8 }}>
      <Text style={type.meta}>{text()}</Text>
      <Each of={p.seen} key={(_, i) => i}>
        {(device, i) => {
          const time = () => {
            const at = new Date(device().seen_at);
            return dayAndTime(at, clockTime(at));
          };
          return (
            <View testID={`device-last-seen-${i()}`} style={{ gap: 2 }}>
              <Text style={[type.label, { color: ink.muted }]}>{device().name}</Text>
              <Text style={type.meta}>{t("Last seen {when}", { when: time() })}</Text>
            </View>
          );
        }}
      </Each>
    </View>
  );
}

/** How loud the Chromecast is, and the ways to end it. */
function CastTools(p: { close: () => void }) {
  const player = () => castPlayer()!;
  return (
    <View testID="cast-tools" style={{ paddingHorizontal: 10, paddingBottom: 8, gap: 8 }}>
      <Text style={[type.meta, { numberOfLines: 1, color: ink.accent }]}>
        {castPlayer() ? playsOn(player()) : ""}
      </Text>
      <View style={[row, { gap: 10 }]}>
        <Icon name="volume" size={18} color={ink.secondary} />
        <RemoteVolume player={player} style={{ flex: 1, height: 32 }} />
      </View>
      <View style={[row, { gap: 8 }]}>
        <Button
          small
          id="cast-here"
          label={t("Play here")}
          press={() => {
            p.close();
            moveTo(untracked(players).find((one) => one.this)?.id ?? "");
          }}
        />
        <Button
          small
          id="cast-stop"
          label={t("Stop")}
          press={() => {
            p.close();
            send(untracked(player), { command: "stop" });
          }}
        />
      </View>
    </View>
  );
}

/** What a device does, with its name. */
export const playsOn = (player: RemotePlayer) =>
  player.state === "connecting"
    ? t("Connecting to {player}…", { player: playerName(player) })
    : player.paused
    ? t("Paused on {player}", { player: playerName(player) })
    : t("Playing on {player}", { player: playerName(player) });

/** The Chromecast that plays or is about to, for the button in the top bar. */
export const castShown = computed(() => {
  const cast = castPlayer();
  if (cast) return { name: playerName(cast), label: playsOn(cast) };
  const hand = handedTo();
  return hand && { name: hand.name, label: t("Connecting to {player}…", { player: hand.name }) };
});

const slider = (style: object) => ({
  trackStyle: { height: 32, justifyContent: "center" as const },
  indicatorStyle: { height: 4, borderRadius: 2, backgroundColor: ink.track },
  thumbStyle: {
    boxShadow: ink.thumbShadow,
    width: 10,
    height: 10,
    backgroundColor: ink.text,
    borderRadius: 5,
  },
  ...style,
});

function RemoteVolume(p: { player: () => RemotePlayer; style: ViewStyle }) {
  return (
    <Slider
      accessibilityLabel={t("Volume on the other device")}
      style={p.style}
      min={0}
      max={1}
      step={0.05}
      value={p.player()?.volume ?? 0}
      onChange={(e) => {
        if (typeof e.value !== "number") return;
        const { id } = p.player();
        const level = e.value;
        players.update((all) =>
          all.map((one) => (one.id === id ? { ...one, volume: level } : one))
        );
        send(p.player(), { command: "volume", level });
      }}
      {...slider({ rangeStyle: { backgroundColor: ink.secondary, borderRadius: 2 } })}
      thumbClass={thumbRing()}
    />
  );
}

const tracksOpen = signal(false);

/** The sound and the subtitles of the film on a device. The device goes on with the new ones. */
function RemoteTracks(p: { player: () => RemotePlayer }) {
  const film = computed(() => p.player()?.item ?? "");
  return (
    <BarPopover
      id="remote-tracks"
      label={t("Audio and subtitles")}
      icon="captions"
      on={p.player()?.subtitle_track != null}
      open={tracksOpen}
      width={320}
    >
      <Each of={tracksOpen() && film() ? [film()] : []} key={(id) => id}>
        {(id) => <TrackRows item={untracked(id)} player={p.player} />}
      </Each>
    </BarPopover>
  );
}

function TrackRows(p: { item: string; player: () => RemotePlayer }) {
  const tone = toneScope();
  onEscape(() => tracksOpen.set(false));
  const tracks = useTracks(untracked(() => p.item), () => p.player()?.file_id);
  const rows = (kind: "audio" | "subtitles") => {
    const found = tracks();
    const list = (kind === "audio" ? found?.audio_tracks : found?.subtitle_tracks) ?? [];
    const known = list.map((entry) => ({
      id: entry.id,
      label: trackLabel(entry, kind),
      note: trackNote(entry),
    }));
    return kind === "audio" ? known : [{ id: -1, label: t("Off"), note: "" }, ...known];
  };
  const now = (kind: "audio" | "subtitles") =>
    kind === "audio" ? p.player()?.audio_track : p.player()?.subtitle_track ?? -1;
  const part = (kind: "audio" | "subtitles", title: string) => (
    <View style={{ gap: 2 }}>
      <Text role="header" style={[type.label, { paddingHorizontal: 10, paddingVertical: 8 }]}>
        {title}
      </Text>
      <Each of={rows(kind)} key={(entry) => entry.id}>
        {(entry) => {
          const on = () => now(kind) === entry().id;
          return (
            <Tap
              id={"remote-" + kind + "-" + entry().id}
              label={[entry().label, entry().note].filter(Boolean).join(", ")}
              selected={on()}
              press={() => {
                if (untracked(on)) return;
                const { id } = untracked(entry);
                send(untracked(p.player), {
                  command: "tracks",
                  ...(kind === "audio" ? { audio_track: id } : { subtitle_track: id }),
                });
              }}
              hover={{ backgroundColor: ink.hover }}
              style={[row, {
                gap: 12,
                minHeight: 40,
                paddingHorizontal: 10,
                ...rounding.button,
                backgroundColor: on() ? tone().selected : ink.clear,
              }]}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: 5 }}>
                <Text
                  style={[type.label, {
                    numberOfLines: 1,
                    color: on() ? tone().accent : ink.text,
                  }]}
                >
                  {entry().label}
                </Text>
                {entry().note
                  ? (
                    <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
                      {entry().note}
                    </Text>
                  )
                  : null}
              </View>
              {on() ? <Icon name="check" size={16} color={tone().accent} /> : null}
            </Tap>
          );
        }}
      </Each>
    </View>
  );
  return (
    <Scroll style={{ maxHeight: 420 }} contentStyle={{ padding: 8, gap: 8 }}>
      {part("audio", t("Audio"))}
      {part("subtitles", t("Subtitles"))}
    </Scroll>
  );
}

const repeats = { off: "all", all: "one", one: "off" } as const;

/** The player bar for music on another device, while nothing plays here. */
export function RemoteBar() {
  const player = () => remotePlayer()!;
  const itemId = computed(() => player()?.item ?? "");
  const item = signal<Playable | undefined>(undefined);
  effect(() => {
    const id = itemId();
    if (!id) return;
    void catalog.resolveQueueEntries([id]).then(([found]) => {
      if (id === untracked(itemId)) item.set(found);
    }).catch(() => undefined);
  });
  /** A film or an episode on a device, which can change its tracks. */
  const film = computed(() => !!player()?.file_id);
  const looped = computed(() => player()?.repeat != null && !film());
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 1000);
  cleanup(() => clearInterval(timer));
  const seconds = () => {
    now();
    return player() ? remotePosition(player()) : 0;
  };
  const total = () => (player()?.duration_ms ?? 0) / 1000;
  const on = (command: PlayerCommand) => () => send(player(), command);
  return (
    <View
      testID="remote-bar"
      style={{
        paddingHorizontal: compact() ? 10 : 20,
        paddingVertical: 8,
        gap: 4,
      }}
    >
      <FrameTint side="bottom" />
      <View style={[row, { gap: compact() ? 8 : 18 }]}>
        <View style={[row, { flex: 1, minWidth: 0, gap: 12 }]}>
          <View style={{ width: compact() ? 40 : 52, height: compact() ? 40 : 52 }}>
            <ArtView src={item()?.image} radius={7} stands />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={[type.title, { numberOfLines: 1 }]}>{item()?.title ?? t("Playing")}</Text>
            <Text style={[type.meta, { numberOfLines: 1, color: ink.accent }]}>
              {player() ? playsOn(player()) : ""}
            </Text>
          </View>
        </View>
        {compact() && film() ? null : (
          <Circle
            id="remote-previous"
            label={t("Previous")}
            icon="prev"
            size={18}
            press={on({ command: "previous" })}
          />
        )}
        <Circle
          id="remote-play-pause"
          label={player()?.paused ? t("Play") : t("Pause")}
          icon={player()?.paused ? "play" : "pause"}
          filled
          press={() => send(player(), { command: player().paused ? "play" : "pause" })}
        />
        <Circle
          id="remote-next"
          label={t("Next")}
          icon="next"
          size={18}
          press={on({ command: "next" })}
        />
        {film() ? <RemoteTracks player={player} /> : null}
        {looped() && !compact()
          ? (
            <Circle
              id="remote-repeat"
              label={player()?.repeat === "all"
                ? t("Repeat one")
                : player()?.repeat === "one"
                ? t("Stop repeating")
                : t("Repeat")}
              icon={player()?.repeat === "one" ? "repeatOne" : "repeat"}
              size={18}
              plain
              selected={!!player()?.repeat && player()!.repeat !== "off"}
              press={() =>
                send(player(), {
                  command: "repeat",
                  repeat: repeats[player().repeat ?? "off"],
                })}
            />
          )
          : null}
        {compact()
          ? null
          : (
            <View style={[row, { flex: 1, minWidth: 270, justifyContent: "flex-end", gap: 6 }]}>
              <Icon name="volume" size={18} color={ink.secondary} />
              <RemoteVolume player={player} style={{ width: 92, height: 32 }} />
              <Devices />
              <Button
                small
                id="play-here"
                label={t("Play here")}
                press={() => moveTo(players().find((p) => p.this)?.id ?? "")}
              />
            </View>
          )}
        {compact() ? <Devices /> : (
          <Circle
            id="remote-stop"
            label={t("Stop")}
            icon="close"
            size={18}
            color={ink.secondary}
            press={on({ command: "stop" })}
          />
        )}
      </View>
      {total() > 0
        ? (
          <View style={[row, { gap: 9 }]}>
            <Text style={type.time}>{time(seconds())}</Text>
            <Slider
              testID="remote-timeline"
              accessibilityLabel={t("Playback position on the other device")}
              style={{ flex: 1, height: 28 }}
              min={0}
              max={total()}
              step={1}
              value={seconds()}
              onChange={(e) => {
                if (typeof e.value !== "number") return;
                const { id } = player();
                const position_ms = Math.round(e.value * 1000);
                players.update((all) =>
                  all.map((p) => (p.id === id ? { ...p, position_ms, at: Date.now() } : p))
                );
                send(player(), { command: "seek", position_ms });
              }}
              {...slider({ rangeStyle: { backgroundColor: ink.accent, borderRadius: 2 } })}
              thumbClass={thumbRing()}
            />
            <Text style={type.time}>{time(total())}</Text>
          </View>
        )
        : null}
    </View>
  );
}
