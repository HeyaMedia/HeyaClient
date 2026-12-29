// Use the real controls and API client with a stand-in playback session.
import "./fakeSocket";
import { keymap, mount, signal, View } from "nsh";
import { restore } from "../../api/client";
import { keepEvents } from "../../api/events";
import { webPlaybackProfile } from "../../api/files";
import { openPlay } from "../../api/library";
import { closeTopmost } from "../../components/Escape";
import { Toasts } from "../../components/Toast";
import { VideoPlayer } from "../../player/VideoPlayer";
import { playing, start } from "../../store";
import { ink } from "../../theme";

mount(() => {
  const opening = signal(true);
  keepEvents();
  keymap.bind("escape", () => {
    closeTopmost();
  });
  void restore().then(async () => {
    const remote = await openPlay({ item: "harbor", intent: "resume" }, webPlaybackProfile());
    const source = remote.source();
    start([{
      id: "fixture-watch",
      title: source.item.title,
      subtitle: "",
      duration: source.duration,
      serverVideo: remote,
    }]);
    opening.set(false);
  });
  return (
    <View style={{ flex: 1, backgroundColor: ink.page }}>
      {!opening() && playing()?.serverVideo ? <VideoPlayer /> : null}
      <Toasts />
    </View>
  );
});
