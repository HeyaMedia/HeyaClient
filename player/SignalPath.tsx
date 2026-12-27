import { computed, Text, View } from "nsh";
import { capitals, t } from "../i18n";
import type { Playable } from "../library";
import { activeAudio } from "../api/music";
import { audioRate, volume } from "../store";
import { toneScope } from "../components/ArtTone";
import { inBrowser } from "./audio";
import { outputCorrection, outputName, outputTone } from "./sound";
import { bass, normalize } from "../preferences";
import { ink, row, type } from "../theme";
import { engineFormat, nativeActive } from "./engine";
import { signalSteps, signalVerdict, type Step } from "./signalSteps";

/** Each step from the file to the output. A lit dot marks a step that changes the sound. */
export function SignalPath(p: { item: Playable }) {
  const steps = computed(() => {
    const audio = activeAudio();
    const own = audio?.item.id === p.item.serverAudio?.id ? audio : undefined;
    return signalSteps({
      quality: own?.quality,
      engine: nativeActive() ? engineFormat() : undefined,
      device: outputName(),
      gainSource: own?.loudness?.gain_source,
      gainMode: own?.loudness?.mode,
      peakLimited: own?.loudness?.peak_limited,
      leveling: normalize(),
      tone: outputTone(),
      correction: outputCorrection()?.enabled ? outputCorrection()!.name : undefined,
      bass: inBrowser ? 0 : bass(),
      rate: audioRate(),
      volume: volume(),
    });
  });
  return <SignalList steps={steps()} />;
}

function SignalList(p: { steps: Step[] }) {
  const tone = toneScope();
  const steps = () => p.steps;
  return (
    <View testID="signal-path" style={{ gap: 12 }}>
      {steps().length
        ? <Text style={[type.label, { color: ink.text }]}>{signalVerdict(steps())}</Text>
        : <Text style={type.meta}>{t("The details show once the song plays.")}</Text>}
      <View>
        <Each of={steps()} key={(s) => s.name}>
          {(step, i) => (
            <View
              accessible
              accessibilityLabel={step().name + ": " + step().text +
                (step().changes ? ", " + t("changes the sound") : "")}
              style={[row, { gap: 12, alignItems: "stretch" }]}
            >
              {/* The line runs from the first dot to the last. */}
              <View style={{ width: 11, alignItems: "center" }}>
                <View
                  style={{
                    width: 1,
                    height: 9,
                    backgroundColor: i() ? ink.rule : ink.clear,
                  }}
                />
                <View
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 5,
                    borderWidth: 1,
                    borderColor: step().changes ? tone().accent : ink.muted,
                    backgroundColor: step().changes ? tone().accent : ink.clear,
                  }}
                />
                <View
                  style={{
                    width: 1,
                    flex: 1,
                    backgroundColor: i() < steps().length - 1 ? ink.rule : ink.clear,
                  }}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3, paddingTop: 5, paddingBottom: 10 }}>
                <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(step().name)}</Text>
                <Text style={[type.label, { color: ink.secondary, lineHeight: 19 }]}>
                  {step().text}
                </Text>
              </View>
            </View>
          )}
        </Each>
      </View>
      <Text style={type.meta}>{t("The system mixer and the hardware can still change it.")}</Text>
    </View>
  );
}
