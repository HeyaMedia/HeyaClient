// Settings › AI › For me: the voice that speaks between songs.
import { cleanup, Text, untracked, View, type ViewRef } from "nsh";
import { RadioGroup } from "nsh/base";
import { shownLanguage, t } from "../../i18n";
import { type Language, languages } from "../../i18n/rules";
import { failure } from "../../api/client";
import {
  changeRadioHost,
  radioHost,
  type RadioHostChange,
  readRadioHost,
} from "../../api/radioHost";
import { Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Spinner } from "../../components/StartRing";
import { notify } from "../../components/Toast";
import { stopTrial, trialWaits, triedVoice, tryVoice } from "../../player/RadioHost";
import { center, eases, ink, radius, rounding, row, type } from "../../theme";
import { Pick } from "../admin/parts";
import { Choice, divided, Group, Label, Row, Segment, SwitchChoice } from "./controls";

const often: [number, number][] = [[3, 5], [5, 8], [8, 12], [12, 20]];
const said = ([from, to]: [number, number]) => from + "–" + to;

export function RadioHostGroup() {
  void readRadioHost().catch(() => {});
  const change = (part: Partial<RadioHostChange>) =>
    void changeRadioHost(part).catch((e) => notify(failure(e).message, { tone: "poor" }));
  const now = () => radioHost()!;
  const span = () => said([now().songs_from, now().songs_to]);
  const names = () => [
    { id: "app", label: t("Same as Heya") },
    { id: "en", label: "English" },
    ...Object.entries(languages).map(([id, { name }]) => ({ id, label: name })),
  ];
  const chosen = () => now().language ?? "app";
  // A plain view around the condition, which would build a fragment anew after each answer.
  return (
    <View>
      {radioHost()
        ? (
          <Group title={t("Radio host")}>
            <SwitchChoice
              id="radio-host"
              name={t("A host speaks between songs")}
              description={t(
                "An AI voice says a few words about the songs. The AI provider gets the names of both songs with their artists, albums and years, and the description of the artist. How often you played a song goes only if AI may know your history. An hour of music costs a few cents.",
              )}
              checked={now().on}
              change={(on) => change({ on })}
            />
            {now().on
              ? (
                <Choice
                  id="radio-host-often"
                  name={t("Songs between two breaks")}
                  description={t(
                    "Heya picks a number in between, so it is never quite the same.",
                  )}
                  options={[
                    ...often.map(said),
                    ...often.some((one) => said(one) === span()) ? [] : [span()],
                  ]}
                  value={span()}
                  choose={(v) => {
                    const one = often.find((o) => said(o) === v);
                    if (one) change({ songs_from: one[0], songs_to: one[1] });
                  }}
                />
              )
              : null}
            <Voices
              voices={now().voices}
              value={now().voice}
              choose={(voice) => change({ voice })}
              language={now().language ?? shownLanguage()}
            />
            <Row name={t("Language")}>
              <Pick
                id="radio-host-language"
                label={t("Language")}
                value={names().find((l) => l.id === chosen())?.label ??
                  chosen()}
                items={names().map((l) => ({
                  ...l,
                  checked: l.id === chosen(),
                }))}
                choose={(id) =>
                  change({
                    language: id === "app" ? null : id as Language | "en",
                  })}
              />
            </Row>
          </Group>
        )
        : null}
    </View>
  );
}

const nameOf = (voice: string) => voice[0]!.toUpperCase() + voice.slice(1);

/** The voices side by side. One press on a name takes the voice, one on its button lets it speak. */
function Voices(
  p: {
    voices: string[];
    value: string;
    choose: (voice: string) => void;
    language: string;
  },
) {
  let group: ViewRef | undefined;
  cleanup(stopTrial);
  return (
    <View
      style={[divided, { paddingHorizontal: 18, paddingVertical: 16, gap: 12 }]}
    >
      <Label
        name={t("Voice")}
        description={t(
          "Press play to hear a voice in the chosen language, as loud as between your songs. The first time costs about a cent. The server keeps the sound for everybody.",
        )}
      />
      <RadioGroup
        ref={(node) => {
          group = node;
        }}
        accessibilityLabel={t("Voice")}
        axis="horizontal"
        style={[row, { flexWrap: "wrap", gap: 8 }]}
      >
        <Each of={p.voices}>
          {(voice) => {
            const on = () => voice() === p.value;
            const tried = () => triedVoice() === voice();
            return (
              <View
                style={[row, eases(), {
                  width: 136,
                  height: 46,
                  ...rounding.button,
                  backgroundColor: on() ? ink.selected : ink.raised,
                }]}
              >
                <Segment
                  label={t("Voice") + ": " + nameOf(voice())}
                  id={"radio-host-voice-" + voice()}
                  on={on()}
                  choose={() => p.choose(voice())}
                  group={() => group}
                  style={[row, {
                    // The rest is for the button.
                    width: 92,
                    height: 46,
                    paddingLeft: 14,
                    ...rounding.button,
                  }]}
                >
                  <Text
                    style={[type.label, {
                      color: on() ? ink.accent : ink.text,
                    }]}
                  >
                    {nameOf(voice())}
                  </Text>
                </Segment>
                <Tap
                  id={"radio-host-try-" + voice()}
                  label={tried() ? t("Stop") : t("Play")}
                  about={nameOf(voice())}
                  tip
                  selected={tried()}
                  press={() => void tryVoice(voice(), untracked(() => p.language))}
                  style={[center, {
                    width: 44,
                    height: 44,
                    borderRadius: radius.round,
                  }]}
                >
                  {tried() && trialWaits() ? <Spinner size={18} /> : (
                    <Icon
                      name={tried() ? "stop" : "play"}
                      size={17}
                      color={tried() ? ink.accent : ink.secondary}
                    />
                  )}
                </Tap>
              </View>
            );
          }}
        </Each>
      </RadioGroup>
    </View>
  );
}
