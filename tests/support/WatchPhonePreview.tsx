// The real phone sheet atop a stand-in frame. Its presentation is selected here
// because AppKit's headless host has desktop idiom at every size.
import "./fakeSocket";
import { mount, signal, Text, View, windowSize } from "nsh";
import { restore } from "../../api/client";
import { keepEvents } from "../../api/events";
import { ArtView, Tap } from "../../components/Controls";
import { WatchAssistant } from "../../player/WatchAssistant";
import { AssistantMark } from "../../shell/AssistantMark";
import { center, fill, ink, row, type } from "../../theme";

mount(() => {
  const art = signal<string | undefined>();
  const open = signal(false);
  keepEvents();
  void restore();
  void fetch("http://socket.test/frame").then((response) => response.text()).then(art.set);
  return (
    <View style={{ flex: 1, backgroundColor: ink.page }}>
      <View style={fill}>
        <ArtView src={art()} transparent fit="contain" />
      </View>
      <View style={[row, { justifyContent: "space-between", margin: 14 }]}>
        <Text style={type.title}>Harbor Signal</Text>
        <Tap
          id="video-ask-heya"
          label="Ask Heya"
          press={() => open.set(true)}
          style={[center, { width: 44, height: 44 }]}
        >
          <AssistantMark id="preview-ask-flow" moves={false} />
        </Tap>
      </View>
      {open()
        ? (
          <WatchAssistant
            playback="harbor-session"
            position={() => 5}
            sheet
            height={windowSize().height}
            above={90}
            close={() => open.set(false)}
            pause={() => {}}
            later={() => {}}
            saved={() => false}
          />
        )
        : null}
    </View>
  );
});
