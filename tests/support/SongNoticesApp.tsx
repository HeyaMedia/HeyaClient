// Song notifications with switches for what plays and which app is in front.
import { mount, signal, Text, View } from "nsh";
import { albumQueue } from "../../library";
import { SongNotices } from "../../player/SongNotices";
import { start } from "../../store";
import { songNotices } from "../../preferences";
import { album, artist } from "./album";

const away = signal(false);
const Press = (p: { id: string; run: () => void }) => (
  <View testID={p.id} focusable onPress={p.run}>
    <Text>{p.id}</Text>
  </View>
);

mount(() => {
  const songs = albumQueue(artist, album);
  songNotices.set(true);
  return (
    <View>
      <SongNotices away={away} />
      <Press id="away" run={() => away.set(true)} />
      <Press id="one" run={() => start(songs, 0, true)} />
      <Press id="two" run={() => start(songs, 1, true)} />
      <Press id="three" run={() => start(songs, 2, true)} />
    </View>
  );
});
