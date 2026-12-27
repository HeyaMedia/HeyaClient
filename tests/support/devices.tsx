// The device picker beside a playing queue, with one other device.
import { mount, Text, View } from "nsh";
import { players } from "../../api/players";
import { albumQueue } from "../../library";
import { Devices, RemoteBar, RemoteControl } from "../../player/Remote";
import { playing, queue, serverQueue, start, trackId } from "../../store";
import { ink } from "../../theme";
import { album, artist } from "./album";

const id = (n: number) => "00000000-0000-4000-8000-00000000000" + n;
const others = (more: object) => [
  { id: id(1), this: true, name: "Heya Desktop", volume: 0.8, at: Date.now() },
  { id: id(2), this: false, name: "Living room", volume: 0.6, at: Date.now(), ...more },
];

mount(() => {
  const songs = albumQueue(artist, album).map((song, i) => ({ ...song, id: id(i + 3) }));
  start(songs, 0, true);
  const items = queue().map(trackId);
  serverQueue.set({ items, index: 0, count: items.length });
  players.set(others({}));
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
      <Text>{playing() ? "Plays here" : "Silent here"}</Text>
      <View style={{ alignItems: "center" }}>{playing() ? <Devices /> : <RemoteBar />}</View>
    </View>
  );
});
