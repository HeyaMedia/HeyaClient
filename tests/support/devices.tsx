// The device picker beside a playing queue, with one other device.
import { mount, Text, View } from "nsh";
import { players } from "../../api/players";
import { albumQueue } from "../../library";
import { Devices, RemoteBar, RemoteControl } from "../../player/Remote";
import { restore } from "../../api/client";
import { playing, position, queue, serverQueue, start, trackId } from "../../store";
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
];
const tv = { kind: "cast" as const, video: true, state: "ready" as const };
const speaker = { kind: "cast" as const, video: false, state: "unreachable" as const };

mount(() => {
  const songs = albumQueue(artist, album).map((song, i) => ({ ...song, id: id(i + 3) }));
  start(songs, 0, true);
  const items = queue().map(trackId);
  serverQueue.set({ items, index: 0, count: items.length });
  players.set(others({}));
  void restore();
  const film = () => {
    const serverVideo = { source: () => ({ item: { id: id(7) } }) } as unknown as ServerPlayback;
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
      <View testID="film" focusable onPress={film}>
        <Text>A film</Text>
      </View>
      <Text>{playing() ? "Plays here" : "Silent here"}</Text>
      <View style={{ alignItems: "center" }}>{playing() ? <Devices /> : <RemoteBar />}</View>
    </View>
  );
});
