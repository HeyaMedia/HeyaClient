// The bar of a movie that a list opened: its file comes without subtitle tracks until the
// server names the tracks.
import { mount, signal, View } from "nsh";
import type { ItemTracks } from "../../api/tracks";
import { mediaCells, PlayBar } from "../../components/PlayBar";

const tracks = signal<ItemTracks | undefined>(undefined);
const file = {
  id: "f1",
  gigabytes: 2,
  container: "MKV",
  resolution: "1080p",
  video: "HEVC",
  audio: [{ codec: "FLAC", language: "Japanese" }],
  subtitles: [],
};
mount(() => (
  <View style={{ flex: 1, paddingTop: 200 }}>
    <View
      testID="arrive"
      style={{ width: 80, height: 40 }}
      onPress={() =>
        tracks.set({
          file_id: "f1",
          audio_tracks: [],
          subtitle_tracks: [],
          remembered: {} as ItemTracks["remembered"],
          versions: [],
        })}
    />
    <PlayBar
      cells={mediaCells({
        target: { id: "m1", kind: "movie", title: "Alien" },
        item: "m1",
        file,
        tracks: tracks(),
      })}
    />
  </View>
));
