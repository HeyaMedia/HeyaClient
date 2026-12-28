// The device picker beside a playing queue, with one other device.
import { mount, Text, View } from "nsh";
import { players } from "../../api/players";
import { finder } from "../../api/nearby";
import { albumQueue } from "../../library";
import { Devices, RemoteBar, RemoteControl } from "../../player/Remote";
import { PartyButton } from "../../party/Menu";
import { Toasts } from "../../components/Toast";
import { restore } from "../../api/client";
import {
  playing,
  position,
  queue,
  serverQueue,
  start,
  stop,
  togglePause,
  trackId,
} from "../../store";
import { djMixing } from "../../preferences";
import { ink } from "../../theme";
import type { ServerPlayback } from "../../api/library";
import { album, artist } from "./album";

const id = (n: number) => "00000000-0000-4000-8000-00000000000" + n;
const others = (more: object, den: object = {}) => [
  {
    id: id(1),
    this: true,
    kind: "app" as const,
    name: "Heya Desktop",
    volume: 0.8,
    at: Date.now(),
  },
  {
    id: id(2),
    this: false,
    kind: "app" as const,
    name: "Living room",
    volume: 0.6,
    at: Date.now(),
    ...more,
  },
  { id: id(8), this: false, name: "Den", volume: 0.5, at: Date.now(), ...tv, ...den },
  { id: id(9), this: false, name: "Kitchen", volume: 0.5, at: Date.now(), ...speaker },
  {
    ...tv,
    id: id(0),
    this: false,
    name: "Hallway AirPlay",
    volume: 0.5,
    at: Date.now(),
    cast_protocol: "airplay" as const,
  },
];
const tv = {
  kind: "cast" as const,
  video: true,
  state: "ready" as const,
  cast_protocol: "chromecast" as const,
};
const speaker = { kind: "cast" as const, video: false, state: "unreachable" as const };

mount(() => {
  const songs = albumQueue(artist, album).map((song, i) => ({ ...song, id: id(i + 3) }));
  start(songs, 0, true);
  const items = queue().map(trackId);
  serverQueue.set({ items, index: 0, count: items.length });
  players.set(others({}));
  void restore();
  const film = () => {
    const source = {
      item: { id: id(7) },
      file_id: id(6),
      playback: { plan: { audio: 1, subtitle: null } },
    };
    const serverVideo = { source: () => source } as unknown as ServerPlayback;
    queue.set([{ ...songs[0], id: "play-1", serverAudio: undefined, serverVideo }]);
    position.set(63);
  };
  return (
    <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: ink.page }}>
      <RemoteControl />
      <View
        testID="other-plays"
        focusable
        onPress={() => players.set(others({ item: items[0], duration_ms: 200_000 }))}
      >
        <Text>The other device plays</Text>
      </View>
      <View
        testID="tv-connects"
        focusable
        onPress={() => players.set(others({}, { item: items[0], state: "connecting" }))}
      >
        <Text>The television connects</Text>
      </View>
      <View
        testID="tv-plays"
        focusable
        onPress={() => players.set(others({}, { item: items[0], duration_ms: 200_000 }))}
      >
        <Text>The television plays</Text>
      </View>
      <View
        testID="tv-fails"
        focusable
        onPress={() => players.set(others({}, { state: "unreachable" }))}
      >
        <Text>The television does not answer</Text>
      </View>
      <View testID="pause-here" focusable onPress={() => togglePause()}>
        <Text>Pause here</Text>
      </View>
      <PartyButton />
      <View
        testID="empty-nearby"
        focusable
        onPress={() => {
          finder.available = () => true;
          finder.scan = undefined;
          finder.players = () => Promise.resolve([]);
          players.set(players().filter((player) => player.this));
        }}
      >
        <Text>Empty discovery</Text>
      </View>
      <View
        testID="denied-nearby"
        focusable
        onPress={() => {
          finder.available = () => true;
          finder.scan = undefined;
          finder.players = () => Promise.reject(new Error("local_network_denied"));
          players.set(players().filter((player) => player.this));
        }}
      >
        <Text>Denied discovery</Text>
      </View>
      <View
        testID="pair-cast-modes"
        focusable
        onPress={() => {
          players.set(
            others({}, { cast_alternate: id(0) }).map((player) =>
              player.id === id(0) ? { ...player, cast_alternate: id(8) } : player
            ),
          );
        }}
      >
        <Text>Pair casting protocols</Text>
      </View>
      <View
        testID="tv-shows-film"
        focusable
        onPress={() => {
          stop();
          const film = { item: id(7), file_id: id(6), audio_track: 1, subtitle_track: null };
          players.set(others({}, { ...film, duration_ms: 200_000 }));
        }}
      >
        <Text>The television shows a film</Text>
      </View>
      <View
        testID="tv-repeats"
        focusable
        onPress={() => {
          stop();
          players.set(others({}, { item: items[0], duration_ms: 200_000, repeat: "off" }));
        }}
      >
        <Text>The television can repeat</Text>
      </View>
      <View testID="mixes" focusable onPress={() => djMixing.update((on) => !on)}>
        <Text>DJ mixing</Text>
      </View>
      <View testID="film" focusable onPress={film}>
        <Text>A film</Text>
      </View>
      <Text>{playing() ? "Plays here" : "Silent here"}</Text>
      <View style={{ alignItems: "center" }}>{playing() ? <Devices /> : <RemoteBar />}</View>
      <Toasts />
    </View>
  );
});
