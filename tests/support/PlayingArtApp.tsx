// A queue without an audio engine. Display the colors actually read in each scope.
import { mount, signal, Text, View } from "nsh";
import { restore } from "../../api/client";
import { AiTone, toneScope } from "../../components/ArtTone";
import { Tap } from "../../components/Controls";
import { PlayingArtwork, PlayingTone } from "../../player/PlayingTone";
import { beginMix, coverLayers } from "../../player/playingArt";
import { paused, queue, queueIndex } from "../../store";

function Tint(p: { name: string }) {
  const tone = toneScope();
  return <Text>{p.name + " " + tone().accent}</Text>;
}

function App() {
  const ready = signal(false);
  void restore().then(() => {
    queue.set([1, 2, 3, 4, 5].map((n) => ({
      id: String(n),
      title: "Track " + n,
      subtitle: "",
      duration: 20,
      image: "/v1/items/00000000-0000-4000-8000-00000000000" + n + "/artwork/cover?w=640",
    })));
    ready.set(true);
  });
  return (
    <View>
      <PlayingArtwork />
      <PlayingTone>
        <Tint name="Bar" />
      </PlayingTone>
      <PlayingTone>
        <Tint name="Queue" />
        <AiTone>
          <Tint name="DJ" />
        </AiTone>
      </PlayingTone>
      <Text>{"Pictures " + coverLayers().length}</Text>
      {ready()
        ? (
          <>
            <Tap id="next" label="Next" press={() => queueIndex.update((i) => i + 1)}>
              <Text>Next</Text>
            </Tap>
            <Tap
              id="mix"
              label="Mix"
              press={() => {
                beginMix(queue()[1], "track", { way: "dj", next: "track", overlapMs: 6200 });
                queueIndex.set(1);
              }}
            >
              <Text>Mix</Text>
            </Tap>
            <Tap id="pause" label="Pause" press={() => paused.set(true)}>
              <Text>Pause</Text>
            </Tap>
          </>
        )
        : null}
    </View>
  );
}
mount(App);
