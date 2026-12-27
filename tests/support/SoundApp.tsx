// The sound controls alone, on a made-up pair of headphones.
import { mount, Scroll, View, windowSize } from "nsh";
import { Compare, SoundControls } from "../../components/Sound";
import { HeadphonePicker } from "../../components/OutputEqualizer";
import { audioOutput, outputProfiles, outputProfilesReady } from "../../player/sound";
import { ink } from "../../theme";

audioOutput.set({ id: "test", name: "USB DAC", stable: true, transport: "USB" });
outputProfiles.set({
  test: {
    correction: {
      name: "Sample HD 1",
      target: "Harman over-ear",
      measurement: "Sample",
      enabled: true,
      profile: {
        preampDb: -6,
        filters: [
          { kind: "LSC", frequency: 105, gainDb: 5.5, q: 0.7 },
          { kind: "PK", frequency: 3200, gainDb: -4, q: 1.6 },
          { kind: "HSC", frequency: 10000, gainDb: 3, q: 0.7 },
        ],
      },
    },
  },
});
outputProfilesReady.set(true);

mount(() => (
  <View style={{ flex: 1, backgroundColor: ink.surface }}>
    <Scroll style={{ height: windowSize().height }}>
      <View style={{ padding: 12, gap: 10, alignItems: "stretch" }}>
        <Compare />
        <SoundControls prefix="" />
      </View>
    </Scroll>
    <HeadphonePicker />
  </View>
));
