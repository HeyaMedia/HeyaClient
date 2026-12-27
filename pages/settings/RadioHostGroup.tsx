// Settings › AI › For me: the voice that speaks between songs.
import { cleanup, Text, untracked, View, type ViewRef } from "nsh";
import { RadioGroup } from "nsh/base";
import { later, shownLanguage, t } from "../../i18n";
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
import { stopTrial, trialText, trialWaits, triedVoice, tryVoice } from "../../player/RadioHost";
import { center, eases, ink, radius, rounding, row, type } from "../../theme";
import { Pick } from "../admin/parts";
import { WeatherTown } from "./WeatherTown";
import { Choice, divided, Group, Label, Row, Segment, SwitchChoice } from "./controls";

const often: [number, number][] = [[3, 5], [5, 8], [8, 12], [12, 20]];
const said = ([from, to]: [number, number]) => from + "–" + to;

/** The characters by the code of the server. */
const characters: Record<string, string> = {
  easy_going: later("Easy-going"),
  cheeky: later("Cheeky"),
  late_night: later("Late night", "a calm radio host"),
  big_energy: later("Big energy"),
  just_the_facts: later("Just the facts"),
};
const characterName = (code: string) => characters[code] ?? code;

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
                "An AI voice talks over the beginning of a song. The AI provider gets the names of both songs, what Heya knows about them and their artists, and the date and time. How often you played a song goes only if AI may know your history. An hour of music costs less than 10 cents.",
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
            {now().characters?.length
              ? (
                <Choice
                  id="radio-host-character"
                  name={t("Character")}
                  description={t("How the host talks. Play a voice below to hear it.")}
                  options={now().characters.map(characterName)}
                  value={characterName(now().character)}
                  choose={(name) => {
                    const character = now().characters.find((code) => characterName(code) === name);
                    if (character) change({ character });
                  }}
                />
              )
              : null}
            <Voices
              voices={now().voices}
              value={now().voice}
              choose={(voice) => change({ voice })}
              language={now().language ?? shownLanguage()}
              character={now().character}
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
            {now().characters?.length
              ? <WeatherTown place={now().place ?? null} choose={(place) => change({ place })} />
              : null}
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
    character?: string;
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
          "Press play to hear a voice in the chosen language, as loud as between your songs. The first time costs up to 3 cents. The server keeps the sound for everybody.",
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
                  press={() =>
                    void tryVoice(
                      voice(),
                      untracked(() => p.language),
                      untracked(() => p.character),
                    )}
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
      {trialText()
        ? (
          <Text
            testID="radio-host-words"
            accessibilityLiveRegion="polite"
            style={[type.meta, { fontSize: 13, lineHeight: 19 }]}
          >
            {t("Radio host (AI voice): {text}", { text: trialText() })}
          </Text>
        )
        : null}
    </View>
  );
}
