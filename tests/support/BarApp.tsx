// The bar with a song that has an English name beside its own.
import { mount, Text, View } from "nsh";
import { albumQueue } from "../../library";
import type { ServerItem } from "../../api/library";
import { AudioBar } from "../../player/Player";
import { current, nav, queue } from "../../store";
import { ink } from "../../theme";
import { album, artist } from "./album";

const songs = albumQueue(artist, { ...album, title: "City of Light: The Global Collection" })
  .map((song) => ({
    ...song,
    title: "ひかりの街(Album Version)",
    serverAudio: { id: song.id, kind: "track", known_as: "City of Light" } as ServerItem,
  }));
mount(() => {
  queue.set(songs);
  return (
    <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: ink.page }}>
      <View testID="back" focusable onPress={() => nav.back()}>
        <Text>{"Page " + current().route.page}</Text>
      </View>
      <AudioBar />
    </View>
  );
});
