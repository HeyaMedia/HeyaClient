// A film that is checked while a test writes the web socket. Without a video element, because one
// that gets no data asks for a new playback by itself.
import "./fakeSocket";
import { mount, signal, Text, View } from "nsh";
import { restore } from "../../api/client";
import { keepEvents } from "../../api/events";
import { webPlaybackProfile } from "../../api/files";
import { openPlay } from "../../api/library";

function VideoSocket() {
  const state = signal("Opening");
  keepEvents();
  void restore().then(() => openPlay({ item: "film", intent: "resume" }, webPlaybackProfile()))
    .then((remote) => {
      remote.monitor(() => state.set("Closed"));
      state.set("Playing");
    });
  return (
    <View>
      <Text>{state()}</Text>
    </View>
  );
}
mount(VideoSocket);
